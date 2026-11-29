import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createFirebaseServerGateways, type ServerGateways } from "@/lib/adapters/firebase-admin";
import { createRealGeminiGateway, type GeminiExtractionGateway } from "@/lib/adapters/gemini";
import { createCloudVisionOcrGateway, type OcrGateway } from "@/lib/adapters/vision-ocr";
import { assertTrustedOrigin } from "@/lib/auth/csrf";
import { assertCompanyMembership, assertResourceOwner, requirePermission } from "@/lib/auth/rbac";
import { authenticateRequest } from "@/lib/auth/session";
import { getServerEnv, type ServerEnv } from "@/lib/env";
import { ConflictError, NotFoundError, toErrorResponse, ValidationError } from "@/lib/errors";
import {
  analyzeDuplicates,
  buildTextShingles,
  computeNormalizedTextHash,
} from "@/lib/forensics/duplicates";
import { analyzePdfForensics } from "@/lib/forensics/pdf-analyzer";
import { computeSha256Hex, validatePdfUpload } from "@/lib/forensics/validation";
import { authRateLimiter, enforceRateLimit, type SlidingWindowRateLimiter } from "@/lib/rate-limit";

async function parseJsonBody(request: Request): Promise<unknown> {
  return request.json();
}
import { computeOfferVerdict, verifyDeterministicCtc } from "@/lib/verification/ctc-verifier";
import {
  companyGroundTruthOfferSchema,
  type CompanyGroundTruthOffer,
  type ExtractedOfferData,
  type OfferRecord,
} from "@/types/offer";

const PIPELINE_VERSION = "v1.0.0";
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface OfferServiceDeps {
  gateways?: ServerGateways;
  gemini?: GeminiExtractionGateway;
  ocr?: OcrGateway;
  env?: Pick<
    ServerEnv,
    "AUTH_SESSION_COOKIE_NAME" | "AUTH_SESSION_MAX_AGE_SECONDS" | "ALLOWED_ORIGINS" | "NODE_ENV"
  >;
  rateLimiter?: SlidingWindowRateLimiter;
}

export function hashCandidateEmail(email: string): string {
  return computeSha256Hex(email.trim().toLowerCase());
}

