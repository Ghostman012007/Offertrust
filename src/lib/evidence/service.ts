import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createFirebaseServerGateways, type ServerGateways } from "@/lib/adapters/firebase-admin";
import { assertTrustedOrigin } from "@/lib/auth/csrf";
import {
  assertCompanyMembership,
  assertResourceOwner,
  requirePermission,
  requireRole,
} from "@/lib/auth/rbac";
import { authenticateRequest } from "@/lib/auth/session";
import { getServerEnv, type ServerEnv } from "@/lib/env";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  toErrorResponse,
  ValidationError,
} from "@/lib/errors";
import { authRateLimiter, enforceRateLimit, type SlidingWindowRateLimiter } from "@/lib/rate-limit";
import {
  computeEvidenceManifestSha256,
  evaluateEvidenceQualifications,
  extractBundleManifest,
  verifyLockedEvidenceBundle,
} from "@/lib/evidence/bundle";
import { parseEmlEvidence } from "@/lib/evidence/eml-parser";
import { computeSha256Hex } from "@/lib/forensics/validation";
import {
  createAppealSchema,
  createBlacklistSchema,
  createEvidenceBundleSchema,
  createFraudReportSchema,
  resolveAppealSchema,
  type BlacklistAppealRecord,
  type BlacklistRecord,
  type CandidateNotification,
  type CompanyAttestationRecord,
  type EmlAnalysisResult,
  type EvidenceBundleManifest,
  type EvidenceBundleRecord,
  type FraudReportRecord,
} from "@/types/evidence";

export interface EvidenceServiceDeps {
  gateways?: ServerGateways;
  env?: Pick<
    ServerEnv,
    "AUTH_SESSION_COOKIE_NAME" | "AUTH_SESSION_MAX_AGE_SECONDS" | "ALLOWED_ORIGINS" | "NODE_ENV"
  >;
  rateLimiter?: SlidingWindowRateLimiter;
}

async function extractFraudReportInput(request: Request): Promise<{
  payload: unknown;
  emlBytes: Buffer | null;
}> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    const rawPayload = formData.get("payload");
    if (typeof rawPayload !== "string") {
      throw new ValidationError("Multipart fraud report requires a JSON string field 'payload'.");
    }
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawPayload);
    } catch {
      throw new ValidationError("Malformed JSON inside multipart 'payload' field.");
    }

    const emlEntry = formData.get("emlFile");
    const emlLike = emlEntry as { arrayBuffer?: () => Promise<ArrayBuffer> } | null;
    const emlBytes =
      emlLike && typeof emlLike === "object" && typeof emlLike.arrayBuffer === "function"
        ? Buffer.from(await emlLike.arrayBuffer())
        : null;

    return { payload: parsedJson, emlBytes };
  }

  return { payload: await request.json(), emlBytes: null };
}

