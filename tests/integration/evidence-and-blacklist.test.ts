import { beforeEach, describe, expect, it } from "vitest";
import {
  handleAssembleEvidenceBundle,
  handleCreateAppeal,
  handleCreateBlacklistDecision,
  handleCreateFraudReport,
  handleListMyNotifications,
  handleLockEvidenceBundle,
  handleResolveAppeal,
} from "@/lib/evidence/service";
import type { CompanyRecord } from "@/types/company";
import type { OfferRecord } from "@/types/offer";
import type { UserProfile } from "@/types/user";
import { InMemoryServerGateways, TEST_SERVER_ENV } from "../helpers/fake-server-gateways";

function makeUser(overrides: Partial<UserProfile>): UserProfile {
  return {
    uid: "u-1",
    name: "Test User",
    email: "u1@example.com",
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

function makeCompany(id: string, status: CompanyRecord["status"] = "VERIFIED"): CompanyRecord {
  return {
    id,
    name: "Acme Robotics Inc",
    officialWebsite: "https://acme.com",
    officialDomain: "acme.com",
    supportingDetails: "CIN-ACME",
    registrationId: "CIN-ACME",
    applicantUid: "hr-1",
    applicantEmail: "hr@acme.com",
    domainVerificationToken: "tok",
    domainVerified: true,
    domainVerifiedAt: "2026-01-01T00:00:00.000Z",
    status,
    reviewNotes: "Reviewed",
    reviewedByUid: "pa-1",
    reviewedAt: "2026-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function makeOffer(overrides: Partial<OfferRecord>): OfferRecord {
  return {
    id: "off-1",
    ownerUid: "cand-1",
    ownerEmail: "alice@example.com",
    storagePath: "offers/cand-1/off-1/offer.pdf",
    originalFileName: "offer.pdf",
    fileSizeBytes: 5000,
    sha256: "a".repeat(64),
    normalizedTextHash: "b".repeat(64),
    textShingles: ["s1"],
    forensicReport: {
      pageCount: 1,
      metadata: { creator: "Canva", producer: "Canva", creationDate: null, modDate: null },
      eofMarkers: 1,
      prevMarkers: 0,
      hasDigitalSignature: false,
      distinctFonts: ["Helvetica"],
      extractedCharCount: 400,
      imageObjectCount: 0,
      isImageOnly: false,
      signals: [
        {
          code: "METADATA_DESIGN_TOOL",
          severity: "LOW",
          explanation: "Created in Canva",
          isConclusiveProof: false,
        },
      ],
    },
    duplicateCheck: {
      exactFileMatchOfferId: null,
      normalizedTextMatchOfferIds: [],
      nearDuplicateMatches: [],
      reusedTemplateDetected: false,
      conflictingSubmissionDetected: false,
    },
    ocrUsed: false,
    ocrError: null,
    extractionSource: "GEMINI",
    extractionError: null,
    extractedData: {
      candidateName: "Alice Candidate",
      candidateEmail: "alice@example.com",
      companyName: "Acme Robotics Inc",
      roleTitle: "Engineer",
      offerId: "ACME-999",
      currency: "INR",
      paymentPeriod: "ANNUAL",
      baseSalary: 1_500_000,
      hra: 300_000,
      allowances: 200_000,
      employerPf: 50_000,
      variableCompensation: 450_000,
      equityAnnualized: 0,
      equityTotalGrant: null,
      equityVestingYears: null,
      statedTotalCtc: 2_500_000,
      totalCtcInWords: "Twenty Five Lakhs Only",
      statedFixedCtc: 2_050_000,
    },
    ctcVerification: {
      componentSum: 2_500_000,
      statedTotalCtc: 2_500_000,
      sumDiscrepancy: 0,
      sumCheckStatus: "MATCH",
      parsedWordsAmount: 2_500_000,
      wordsVsNumbersStatus: "MATCH",
      multiYearEquityInflationDetected: false,
      fixedTotal: 2_050_000,
      variableTotal: 450_000,
      statutoryPfStatus: "CONSISTENT",
      groundTruthStatus: "UNAVAILABLE",
      groundTruthDiffs: [],
    },
    verdict: "SUSPICIOUS",
    verdictReasons: ["Canva metadata indicator"],
    matchedCompanyId: "co-acme",
    matchedGroundTruthId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("Phase 5 Fraud Reporting, Locked Evidence Bundles, Blacklist Guard & Appeals", () => {
  let gateways: InMemoryServerGateways;
  let candCookie: string;
  let otherCandCookie: string;
  let hrVerifiedCookie: string;
  let admin1Cookie: string;
  let admin2Cookie: string;

  beforeEach(async () => {
    gateways = new InMemoryServerGateways();

    await gateways.companies.createCompany(makeCompany("co-acme", "VERIFIED"));

    candCookie = gateways.seedVerifiedUserWithSession(
      makeUser({ uid: "cand-1", email: "alice@example.com", role: "CANDIDATE" }),
    );
    otherCandCookie = gateways.seedVerifiedUserWithSession(
      makeUser({ uid: "cand-2", email: "bob@example.com", role: "CANDIDATE" }),
    );
    hrVerifiedCookie = gateways.seedVerifiedUserWithSession(
      makeUser({
        uid: "hr-acme",
        name: "Acme HR",
        email: "hr@acme.com",
        role: "HR",
        companyId: "co-acme",
        membershipStatus: "ACTIVE",
      }),
    );
    admin1Cookie = gateways.seedVerifiedUserWithSession(
      makeUser({ uid: "pa-1", email: "pa1@offertrust.io", role: "PLATFORM_ADMIN" }),
    );
    admin2Cookie = gateways.seedVerifiedUserWithSession(
      makeUser({ uid: "pa-2", email: "pa2@offertrust.io", role: "PLATFORM_ADMIN" }),
    );

    await gateways.offers.createOffer(makeOffer({ id: "off-suspicious", verdict: "SUSPICIOUS" }));
    await gateways.offers.createOffer(
      makeOffer({
        id: "off-forged",
        verdict: "MISMATCH",
        ctcVerification: {
          componentSum: 2_500_000,
          statedTotalCtc: 2_500_000,
          sumDiscrepancy: 0,
          sumCheckStatus: "MATCH",
          parsedWordsAmount: 2_500_000,
          wordsVsNumbersStatus: "MATCH",
          multiYearEquityInflationDetected: false,
          fixedTotal: 2_050_000,
          variableTotal: 450_000,
          statutoryPfStatus: "CONSISTENT",
          groundTruthStatus: "MISMATCH",
          groundTruthDiffs: [{ field: "totalCtc", submitted: 2_500_000, expected: 1_500_000 }],
        },
      }),
    );
  });

  const deps = () => ({ gateways, env: TEST_SERVER_ENV });

  const req = (url: string, cookie: string, init: RequestInit = {}) =>
    new Request(url, {
      ...init,
      headers: {
        origin: "http://localhost:3000",
        cookie: `offertrust_session=${cookie}`,
        ...(init.body && typeof init.body === "string"
          ? { "content-type": "application/json" }
          : {}),
        ...init.headers,
      },
    });

  it("supports .eml fraud reporting, rejects invalid/duplicate reports, and enforces locked Evidence Bundle immutability", async () => {
    // 1. Invalid report (missing target identifiers)
    const invalidRes = await handleCreateFraudReport(
      req("http://localhost:3000/api/fraud-reports", candCookie, {
        method: "POST",
        body: JSON.stringify({
          reportType: "FAKE_RECRUITER_EMAIL",
          description: "Missing all targets and attachments",
        }),
      }),
      deps(),
    );
    expect(invalidRes.status).toBe(400);

    // 2. Multipart report with .eml evidence
    const emlContent = [
      "From: Spoofed <hr@acme.com>",
      "Return-Path: <bounce@scam-domain.biz>",
      "Subject: Pay onboarding deposit",
      "Authentication-Results: mx; spf=fail; dkim=fail; dmarc=fail",
      "",
      "Body text",
    ].join("\r\n");

    const buildMultipart = () => {
      const fd = new FormData();
      fd.append(
        "payload",
        JSON.stringify({
          reportType: "FAKE_RECRUITER_EMAIL",
          suspiciousDomain: "scam-domain.biz",
          description: "Recruiter asked for advance onboarding deposit via spoofed email.",
        }),
      );
      fd.append("emlFile", new File([emlContent], "scam.eml", { type: "message/rfc822" }));
      return fd;
    };

    const okEmlRes = await handleCreateFraudReport(
      req("http://localhost:3000/api/fraud-reports", candCookie, {
        method: "POST",
        body: buildMultipart(),
      }),
      deps(),
    );
    expect(okEmlRes.status).toBe(201);
    const { fraudReport } = (await okEmlRes.json()) as {
      fraudReport: { id: string; emlAnalysis: { spfResult: string; anomalies: string[] } };
    };
    expect(fraudReport.emlAnalysis.spfResult).toBe("FAIL");
    expect(fraudReport.emlAnalysis.anomalies.length).toBeGreaterThan(0);

    // 3. Duplicate report rejected (409)
    const dupRes = await handleCreateFraudReport(
      req("http://localhost:3000/api/fraud-reports", candCookie, {
        method: "POST",
        body: buildMultipart(),
      }),
      deps(),
    );
    expect(dupRes.status).toBe(409);

    // 4. Assemble and lock bundle -> post-lock modification throws 409 EVIDENCE_BUNDLE_LOCKED
    const assembleRes = await handleAssembleEvidenceBundle(
      req("http://localhost:3000/api/evidence-bundles", admin1Cookie, {
        method: "POST",
        body: JSON.stringify({ reportId: fraudReport.id }),
      }),
      deps(),
    );
    expect(assembleRes.status).toBe(201);
    const { evidenceBundle } = (await assembleRes.json()) as {
      evidenceBundle: { bundleId: string };
    };

    const lockRes = await handleLockEvidenceBundle(
      req(
        `http://localhost:3000/api/evidence-bundles/${evidenceBundle.bundleId}/lock`,
        admin1Cookie,
        {
          method: "POST",
        },
      ),
      evidenceBundle.bundleId,
      deps(),
    );
    expect(lockRes.status).toBe(200);

    await expect(
      gateways.evidence.updateEvidenceBundle(evidenceBundle.bundleId, {
        qualifyingGrounds: ["VERIFIED_COMPANY_NON_ISSUED_OFFER"],
      }),
    ).rejects.toThrow(/immutable/i);

    const relockRes = await handleLockEvidenceBundle(
      req(
        `http://localhost:3000/api/evidence-bundles/${evidenceBundle.bundleId}/lock`,
        admin1Cookie,
        {
          method: "POST",
        },
      ),
      evidenceBundle.bundleId,
      deps(),
    );
    expect(relockRes.status).toBe(409);
  });

  it("blocks blacklisting on missing evidence, AI suspicion only, unverified company attestation, tampered hash, unauthorized role, and self-approval", async () => {
    // 1. Missing evidence bundle
    const missingEvidence = await handleCreateBlacklistDecision(
      req("http://localhost:3000/api/blacklist", admin1Cookie, {
        method: "POST",
        body: JSON.stringify({
          candidateUid: "cand-1",
          evidenceBundleId: "eb_nonexistent",
          reason: "Attempt without bundle",
        }),
      }),
      deps(),
    );
    expect(missingEvidence.status).toBe(403);

    // 2. Unauthorized HR cannot blacklist
    const hrBlacklistAttempt = await handleCreateBlacklistDecision(
      req("http://localhost:3000/api/blacklist", hrVerifiedCookie, {
        method: "POST",
        body: JSON.stringify({
          candidateUid: "cand-1",
          evidenceBundleId: "eb_any",
          reason: "HR trying to blacklist directly",
        }),
      }),
      deps(),
    );
    expect(hrBlacklistAttempt.status).toBe(403);

    // 3. AI suspicion / Canva metadata ONLY cannot blacklist even when locked!
    const aiReportRes = await handleCreateFraudReport(
      req("http://localhost:3000/api/fraud-reports", hrVerifiedCookie, {
        method: "POST",
        body: JSON.stringify({
          reportType: "FORGED_CANDIDATE_OFFER",
          offerId: "off-suspicious",
          subjectCandidateEmail: "alice@example.com",
          description: "Offer PDF was exported from Canva metadata only.",
        }),
      }),
      deps(),
    );
    const { fraudReport: aiReport } = (await aiReportRes.json()) as {
      fraudReport: { id: string };
    };
    const aiBundleRes = await handleAssembleEvidenceBundle(
      req("http://localhost:3000/api/evidence-bundles", admin1Cookie, {
        method: "POST",
        body: JSON.stringify({ reportId: aiReport.id }),
      }),
      deps(),
    );
    const { evidenceBundle: aiBundle } = (await aiBundleRes.json()) as {
      evidenceBundle: { bundleId: string };
    };
    await handleLockEvidenceBundle(
      req(`http://localhost:3000/api/evidence-bundles/${aiBundle.bundleId}/lock`, admin1Cookie, {
        method: "POST",
      }),
      aiBundle.bundleId,
      deps(),
    );

    const aiOnlyBlacklist = await handleCreateBlacklistDecision(
      req("http://localhost:3000/api/blacklist", admin1Cookie, {
        method: "POST",
        body: JSON.stringify({
          candidateUid: "cand-1",
          evidenceBundleId: aiBundle.bundleId,
          reason: "Trying to blacklist based on AI suspicion alone",
        }),
      }),
      deps(),
    );
    expect(aiOnlyBlacklist.status).toBe(403);
    expect(((await aiOnlyBlacklist.json()) as { error: { code: string } }).error.code).toBe(
      "NON_QUALIFYING_EVIDENCE",
    );

    // 4. Separation of duties: Platform Admin who filed report cannot approve blacklist decision
    const selfReportRes = await handleCreateFraudReport(
      req("http://localhost:3000/api/fraud-reports", admin1Cookie, {
        method: "POST",
        body: JSON.stringify({
          reportType: "ALTERED_COMPENSATION",
          offerId: "off-forged",
          subjectCandidateEmail: "alice@example.com",
          description: "Admin 1 reporting altered CTC.",
        }),
      }),
      deps(),
    );
    const { fraudReport: selfReport } = (await selfReportRes.json()) as {
      fraudReport: { id: string };
    };
    const selfBundleRes = await handleAssembleEvidenceBundle(
      req("http://localhost:3000/api/evidence-bundles", admin1Cookie, {
        method: "POST",
        body: JSON.stringify({ reportId: selfReport.id }),
      }),
      deps(),
    );
    const { evidenceBundle: selfBundle } = (await selfBundleRes.json()) as {
      evidenceBundle: { bundleId: string };
    };
    await handleLockEvidenceBundle(
      req(`http://localhost:3000/api/evidence-bundles/${selfBundle.bundleId}/lock`, admin1Cookie, {
        method: "POST",
      }),
      selfBundle.bundleId,
      deps(),
    );
    const sepDutiesRes = await handleCreateBlacklistDecision(
      req("http://localhost:3000/api/blacklist", admin1Cookie, {
        method: "POST",
        body: JSON.stringify({
          candidateUid: "cand-1",
          evidenceBundleId: selfBundle.bundleId,
          reason: "Same admin attempting self-approval",
        }),
      }),
      deps(),
    );
    expect(sepDutiesRes.status).toBe(403);

    // 5. Verified company attestation -> suspended company later invalidates qualifying ground
    const attReportRes = await handleCreateFraudReport(
      req("http://localhost:3000/api/fraud-reports", hrVerifiedCookie, {
        method: "POST",
        body: JSON.stringify({
          reportType: "ALTERED_COMPENSATION",
          offerId: "off-forged",
          subjectCandidateEmail: "alice@example.com",
          description: "Altered total CTC from 1.5M to 2.5M confirmed against ground truth.",
          attestation: {
            attestationType: "ALTERED_COMPENSATION",
            expectedOfferCode: "ACME-999",
            expectedTotalCtc: 1_500_000,
            notes: "Verified HR records show 1.5M CTC.",
          },
        }),
      }),
      deps(),
    );
    expect(attReportRes.status).toBe(201);
    const { fraudReport: attReport } = (await attReportRes.json()) as {
      fraudReport: { id: string };
    };
    const attBundleRes = await handleAssembleEvidenceBundle(
      req("http://localhost:3000/api/evidence-bundles", admin1Cookie, {
        method: "POST",
        body: JSON.stringify({ reportId: attReport.id }),
      }),
      deps(),
    );
    const { evidenceBundle: attBundle } = (await attBundleRes.json()) as {
      evidenceBundle: { bundleId: string };
    };

    // Unlocked bundle rejected
    const unlockedBlacklist = await handleCreateBlacklistDecision(
      req("http://localhost:3000/api/blacklist", admin2Cookie, {
        method: "POST",
        body: JSON.stringify({
          candidateUid: "cand-1",
          evidenceBundleId: attBundle.bundleId,
          reason: "Attempting before lock",
        }),
      }),
      deps(),
    );
    expect(unlockedBlacklist.status).toBe(409);

    // Lock bundle
    await handleLockEvidenceBundle(
      req(`http://localhost:3000/api/evidence-bundles/${attBundle.bundleId}/lock`, admin1Cookie, {
        method: "POST",
      }),
      attBundle.bundleId,
      deps(),
    );

    // Tamper hash directly in storage -> hash mismatch detected (409)
    const rawLocked = gateways.evidenceBundles.get(attBundle.bundleId)!;
    const savedHash = rawLocked.manifestSha256;
    rawLocked.originalDocumentHash = "f".repeat(64);
    const hashMismatchRes = await handleCreateBlacklistDecision(
      req("http://localhost:3000/api/blacklist", admin2Cookie, {
        method: "POST",
        body: JSON.stringify({
          candidateUid: "cand-1",
          evidenceBundleId: attBundle.bundleId,
          reason: "Should fail hash check",
        }),
      }),
      deps(),
    );
    expect(hashMismatchRes.status).toBe(409);
    expect(((await hashMismatchRes.json()) as { error: { code: string } }).error.code).toBe(
      "EVIDENCE_HASH_MISMATCH",
    );
    // Restore clean hash
    rawLocked.originalDocumentHash = "a".repeat(64);
    rawLocked.manifestSha256 = savedHash;

    // Suspend company -> unverified company attestation cannot blacklist
    await gateways.companies.updateCompany("co-acme", { status: "SUSPENDED" });
    const unverifiedCoRes = await handleCreateBlacklistDecision(
      req("http://localhost:3000/api/blacklist", admin2Cookie, {
        method: "POST",
        body: JSON.stringify({
          candidateUid: "cand-1",
          evidenceBundleId: attBundle.bundleId,
          reason: "Company was suspended",
        }),
      }),
      deps(),
    );
    expect(unverifiedCoRes.status).toBe(403);

    // Restore VERIFIED company -> valid locked qualifying bundle succeeds!
    await gateways.companies.updateCompany("co-acme", { status: "VERIFIED" });
    const validBlacklist = await handleCreateBlacklistDecision(
      req("http://localhost:3000/api/blacklist", admin2Cookie, {
        method: "POST",
        body: JSON.stringify({
          candidateUid: "cand-1",
          evidenceBundleId: attBundle.bundleId,
          reason: "Verified employer ground-truth mismatch confirmed.",
        }),
      }),
      deps(),
    );
    expect(validBlacklist.status).toBe(201);
    const { blacklistRecord } = (await validBlacklist.json()) as {
      blacklistRecord: { id: string; status: string };
    };
    expect(blacklistRecord.status).toBe("ACTIVE");

    // Candidate received notification
    const notifsRes = await handleListMyNotifications(
      req("http://localhost:3000/api/notifications", candCookie),
      deps(),
    );
    const { notifications } = (await notifsRes.json()) as {
      notifications: Array<{ type: string }>;
    };
    expect(notifications.some((n) => n.type === "BLACKLIST_ISSUED")).toBe(true);

    // Wrong candidate cannot file appeal on cand-1's blacklist record
    const wrongAppeal = await handleCreateAppeal(
      req("http://localhost:3000/api/appeals", otherCandCookie, {
        method: "POST",
        body: JSON.stringify({
          blacklistRecordId: blacklistRecord.id,
          statement: "Attempting to hijack someone else's appeal.",
        }),
      }),
      deps(),
    );
    expect(wrongAppeal.status).toBe(403);

    // Candidate files appeal -> status becomes UNDER_APPEAL -> Platform Admin overturns
    const appealRes = await handleCreateAppeal(
      req("http://localhost:3000/api/appeals", candCookie, {
        method: "POST",
        body: JSON.stringify({
          blacklistRecordId: blacklistRecord.id,
          statement: "Company submitted an outdated offer revision code; revised offer attached.",
        }),
      }),
      deps(),
    );
    expect(appealRes.status).toBe(201);
    const { appeal } = (await appealRes.json()) as { appeal: { id: string } };

    const resolveRes = await handleResolveAppeal(
      req(`http://localhost:3000/api/appeals/${appeal.id}/resolve`, admin1Cookie, {
        method: "POST",
        body: JSON.stringify({
          decision: "OVERTURNED",
          resolutionReason: "Employer confirmed revised offer code; blacklist overturned.",
        }),
      }),
      appeal.id,
      deps(),
    );
    expect(resolveRes.status).toBe(200);
    const resolvedBody = (await resolveRes.json()) as {
      appeal: { status: string };
      blacklistRecord: { status: string };
    };
    expect(resolvedBody.appeal.status).toBe("OVERTURNED");
    expect(resolvedBody.blacklistRecord.status).toBe("OVERTURNED");
  });
});