export async function handleUploadOffer(
  request: Request,
  deps: OfferServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const gemini = deps.gemini ?? createRealGeminiGateway();
    const ocr = deps.ocr ?? createCloudVisionOcrGateway();
    const limiter = deps.rateLimiter ?? authRateLimiter;

    assertTrustedOrigin(request, env.ALLOWED_ORIGINS, env.AUTH_SESSION_COOKIE_NAME);
    enforceRateLimit(request, "register", limiter);

    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "OFFER_UPLOAD_SELF");

    const formData = await request.formData();
    const fileEntry = formData.get("file");
    const fileLike = fileEntry as {
      arrayBuffer?: () => Promise<ArrayBuffer>;
      type?: string;
      name?: string;
    } | null;
    if (!fileLike || typeof fileLike !== "object" || typeof fileLike.arrayBuffer !== "function") {
      throw new ValidationError("A PDF file upload under form field 'file' is required.");
    }

    const bytes = Buffer.from(await fileLike.arrayBuffer());
    const offerId = `off_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

    const validated = validatePdfUpload({
      bytes,
      mimeType: typeof fileLike.type === "string" && fileLike.type ? fileLike.type : null,
      fileName: typeof fileLike.name === "string" && fileLike.name ? fileLike.name : "offer.pdf",
      ownerUid: user.uid,
      offerId,
    });

    // Exact duplicate upload prevention for the same candidate
    const exactHashMatches = await gateways.offers.findOffersBySha256(validated.sha256);
    if (exactHashMatches.some((existing) => existing.ownerUid === user.uid)) {
      throw new ConflictError(
        "CONFLICT",
        "You have already uploaded an identical offer PDF (matching SHA-256 hash).",
      );
    }

    // 1. Deterministic PDF structural, metadata, font, coordinate & whiteout forensics
    const pdfAnalysis = await analyzePdfForensics(validated.bytes);
    let workingText = pdfAnalysis.extractedText;
    let ocrUsed = false;
    let ocrError: string | null = null;

    // 2. Bounded OCR fallback for flattened/image-only PDFs
    if (pdfAnalysis.forensicReport.isImageOnly) {
      ocrUsed = true;
      try {
        const ocrOutput = await ocr.extractTextFromPdf(
          validated.bytes,
          pdfAnalysis.forensicReport.pageCount,
        );
        if (ocrOutput.text.trim().length > 0) {
          workingText = ocrOutput.text;
        } else {
          ocrError = "OCR extracted zero readable text from flattened PDF.";
        }
      } catch (err) {
        ocrError = err instanceof Error ? err.message : "OCR processing failed.";
      }
    }

    const normalizedTextHash = computeNormalizedTextHash(workingText);
    const textShingles = buildTextShingles(workingText);
    const cacheKey = `${computeSha256Hex(`${validated.sha256}:${normalizedTextHash}`)}_${PIPELINE_VERSION}`;

    // 3. Gemini extraction with TTL/SHA-256 caching (never declares final verdict)
    let extractedData: ExtractedOfferData | null = null;
    let extractionSource: OfferRecord["extractionSource"] = "UNAVAILABLE";
    let extractionError: string | null = null;

    if (workingText.trim().length > 0) {
      const cached = await gateways.offers.getCachedExtraction(cacheKey);
      if (cached) {
        extractedData = cached.extractedData;
        extractionSource = "CACHE";
      } else {
        try {
          extractedData = await gemini.extractOfferFields(workingText);
          extractionSource = "GEMINI";
          await gateways.offers.setCachedExtraction({
            cacheKey,
            sha256: validated.sha256,
            pipelineVersion: PIPELINE_VERSION,
            extractedData,
            ocrText: ocrUsed ? workingText : null,
            createdAt: new Date().toISOString(),
            expiresAt: new Date(Date.now() + CACHE_TTL_MS).toISOString(),
          });
        } catch (err) {
          extractionError =
            err instanceof Error ? err.message : "AI extraction service unavailable.";
        }
      }
    } else if (!ocrError) {
      extractionError = "Document contains no extractable text.";
    }

    // 4. Duplicate & reused-template detection
    const normalizedMatches =
      await gateways.offers.findOffersByNormalizedTextHash(normalizedTextHash);
    const recentOffers = await gateways.offers.listRecentOffers(50);
    const duplicateCheck = analyzeDuplicates({
      sha256: validated.sha256,
      normalizedTextHash,
      textShingles,
      ownerUid: user.uid,
      extractedCompanyName: extractedData?.companyName ?? null,
      exactHashMatches,
      normalizedTextMatches: normalizedMatches,
      candidatePoolOffers: [...exactHashMatches, ...normalizedMatches, ...recentOffers],
    });

    // 5. Participating-company ground-truth lookup
    const ownerEmailHash = hashCandidateEmail(user.email);
    const groundTruthMatch = extractedData?.offerId
      ? await gateways.offers.findCompanyGroundTruthMatch({
          offerCode: extractedData.offerId,
          candidateEmailHash: ownerEmailHash,
        })
      : null;

    const matchedCompany = groundTruthMatch
      ? await gateways.companies.getCompanyById(groundTruthMatch.companyId)
      : extractedData?.companyName
        ? ((await gateways.companies.listCompanies()).find(
            (c) => c.name.toLowerCase() === extractedData.companyName?.toLowerCase(),
          ) ?? null)
        : null;

    // 6. Independent deterministic CTC verification & verdict
    const ctcVerification = verifyDeterministicCtc({
      extracted: extractedData,
      groundTruth: groundTruthMatch,
      groundTruthCompany: matchedCompany,
    });

    const verdictOutcome = computeOfferVerdict({
      extracted: extractedData,
      ctc: ctcVerification,
      forensics: pdfAnalysis.forensicReport,
      duplicates: duplicateCheck,
      extractionError,
      ocrError,
    });

    // 7. Store private PDF bytes & OfferRecord
    await gateways.storage.uploadPrivateFile(
      validated.storagePath,
      validated.bytes,
      "application/pdf",
    );

    const now = new Date().toISOString();
    const offerRecord: OfferRecord = {
      id: offerId,
      ownerUid: user.uid,
      ownerEmail: user.email,
      storagePath: validated.storagePath,
      originalFileName: validated.sanitizedFileName,
      fileSizeBytes: validated.sizeBytes,
      sha256: validated.sha256,
      normalizedTextHash,
      textShingles,
      forensicReport: pdfAnalysis.forensicReport,
      duplicateCheck,
      ocrUsed,
      ocrError,
      extractionSource,
      extractionError,
      extractedData,
      ctcVerification,
      verdict: verdictOutcome.verdict,
      verdictReasons: verdictOutcome.reasons,
      matchedCompanyId: matchedCompany?.id ?? null,
      matchedGroundTruthId: groundTruthMatch?.id ?? null,
      createdAt: now,
      updatedAt: now,
    };

    await gateways.offers.createOffer(offerRecord);
    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: "OFFER_UPLOADED_AND_VERIFIED",
      targetType: "OFFER",
      targetId: offerRecord.id,
      outcome: "SUCCESS",
      metadata: {
        verdict: offerRecord.verdict,
        sha256: offerRecord.sha256,
        ocrUsed,
        extractionSource,
      },
      timestamp: now,
    });

    return NextResponse.json({ offer: offerRecord }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleListMyOffers(
  request: Request,
  deps: OfferServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "OFFER_READ_SELF");

    const url = new URL(request.url);
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") ?? 20) || 20));
    const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0) || 0);

    const offers = await gateways.offers.listOffersByOwner(user.uid, limit, offset);
    return NextResponse.json({ offers, limit, offset }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleGetMyOfferById(
  request: Request,
  offerId: string,
  deps: OfferServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "OFFER_READ_SELF");

    const offer = await gateways.offers.getOfferById(offerId);
    if (!offer) {
      throw new NotFoundError("NOT_FOUND", "Offer record not found.");
    }
    assertResourceOwner(user, offer.ownerUid);

    return NextResponse.json({ offer }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleDownloadMyOfferPdf(
  request: Request,
  offerId: string,
  deps: OfferServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "OFFER_READ_SELF");

    const offer = await gateways.offers.getOfferById(offerId);
    if (!offer) {
      throw new NotFoundError("NOT_FOUND", "Offer document not found.");
    }
    assertResourceOwner(user, offer.ownerUid);

    const fileBytes = await gateways.storage.downloadPrivateFile(offer.storagePath);
    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: "OFFER_PDF_DOWNLOADED",
      targetType: "OFFER",
      targetId: offer.id,
      outcome: "SUCCESS",
      timestamp: new Date().toISOString(),
    });

    return new NextResponse(new Uint8Array(fileBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${offer.originalFileName}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleRegisterCompanyGroundTruthOffer(
  request: Request,
  deps: OfferServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();

    assertTrustedOrigin(request, env.ALLOWED_ORIGINS, env.AUTH_SESSION_COOKIE_NAME);
    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "COMPANY_ANCHOR_OFFERS");

    if (!user.companyId) {
      throw new ValidationError("User is not associated with a verified company.");
    }
    const company = await gateways.companies.getCompanyById(user.companyId);
    assertCompanyMembership(user, user.companyId, company);

    const parsed = companyGroundTruthOfferSchema.parse(await parseJsonBody(request));
    const now = new Date().toISOString();

    const record: CompanyGroundTruthOffer = {
      id: `gt_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      companyId: company.id,
      companyName: company.name,
      offerCode: parsed.offerCode,
      candidateEmailHash: hashCandidateEmail(parsed.candidateEmail),
      candidateName: parsed.candidateName,
      roleTitle: parsed.roleTitle,
      currency: parsed.currency,
      paymentPeriod: parsed.paymentPeriod,
      baseSalary: parsed.baseSalary,
      fixedCtc: parsed.fixedCtc,
      variableCtc: parsed.variableCtc,
      equityAnnualized: parsed.equityAnnualized,
      totalCtc: parsed.totalCtc,
      issuedAt: parsed.issuedAt,
      status: "ACTIVE",
      createdByUid: user.uid,
      createdAt: now,
    };

    await gateways.offers.createCompanyGroundTruthOffer(record);
    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: "COMPANY_GROUND_TRUTH_OFFER_REGISTERED",
      targetType: "COMPANY_OFFER",
      targetId: record.id,
      outcome: "SUCCESS",
      metadata: { companyId: company.id, offerCode: record.offerCode },
      timestamp: now,
    });

    return NextResponse.json({ groundTruthOffer: record }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleListCompanyGroundTruthOffers(
  request: Request,
  deps: OfferServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();

    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "COMPANY_ANCHOR_OFFERS");

    if (!user.companyId) {
      throw new ValidationError("User is not associated with a verified company.");
    }
    const company = await gateways.companies.getCompanyById(user.companyId);
    assertCompanyMembership(user, user.companyId, company);

    const records = await gateways.offers.listCompanyGroundTruthOffers(company.id);
    return NextResponse.json({ groundTruthOffers: records }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