export async function handleCreateFraudReport(
  request: Request,
  deps: EvidenceServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const limiter = deps.rateLimiter ?? authRateLimiter;

    assertTrustedOrigin(request, env.ALLOWED_ORIGINS, env.AUTH_SESSION_COOKIE_NAME);
    enforceRateLimit(request, "fraud-report", limiter);
    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "FRAUD_REPORT_SUBMIT");

    const { payload, emlBytes } = await extractFraudReportInput(request);
    const parsed = createFraudReportSchema.parse(payload);

    if (
      !parsed.offerId &&
      !parsed.subjectCandidateEmail &&
      !parsed.suspiciousDomain &&
      !parsed.suspiciousRecruiterEmail &&
      !emlBytes
    ) {
      throw new ValidationError(
        "Report must specify a target offer, candidate, domain, recruiter email, or .eml attachment.",
      );
    }

    let subjectCandidateUid: string | null = null;
    if (parsed.subjectCandidateEmail) {
      const cand = await gateways.users.getUserByEmail(parsed.subjectCandidateEmail);
      if (cand) {
        subjectCandidateUid = cand.uid;
      }
    }

    if (parsed.offerId) {
      const offer = await gateways.offers.getOfferById(parsed.offerId);
      if (!offer) {
        throw new NotFoundError("NOT_FOUND", "Referenced offer ID does not exist.");
      }
      subjectCandidateUid = subjectCandidateUid ?? offer.ownerUid;
    }

    const reportId = `fr_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

    let emlAnalysis: EmlAnalysisResult | null = null;
    let emlSha256: string | null = null;
    let emlStoragePath: string | null = null;
    if (emlBytes) {
      emlAnalysis = parseEmlEvidence(emlBytes);
      emlSha256 = computeSha256Hex(emlBytes);
      emlStoragePath = `fraud-reports/${reportId}/${randomUUID()}.eml`;
      await gateways.storage.uploadPrivateFile(emlStoragePath, emlBytes, "message/rfc822");
    }

    let companyAttestation: CompanyAttestationRecord | null = null;
    const now = new Date().toISOString();

    if (parsed.attestation) {
      if ((user.role !== "HR" && user.role !== "COMPANY_ADMIN") || !user.companyId) {
        throw new ForbiddenError(
          "FORBIDDEN",
          "Only an active member of a participating company can submit a company attestation.",
        );
      }
      const company = await gateways.companies.getCompanyById(user.companyId);
      assertCompanyMembership(user, user.companyId, company);

      companyAttestation = {
        companyId: company.id,
        companyName: company.name,
        companyStatusAtAttestation: company.status,
        attestedByUid: user.uid,
        attestationType: parsed.attestation.attestationType,
        groundTruthOfferId: parsed.attestation.groundTruthOfferId ?? null,
        expectedOfferCode: parsed.attestation.expectedOfferCode ?? null,
        expectedTotalCtc: parsed.attestation.expectedTotalCtc ?? null,
        expectedBaseSalary: parsed.attestation.expectedBaseSalary ?? null,
        expectedRoleTitle: parsed.attestation.expectedRoleTitle ?? null,
        notes: parsed.attestation.notes,
        attestedAt: now,
      };
    }

    // Duplicate report prevention
    const myReports = await gateways.evidence.listFraudReportsByReporter(user.uid);
    const isDuplicate = myReports.some(
      (r) =>
        r.status !== "DISMISSED" &&
        r.reportType === parsed.reportType &&
        (r.offerId ?? null) === (parsed.offerId ?? null) &&
        (r.subjectCandidateEmail ?? null) === (parsed.subjectCandidateEmail ?? null) &&
        (r.suspiciousDomain ?? null) === (parsed.suspiciousDomain ?? null) &&
        (r.emlSha256 ?? null) === (emlSha256 ?? null),
    );
    if (isDuplicate) {
      throw new ConflictError(
        "CONFLICT",
        "An identical active fraud report has already been filed.",
      );
    }

    const report: FraudReportRecord = {
      id: reportId,
      reporterUid: user.uid,
      reporterRole: user.role,
      reporterCompanyId: user.companyId,
      reportType: parsed.reportType,
      subjectCandidateUid,
      subjectCandidateEmail: parsed.subjectCandidateEmail ?? null,
      subjectCompanyId: parsed.subjectCompanyId ?? null,
      suspiciousDomain: parsed.suspiciousDomain ?? null,
      suspiciousRecruiterEmail: parsed.suspiciousRecruiterEmail ?? null,
      offerId: parsed.offerId ?? null,
      emlStoragePath,
      emlSha256,
      emlAnalysis,
      companyAttestation,
      description: parsed.description,
      evidenceBundleId: null,
      status: "OPEN",
      createdAt: now,
      updatedAt: now,
    };

    await gateways.evidence.createFraudReport(report);
    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: "FRAUD_REPORT_CREATED",
      targetType: "FRAUD_REPORT",
      targetId: report.id,
      outcome: "SUCCESS",
      metadata: {
        reportType: report.reportType,
        hasEml: Boolean(emlStoragePath),
        hasAttestation: Boolean(companyAttestation),
      },
      timestamp: now,
    });

    return NextResponse.json({ fraudReport: report }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleListFraudReports(
  request: Request,
  deps: EvidenceServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();

    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "FRAUD_REPORT_VIEW");

    const fraudReports =
      user.role === "PLATFORM_ADMIN"
        ? await gateways.evidence.listFraudReports(100)
        : await gateways.evidence.listFraudReportsByReporter(user.uid);

    return NextResponse.json({ fraudReports }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleAssembleEvidenceBundle(
  request: Request,
  deps: EvidenceServiceDeps = {},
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
    requirePermission(user, "EVIDENCE_BUNDLE_MANAGE");

    const parsed = createEvidenceBundleSchema.parse(await request.json());
    const report = await gateways.evidence.getFraudReportById(parsed.reportId);
    if (!report) {
      throw new NotFoundError("NOT_FOUND", "Fraud report not found.");
    }
    if (report.evidenceBundleId) {
      throw new ConflictError(
        "CONFLICT",
        "An Evidence Bundle has already been created for this report.",
      );
    }

    const offer = report.offerId ? await gateways.offers.getOfferById(report.offerId) : null;
    const attestedCompany = report.companyAttestation
      ? await gateways.companies.getCompanyById(report.companyAttestation.companyId)
      : null;

    const qualification = evaluateEvidenceQualifications({
      report,
      offer,
      attestedCompany,
    });

    const now = new Date().toISOString();
    const bundleId = `eb_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const manifest: EvidenceBundleManifest = {
      manifestVersion: "1.0",
      bundleId,
      reportId: report.id,
      subjectCandidateUid: report.subjectCandidateUid ?? offer?.ownerUid ?? null,
      originalDocumentRef: offer?.storagePath ?? null,
      originalDocumentHash: offer?.sha256 ?? null,
      emlEvidenceRef: report.emlStoragePath,
      emlEvidenceHash: report.emlSha256,
      emlAnalysis: report.emlAnalysis,
      extractedInformation: offer?.extractedData ?? null,
      forensicResults: offer?.forensicReport ?? null,
      ctcVerificationResults: offer?.ctcVerification ?? null,
      companyGroundTruthAttestation: report.companyAttestation,
      deterministicDifferences: qualification.deterministicDifferences,
      qualifyingGrounds: qualification.qualifyingGrounds,
      nonQualifyingSignals: qualification.nonQualifyingSignals,
      verificationStatus: offer?.verdict ?? "EVIDENCE_ONLY",
      createdAt: now,
    };

    const bundle: EvidenceBundleRecord = {
      ...manifest,
      manifestSha256: computeEvidenceManifestSha256(manifest),
      locked: false,
      lockedAt: null,
      lockedByUid: null,
    };

    await gateways.evidence.createEvidenceBundle(bundle);
    await gateways.evidence.updateFraudReport(report.id, {
      evidenceBundleId: bundle.bundleId,
      status: "BUNDLED",
      updatedAt: now,
    });

    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: "EVIDENCE_BUNDLE_ASSEMBLED",
      targetType: "EVIDENCE_BUNDLE",
      targetId: bundle.bundleId,
      outcome: "SUCCESS",
      metadata: {
        reportId: report.id,
        qualifyingCount: qualification.qualifyingGrounds.length,
      },
      timestamp: now,
    });

    return NextResponse.json({ evidenceBundle: bundle }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleLockEvidenceBundle(
  request: Request,
  bundleId: string,
  deps: EvidenceServiceDeps = {},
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
    requirePermission(user, "EVIDENCE_BUNDLE_MANAGE");

    const existing = await gateways.evidence.getEvidenceBundleById(bundleId);
    if (!existing) {
      throw new NotFoundError("NOT_FOUND", "Evidence bundle not found.");
    }
    if (existing.locked) {
      throw new ConflictError("EVIDENCE_BUNDLE_LOCKED", "Evidence bundle is already locked.");
    }

    const manifestSha256 = computeEvidenceManifestSha256(extractBundleManifest(existing));
    const now = new Date().toISOString();
    const locked = await gateways.evidence.lockEvidenceBundle({
      bundleId: existing.bundleId,
      manifestSha256,
      lockedByUid: user.uid,
      lockedAt: now,
    });

    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: "EVIDENCE_BUNDLE_LOCKED",
      targetType: "EVIDENCE_BUNDLE",
      targetId: locked.bundleId,
      outcome: "SUCCESS",
      metadata: { manifestSha256 },
      timestamp: now,
    });

    return NextResponse.json({ evidenceBundle: locked }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleListEvidenceBundles(
  request: Request,
  deps: EvidenceServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "EVIDENCE_BUNDLE_MANAGE");

    const evidenceBundles = await gateways.evidence.listEvidenceBundles(100);
    return NextResponse.json({ evidenceBundles }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleCreateBlacklistDecision(
  request: Request,
  deps: EvidenceServiceDeps = {},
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
    requirePermission(user, "BLACKLIST_DECIDE");

    const parsed = createBlacklistSchema.parse(await request.json());

    const bundle = await gateways.evidence.getEvidenceBundleById(parsed.evidenceBundleId);
    if (!bundle) {
      throw new ForbiddenError(
        "NON_QUALIFYING_EVIDENCE",
        "Blacklisting denied: referenced Evidence Bundle does not exist.",
      );
    }

    // Hard Invariant: Verify bundle is locked and canonical SHA-256 hash matches byte-for-byte
    verifyLockedEvidenceBundle(bundle);

    if (bundle.subjectCandidateUid !== parsed.candidateUid) {
      throw new ForbiddenError(
        "NON_QUALIFYING_EVIDENCE",
        "Evidence Bundle subject candidate does not match the target candidate.",
      );
    }

    const report = await gateways.evidence.getFraudReportById(bundle.reportId);
    if (!report) {
      throw new NotFoundError("NOT_FOUND", "Originating fraud report not found.");
    }

    // Separation of duties: the reporter cannot approve their own blacklist decision
    if (report.reporterUid === user.uid) {
      await gateways.users.recordSecurityAuditEvent({
        actorUid: user.uid,
        actorRole: user.role,
        action: "BLACKLIST_SEPARATION_OF_DUTIES_VIOLATION",
        targetType: "USER",
        targetId: parsed.candidateUid,
        outcome: "DENIED",
        metadata: { evidenceBundleId: bundle.bundleId },
        timestamp: new Date().toISOString(),
      });
      throw new ForbiddenError(
        "FORBIDDEN",
        "Separation of duties violation: report filer cannot approve the blacklist sanction.",
      );
    }

    // Re-check live verified company status for any attested company ground
    let liveQualifying = [...bundle.qualifyingGrounds];
    if (bundle.companyGroundTruthAttestation) {
      const liveCompany = await gateways.companies.getCompanyById(
        bundle.companyGroundTruthAttestation.companyId,
      );
      if (!liveCompany || liveCompany.status !== "VERIFIED") {
        liveQualifying = [];
      }
    }

    // Hard Invariant: AI suspicion, PDF metadata, OCR uncertainty, or unverified company alone NEVER blacklists
    if (liveQualifying.length === 0) {
      await gateways.users.recordSecurityAuditEvent({
        actorUid: user.uid,
        actorRole: user.role,
        action: "BLACKLIST_BLOCKED_NON_QUALIFYING_EVIDENCE",
        targetType: "USER",
        targetId: parsed.candidateUid,
        outcome: "DENIED",
        metadata: {
          evidenceBundleId: bundle.bundleId,
          nonQualifyingSignals: bundle.nonQualifyingSignals.join(","),
        },
        timestamp: new Date().toISOString(),
      });
      throw new ForbiddenError(
        "NON_QUALIFYING_EVIDENCE",
        "Blacklisting denied: Evidence Bundle lacks qualifying deterministic or verified-company evidence (AI suspicion or metadata alone never qualifies).",
      );
    }

    const candidate = await gateways.users.getUserProfile(parsed.candidateUid);
    if (!candidate || candidate.role !== "CANDIDATE") {
      throw new NotFoundError("USER_NOT_FOUND", "Target candidate account not found.");
    }

    const existingBlacklists = await gateways.evidence.listBlacklistRecordsByCandidate(
      candidate.uid,
    );
    if (existingBlacklists.some((b) => b.status === "ACTIVE" || b.status === "UNDER_APPEAL")) {
      throw new ConflictError("CONFLICT", "Candidate already has an active blacklist record.");
    }

    const now = new Date().toISOString();
    const record: BlacklistRecord = {
      id: `bl_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      candidateUid: candidate.uid,
      candidateEmail: candidate.email,
      evidenceBundleId: bundle.bundleId,
      reportId: report.id,
      bundleSha256Snapshot: bundle.manifestSha256!,
      qualifyingGrounds: liveQualifying,
      reason: parsed.reason,
      decidedByUid: user.uid,
      reporterUid: report.reporterUid,
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    };

    await gateways.evidence.createBlacklistRecord(record);
    await gateways.evidence.updateFraudReport(report.id, { status: "RESOLVED", updatedAt: now });

    const notification: CandidateNotification = {
      id: `notif_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      recipientUid: candidate.uid,
      type: "BLACKLIST_ISSUED",
      title: "Account Blacklist Decision & Appeal Right",
      message: `A blacklist decision (${record.id}) was issued based on locked Evidence Bundle ${bundle.bundleId}. Reason: ${parsed.reason}. You may file a formal dispute/appeal from your Appeals dashboard.`,
      relatedRecordId: record.id,
      read: false,
      createdAt: now,
    };
    await gateways.evidence.createNotification(notification);

    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: "CANDIDATE_BLACKLISTED",
      targetType: "BLACKLIST_RECORD",
      targetId: record.id,
      outcome: "SUCCESS",
      metadata: {
        candidateUid: candidate.uid,
        evidenceBundleId: bundle.bundleId,
        bundleSha256: bundle.manifestSha256!,
        qualifyingGrounds: liveQualifying.join(","),
      },
      timestamp: now,
    });

    return NextResponse.json({ blacklistRecord: record }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleListBlacklistRecords(
  request: Request,
  deps: EvidenceServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requireRole(user, ["CANDIDATE", "PLATFORM_ADMIN"]);

    const blacklistRecords =
      user.role === "PLATFORM_ADMIN"
        ? await gateways.evidence.listBlacklistRecords(100)
        : await gateways.evidence.listBlacklistRecordsByCandidate(user.uid);

    return NextResponse.json({ blacklistRecords }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleCreateAppeal(
  request: Request,
  deps: EvidenceServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const limiter = deps.rateLimiter ?? authRateLimiter;

    assertTrustedOrigin(request, env.ALLOWED_ORIGINS, env.AUTH_SESSION_COOKIE_NAME);
    enforceRateLimit(request, "appeal", limiter);
    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "APPEAL_SUBMIT");

    const parsed = createAppealSchema.parse(await request.json());
    const blacklist = await gateways.evidence.getBlacklistRecordById(parsed.blacklistRecordId);
    if (!blacklist) {
      throw new NotFoundError("NOT_FOUND", "Blacklist record not found.");
    }
    assertResourceOwner(user, blacklist.candidateUid);

    if (blacklist.status === "OVERTURNED") {
      throw new ConflictError("CONFLICT", "This blacklist decision has already been overturned.");
    }

    const existingAppeals = await gateways.evidence.listAppealsByCandidate(user.uid);
    if (
      existingAppeals.some(
        (a) =>
          a.blacklistRecordId === blacklist.id &&
          (a.status === "OPEN" || a.status === "UNDER_REVIEW"),
      )
    ) {
      throw new ConflictError(
        "CONFLICT",
        "An open appeal already exists for this blacklist record.",
      );
    }

    const now = new Date().toISOString();
    const appeal: BlacklistAppealRecord = {
      id: `app_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      blacklistRecordId: blacklist.id,
      candidateUid: user.uid,
      statement: parsed.statement,
      supportingDetails: parsed.supportingDetails ?? null,
      status: "OPEN",
      resolutionReason: null,
      resolvedByUid: null,
      resolvedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    await gateways.evidence.createAppeal(appeal);
    await gateways.evidence.updateBlacklistRecord(blacklist.id, {
      status: "UNDER_APPEAL",
      updatedAt: now,
    });

    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: "BLACKLIST_APPEAL_SUBMITTED",
      targetType: "APPEAL",
      targetId: appeal.id,
      outcome: "SUCCESS",
      metadata: { blacklistRecordId: blacklist.id },
      timestamp: now,
    });

    return NextResponse.json({ appeal }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleListAppeals(
  request: Request,
  deps: EvidenceServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requireRole(user, ["CANDIDATE", "PLATFORM_ADMIN"]);

    const appeals =
      user.role === "PLATFORM_ADMIN"
        ? await gateways.evidence.listAppeals(100)
        : await gateways.evidence.listAppealsByCandidate(user.uid);

    return NextResponse.json({ appeals }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleResolveAppeal(
  request: Request,
  appealId: string,
  deps: EvidenceServiceDeps = {},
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
    requirePermission(user, "APPEAL_RESOLVE");

    const parsed = resolveAppealSchema.parse(await request.json());
    const appeal = await gateways.evidence.getAppealById(appealId);
    if (!appeal) {
      throw new NotFoundError("NOT_FOUND", "Appeal record not found.");
    }
    if (appeal.status === "UPHELD" || appeal.status === "OVERTURNED") {
      throw new ConflictError("CONFLICT", `Appeal has already been resolved (${appeal.status}).`);
    }

    const blacklist = await gateways.evidence.getBlacklistRecordById(appeal.blacklistRecordId);
    if (!blacklist) {
      throw new NotFoundError("NOT_FOUND", "Associated blacklist record not found.");
    }

    const now = new Date().toISOString();
    await gateways.evidence.updateAppeal(appeal.id, {
      status: parsed.decision,
      resolutionReason: parsed.resolutionReason,
      resolvedByUid: user.uid,
      resolvedAt: now,
      updatedAt: now,
    });

    await gateways.evidence.updateBlacklistRecord(blacklist.id, {
      status: parsed.decision,
      updatedAt: now,
    });

    await gateways.evidence.createNotification({
      id: `notif_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      recipientUid: appeal.candidateUid,
      type: "APPEAL_RESOLVED",
      title: `Appeal ${parsed.decision}`,
      message: `Your appeal (${appeal.id}) on blacklist record ${blacklist.id} has been ${parsed.decision}. Resolution: ${parsed.resolutionReason}`,
      relatedRecordId: appeal.id,
      read: false,
      createdAt: now,
    });

    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: `BLACKLIST_APPEAL_${parsed.decision}`,
      targetType: "APPEAL",
      targetId: appeal.id,
      outcome: "SUCCESS",
      metadata: {
        blacklistRecordId: blacklist.id,
        candidateUid: appeal.candidateUid,
      },
      timestamp: now,
    });

    const updatedAppeal = await gateways.evidence.getAppealById(appeal.id);
    const updatedBlacklist = await gateways.evidence.getBlacklistRecordById(blacklist.id);
    return NextResponse.json(
      { appeal: updatedAppeal, blacklistRecord: updatedBlacklist },
      { status: 200 },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleListMyNotifications(
  request: Request,
  deps: EvidenceServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    const notifications = await gateways.evidence.listNotificationsForUser(user.uid);
    return NextResponse.json({ notifications }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
