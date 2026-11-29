import { beforeEach, describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { GeminiExtractionError, type GeminiExtractionGateway } from "@/lib/adapters/gemini";
import { OcrProcessingError, type OcrGateway } from "@/lib/adapters/vision-ocr";
import {
  handleDownloadMyOfferPdf,
  handleGetMyOfferById,
  handleRegisterCompanyGroundTruthOffer,
  handleUploadOffer,
} from "@/lib/offers/service";
import { SlidingWindowRateLimiter } from "@/lib/rate-limit";
import type { CompanyRecord } from "@/types/company";
import type { ExtractedOfferData } from "@/types/offer";
import type { UserProfile } from "@/types/user";
import { InMemoryServerGateways, TEST_SERVER_ENV } from "../helpers/fake-server-gateways";

async function buildTextPdfBuffer(textLines: string[]): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  let y = 740;
  for (const line of textLines) {
    page.drawText(line, { x: 50, y, size: 11, font });
    y -= 20;
  }
  return Buffer.from(await doc.save());
}

function makeUser(overrides: Partial<UserProfile>): UserProfile {
  return {
    uid: "cand-1",
    name: "Alice Candidate",
    email: "alice@example.com",
    status: "ACTIVE",
    emailVerified: true,
    role: "CANDIDATE",
    companyId: null,
    membershipStatus: "NONE",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeCompany(overrides: Partial<CompanyRecord>): CompanyRecord {
  return {
    id: "co-acme",
    name: "Acme Robotics Inc",
    officialWebsite: "https://acme.com",
    officialDomain: "acme.com",
    supportingDetails: "CIN-ACME",
    registrationId: "CIN-ACME",
    applicantUid: "ca-1",
    applicantEmail: "admin@acme.com",
    domainVerificationToken: "tok",
    domainVerified: true,
    domainVerifiedAt: "2026-01-01T00:00:00.000Z",
    status: "VERIFIED",
    reviewNotes: "Approved",
    reviewedByUid: "pa-1",
    reviewedAt: "2026-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeExtracted(overrides: Partial<ExtractedOfferData> = {}): ExtractedOfferData {
  return {
    candidateName: "Alice Candidate",
    candidateEmail: "alice@example.com",
    companyName: "Acme Robotics Inc",
    roleTitle: "Senior Software Engineer",
    offerId: "ACME-2026-001",
    currency: "INR",
    paymentPeriod: "ANNUAL",
    baseSalary: 1_200_000,
    hra: 400_000,
    allowances: 150_000,
    employerPf: 50_000,
    variableCompensation: 200_000,
    equityAnnualized: 0,
    equityTotalGrant: null,
    equityVestingYears: null,
    statedTotalCtc: 2_000_000,
    totalCtcInWords: "Twenty Lakhs Only",
    statedFixedCtc: 1_800_000,
    ...overrides,
  };
}

describe("Phase 3 Offer Upload, AI Forensics & Deterministic CTC API Integration", () => {
  let gateways: InMemoryServerGateways;
  let limiter: SlidingWindowRateLimiter;
  let candCookie: string;
  let otherCandCookie: string;
  let companyAdminCookie: string;

  beforeEach(async () => {
    gateways = new InMemoryServerGateways();
    limiter = new SlidingWindowRateLimiter();

    await gateways.companies.createCompany(makeCompany({ id: "co-acme", status: "VERIFIED" }));

    candCookie = gateways.seedVerifiedUserWithSession(
      makeUser({ uid: "cand-1", email: "alice@example.com", role: "CANDIDATE" }),
    );
    otherCandCookie = gateways.seedVerifiedUserWithSession(
      makeUser({ uid: "cand-2", email: "bob@example.com", role: "CANDIDATE" }),
    );
    companyAdminCookie = gateways.seedVerifiedUserWithSession(
      makeUser({
        uid: "ca-1",
        email: "admin@acme.com",
        role: "COMPANY_ADMIN",
        companyId: "co-acme",
        membershipStatus: "ACTIVE",
      }),
    );
  });

  const makeUploadReq = (cookie: string, bytes: Buffer, fileName = "offer.pdf") => {
    const form = new FormData();
    form.append("file", new File([new Uint8Array(bytes)], fileName, { type: "application/pdf" }));
    return new Request("http://localhost:3000/api/offers", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        cookie: `offertrust_session=${cookie}`,
      },
      body: form,
    });
  };

  it("verifies valid PDF matching verified company ground-truth offer and enforces private download", async () => {
    const gtRes = await handleRegisterCompanyGroundTruthOffer(
      new Request("http://localhost:3000/api/company-offers", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          cookie: `offertrust_session=${companyAdminCookie}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          offerCode: "ACME-2026-001",
          candidateEmail: "alice@example.com",
          candidateName: "Alice Candidate",
          roleTitle: "Senior Software Engineer",
          currency: "INR",
          paymentPeriod: "ANNUAL",
          baseSalary: 1_200_000,
          fixedCtc: 1_800_000,
          variableCtc: 200_000,
          equityAnnualized: 0,
          totalCtc: 2_000_000,
          issuedAt: "2026-01-15",
        }),
      }),
      { gateways, env: TEST_SERVER_ENV, rateLimiter: limiter },
    );
    expect(gtRes.status).toBe(201);

    const pdfBytes = await buildTextPdfBuffer([
      "Acme Robotics Inc - Official Offer Letter",
      "Offer ID: ACME-2026-001",
      "Candidate: Alice Candidate Role: Senior Software Engineer",
      "Total CTC: INR 2,000,000 (Twenty Lakhs Only)",
    ]);

    const gemini: GeminiExtractionGateway = {
      extractOfferFields: async () => makeExtracted(),
    };

    const uploadRes = await handleUploadOffer(makeUploadReq(candCookie, pdfBytes), {
      gateways,
      gemini,
      env: TEST_SERVER_ENV,
      rateLimiter: limiter,
    });
    expect(uploadRes.status).toBe(201);
    const { offer } = (await uploadRes.json()) as {
      offer: {
        id: string;
        verdict: string;
        sha256: string;
        ctcVerification: { groundTruthStatus: string };
      };
    };
    expect(offer.verdict).toBe("VERIFIED");
    expect(offer.ctcVerification.groundTruthStatus).toBe("MATCH");
    expect(offer.sha256).toMatch(/^[a-f0-9]{64}$/);

    // Duplicate exact PDF from same candidate is rejected (409)
    const dupRes = await handleUploadOffer(makeUploadReq(candCookie, pdfBytes), {
      gateways,
      gemini,
      env: TEST_SERVER_ENV,
      rateLimiter: limiter,
    });
    expect(dupRes.status).toBe(409);

    // Cross-candidate offer read and download are blocked (403)
    const crossRead = await handleGetMyOfferById(
      new Request(`http://localhost:3000/api/offers/${offer.id}`, {
        headers: { cookie: `offertrust_session=${otherCandCookie}` },
      }),
      offer.id,
      { gateways, env: TEST_SERVER_ENV },
    );
    expect(crossRead.status).toBe(403);

    const ownDownload = await handleDownloadMyOfferPdf(
      new Request(`http://localhost:3000/api/offers/${offer.id}/download`, {
        headers: { cookie: `offertrust_session=${candCookie}` },
      }),
      offer.id,
      { gateways, env: TEST_SERVER_ENV },
    );
    expect(ownDownload.status).toBe(200);
    expect(ownDownload.headers.get("content-type")).toBe("application/pdf");
  });

  it("flags ground-truth compensation mismatch as MISMATCH", async () => {
    await handleRegisterCompanyGroundTruthOffer(
      new Request("http://localhost:3000/api/company-offers", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          cookie: `offertrust_session=${companyAdminCookie}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          offerCode: "ACME-2026-002",
          candidateEmail: "alice@example.com",
          candidateName: "Alice Candidate",
          roleTitle: "Senior Software Engineer",
          currency: "INR",
          paymentPeriod: "ANNUAL",
          baseSalary: 1_200_000,
          fixedCtc: 1_800_000,
          variableCtc: 200_000,
          equityAnnualized: 0,
          totalCtc: 2_000_000,
          issuedAt: "2026-01-15",
        }),
      }),
      { gateways, env: TEST_SERVER_ENV, rateLimiter: limiter },
    );

    const inflatedPdf = await buildTextPdfBuffer([
      "Acme Robotics Inc - Offer ID: ACME-2026-002",
      "Base 1,700,000 Total CTC INR 2,500,000 Twenty Five Lakhs Only",
    ]);

    const uploadRes = await handleUploadOffer(makeUploadReq(candCookie, inflatedPdf), {
      gateways,
      gemini: {
        extractOfferFields: async () =>
          makeExtracted({
            offerId: "ACME-2026-002",
            baseSalary: 1_700_000,
            statedTotalCtc: 2_500_000,
            totalCtcInWords: "Twenty Five Lakhs Only",
          }),
      },
      env: TEST_SERVER_ENV,
      rateLimiter: limiter,
    });
    expect(uploadRes.status).toBe(201);
    const { offer } = (await uploadRes.json()) as { offer: { verdict: string } };
    expect(offer.verdict).toBe("MISMATCH");
  });

  it("uses OCR fallback on image-only PDFs and degrades safely to UNVERIFIABLE when Gemini or OCR fails", async () => {
    const emptyTextDoc = await PDFDocument.create();
    emptyTextDoc.addPage([500, 700]);
    const imageOnlyBytes = Buffer.from(await emptyTextDoc.save());

    let ocrCalled = false;
    const ocrOk: OcrGateway = {
      extractTextFromPdf: async () => {
        ocrCalled = true;
        return {
          text: "Acme Offer ID ACME-999 Total CTC 2000000 Twenty Lakhs Only",
          pagesProcessed: 1,
        };
      },
    };

    const timeoutGemini: GeminiExtractionGateway = {
      extractOfferFields: async () => {
        throw new GeminiExtractionError("TIMEOUT", "Gemini timed out");
      },
    };

    const res1 = await handleUploadOffer(makeUploadReq(candCookie, imageOnlyBytes, "scan1.pdf"), {
      gateways,
      ocr: ocrOk,
      gemini: timeoutGemini,
      env: TEST_SERVER_ENV,
      rateLimiter: limiter,
    });
    expect(res1.status).toBe(201);
    expect(ocrCalled).toBe(true);
    const body1 = (await res1.json()) as {
      offer: { verdict: string; ocrUsed: boolean; extractionError: string };
    };
    expect(body1.offer.ocrUsed).toBe(true);
    expect(body1.offer.verdict).toBe("UNVERIFIABLE");
    expect(body1.offer.extractionError).toContain("timed out");

    // Also test OCR failure on another image-only PDF
    const doc2 = await PDFDocument.create();
    doc2.addPage([400, 600]);
    const imgBytes2 = Buffer.from(await doc2.save());
    const res2 = await handleUploadOffer(makeUploadReq(candCookie, imgBytes2, "scan2.pdf"), {
      gateways,
      ocr: {
        extractTextFromPdf: async () => {
          throw new OcrProcessingError("Vision credentials unavailable");
        },
      },
      gemini: timeoutGemini,
      env: TEST_SERVER_ENV,
      rateLimiter: limiter,
    });
    expect(res2.status).toBe(201);
    const body2 = (await res2.json()) as { offer: { verdict: string; ocrError: string } };
    expect(body2.offer.verdict).toBe("UNVERIFIABLE");
    expect(body2.offer.ocrError).toContain("Vision credentials unavailable");
  });

  it("detects near-duplicate / reused-template submissions across candidates as SUSPICIOUS", async () => {
    const sharedText = [
      "Acme Robotics Inc Official Employment Offer Letter Template",
      "We are pleased to offer you the position of Senior Software Engineer at Acme Robotics Inc.",
      "Your annual total cost to company compensation package will be INR 2,000,000 per annum.",
      "This offer includes base pay, housing allowance, variable performance bonus, and statutory benefits.",
    ];
    const pdfA = await buildTextPdfBuffer(sharedText);
    const pdfB = await buildTextPdfBuffer([...sharedText, "Ref: duplicate-copy-v2"]);

    const gemini: GeminiExtractionGateway = {
      extractOfferFields: async () => makeExtracted({ offerId: null }),
    };

    const resA = await handleUploadOffer(makeUploadReq(candCookie, pdfA, "alice.pdf"), {
      gateways,
      gemini,
      env: TEST_SERVER_ENV,
      rateLimiter: limiter,
    });
    expect(resA.status).toBe(201);

    const resB = await handleUploadOffer(makeUploadReq(otherCandCookie, pdfB, "bob.pdf"), {
      gateways,
      gemini,
      env: TEST_SERVER_ENV,
      rateLimiter: limiter,
    });
    expect(resB.status).toBe(201);
    const bodyB = (await resB.json()) as {
      offer: {
        verdict: string;
        duplicateCheck: { reusedTemplateDetected: boolean; conflictingSubmissionDetected: boolean };
      };
    };
    expect(bodyB.offer.duplicateCheck.reusedTemplateDetected).toBe(true);
    expect(bodyB.offer.duplicateCheck.conflictingSubmissionDetected).toBe(true);
    expect(bodyB.offer.verdict).toBe("SUSPICIOUS");
  });
});
