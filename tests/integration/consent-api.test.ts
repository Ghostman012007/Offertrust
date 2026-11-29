import { beforeEach, describe, expect, it } from "vitest";
import {
  handleCreateConsentRequest,
  handleGetCandidateAccessHistory,
  handleReadConsentedOffer,
  handleRespondConsentRequest,
  handleRevokeConsentRequest,
} from "@/lib/consent/service";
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

function makeCompany(
  id: string,
  name: string,
  status: CompanyRecord["status"] = "VERIFIED",
): CompanyRecord {
  return {
    id,
    name,
    officialWebsite: `https://${id}.com`,
    officialDomain: `${id}.com`,
    supportingDetails: "Registry verified",
    registrationId: `CIN-${id}`,
    applicantUid: "hr-app",
    applicantEmail: `hr@${id}.com`,
    domainVerificationToken: "tok",
    domainVerified: true,
    domainVerifiedAt: "2026-01-01T00:00:00.000Z",
    status,
    reviewNotes: "Verified",
    reviewedByUid: "pa-1",
    reviewedAt: "2026-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function makeOffer(id: string, ownerUid: string, ownerEmail: string): OfferRecord {
  return {
    id,
    ownerUid,
    ownerEmail,
    storagePath: `offers/${ownerUid}/${id}/file.pdf`,
    originalFileName: "offer.pdf",
    fileSizeBytes: 12000,
    sha256: "a".repeat(64),
    normalizedTextHash: "b".repeat(64),
    textShingles: ["shingle-1"],
    forensicReport: {
      pageCount: 1,
      metadata: { creator: "HR System", producer: "PDF", creationDate: null, modDate: null },
      eofMarkers: 1,
      prevMarkers: 0,
      hasDigitalSignature: false,
      distinctFonts: ["Helvetica"],
      extractedCharCount: 400,
      imageObjectCount: 0,
      isImageOnly: false,
      signals: [],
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
      candidateEmail: ownerEmail,
      companyName: "Acme Robotics Inc",
      roleTitle: "Principal Engineer",
      offerId: "ACME-900",
      currency: "INR",
      paymentPeriod: "ANNUAL",
      baseSalary: 2_000_000,
      hra: 500_000,
      allowances: 200_000,
      employerPf: 100_000,
      variableCompensation: 400_000,
      equityAnnualized: 300_000,
      equityTotalGrant: null,
      equityVestingYears: null,
      statedTotalCtc: 3_500_000,
      totalCtcInWords: "Thirty Five Lakhs Only",
      statedFixedCtc: 2_800_000,
    },
    ctcVerification: {
      componentSum: 3_500_000,
      statedTotalCtc: 3_500_000,
      sumDiscrepancy: 0,
      sumCheckStatus: "MATCH",
      parsedWordsAmount: 3_500_000,
      wordsVsNumbersStatus: "MATCH",
      multiYearEquityInflationDetected: false,
      fixedTotal: 2_800_000,
      variableTotal: 400_000,
      statutoryPfStatus: "CONSISTENT",
      groundTruthStatus: "MATCH",
      groundTruthDiffs: [],
    },
    verdict: "VERIFIED",
    verdictReasons: ["Verified against ground truth."],
    matchedCompanyId: "acme",
    matchedGroundTruthId: "gt-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("Phase 4 Candidate Consent & Controlled HR Review Integration", () => {
  let gateways: InMemoryServerGateways;
  let candCookie: string;
  let hrACookie: string;
  let hrBCookie: string;
  let unassignedHrCookie: string;
  const offerId = "off_phase4_001";

  beforeEach(async () => {
    gateways = new InMemoryServerGateways();

    await gateways.companies.createCompany(makeCompany("co-a", "Alpha Hiring Corp", "VERIFIED"));
    await gateways.companies.createCompany(makeCompany("co-b", "Beta Staffing Ltd", "VERIFIED"));

    candCookie = gateways.seedVerifiedUserWithSession(
      makeUser({ uid: "cand-1", email: "alice@example.com", role: "CANDIDATE" }),
    );
    hrACookie = gateways.seedVerifiedUserWithSession(
      makeUser({
        uid: "hr-a",
        name: "Hannah HR",
        email: "hannah@co-a.com",
        role: "HR",
        companyId: "co-a",
        membershipStatus: "ACTIVE",
      }),
    );
    hrBCookie = gateways.seedVerifiedUserWithSession(
      makeUser({
        uid: "hr-b",
        name: "Victor Beta",
        email: "victor@co-b.com",
        role: "HR",
        companyId: "co-b",
        membershipStatus: "ACTIVE",
      }),
    );
    unassignedHrCookie = gateways.seedVerifiedUserWithSession(
      makeUser({
        uid: "hr-free",
        name: "Unassigned HR",
        email: "free@unverified.com",
        role: "HR",
        companyId: null,
        membershipStatus: "UNASSIGNED",
      }),
    );

    await gateways.offers.createOffer(makeOffer(offerId, "cand-1", "alice@example.com"));
  });

  const deps = () => ({ gateways, env: TEST_SERVER_ENV });

  const reqWithCookie = (url: string, cookie: string, init: RequestInit = {}) =>
    new Request(url, {
      ...init,
      headers: {
        origin: "http://localhost:3000",
        cookie: `offertrust_session=${cookie}`,
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...init.headers,
      },
    });

  it("blocks CTC before consent, supports partial approval, rejects unapproved fields, and records audit logs", async () => {
    // Before any consent, HR cannot view offer
    const preConsentRead = await handleReadConsentedOffer(
      reqWithCookie(`http://localhost:3000/api/hr/offers/${offerId}/consented`, hrACookie),
      offerId,
      deps(),
    );
    expect(preConsentRead.status).toBe(403);

    // Unauthorized unassigned HR cannot create consent request
    const unauthReq = await handleCreateConsentRequest(
      reqWithCookie("http://localhost:3000/api/consent/requests", unassignedHrCookie, {
        method: "POST",
        body: JSON.stringify({
          candidateEmail: "alice@example.com",
          offerId,
          purpose: "Verify offer",
          requestedFields: ["authenticityStatus", "verifiedCtc"],
        }),
      }),
      deps(),
    );
    expect(unauthReq.status).toBe(403);

    // HR creates valid consent request
    const createRes = await handleCreateConsentRequest(
      reqWithCookie("http://localhost:3000/api/consent/requests", hrACookie, {
        method: "POST",
        body: JSON.stringify({
          candidateEmail: "alice@example.com",
          offerId,
          purpose: "Final offer compensation verification",
          requestedFields: ["authenticityStatus", "verifiedCtc", "fixedVariableBreakdown", "role"],
          expiresInHours: 48,
        }),
      }),
      deps(),
    );
    expect(createRes.status).toBe(201);
    const { consentRequest } = (await createRes.json()) as {
      consentRequest: { id: string; status: string };
    };
    expect(consentRequest.status).toBe("PENDING");

    // Duplicate pending permission request returns 409 CONFLICT
    const dupRes = await handleCreateConsentRequest(
      reqWithCookie("http://localhost:3000/api/consent/requests", hrACookie, {
        method: "POST",
        body: JSON.stringify({
          candidateEmail: "alice@example.com",
          offerId,
          purpose: "Duplicate request",
          requestedFields: ["authenticityStatus"],
        }),
      }),
      deps(),
    );
    expect(dupRes.status).toBe(409);

    // Still PENDING -> HR read remains blocked
    const pendingRead = await handleReadConsentedOffer(
      reqWithCookie(
        `http://localhost:3000/api/hr/offers/${offerId}/consented?requestId=${consentRequest.id}`,
        hrACookie,
      ),
      offerId,
      deps(),
    );
    expect(pendingRead.status).toBe(403);

    // Candidate grants PARTIAL approval (only authenticityStatus + role; confidential CTC excluded!)
    const partialRes = await handleRespondConsentRequest(
      reqWithCookie(
        `http://localhost:3000/api/consent/requests/${consentRequest.id}/respond`,
        candCookie,
        {
          method: "POST",
          body: JSON.stringify({
            decision: "APPROVE_SELECTED",
            approvedFields: ["authenticityStatus", "role"],
          }),
        },
      ),
      consentRequest.id,
      deps(),
    );
    expect(partialRes.status).toBe(200);
    expect(
      ((await partialRes.json()) as { consentRequest: { status: string } }).consentRequest.status,
    ).toBe("PARTIAL");

    // HR reads approved fields -> confidential CTC fields are strictly absent!
    const okRead = await handleReadConsentedOffer(
      reqWithCookie(
        `http://localhost:3000/api/hr/offers/${offerId}/consented?requestId=${consentRequest.id}`,
        hrACookie,
      ),
      offerId,
      deps(),
    );
    expect(okRead.status).toBe(200);
    const { consentedOffer } = (await okRead.json()) as {
      consentedOffer: Record<string, unknown>;
    };
    expect(consentedOffer.authenticityStatus).toBeDefined();
    expect(consentedOffer.role).toEqual({ roleTitle: "Principal Engineer" });
    expect(consentedOffer.verifiedCtc).toBeUndefined();
    expect(consentedOffer.fixedVariableBreakdown).toBeUndefined();

    // HR attempting to query unapproved field `verifiedCtc` is rejected 403 + DENIED log recorded
    const unapprovedFieldRes = await handleReadConsentedOffer(
      reqWithCookie(
        `http://localhost:3000/api/hr/offers/${offerId}/consented?requestId=${consentRequest.id}&fields=verifiedCtc`,
        hrACookie,
      ),
      offerId,
      deps(),
    );
    expect(unapprovedFieldRes.status).toBe(403);

    // Wrong company HR cannot read Company A's grant
    const wrongCompanyRes = await handleReadConsentedOffer(
      reqWithCookie(
        `http://localhost:3000/api/hr/offers/${offerId}/consented?requestId=${consentRequest.id}`,
        hrBCookie,
      ),
      offerId,
      deps(),
    );
    expect(wrongCompanyRes.status).toBe(403);

    // Candidate views access audit history
    const historyRes = await handleGetCandidateAccessHistory(
      reqWithCookie("http://localhost:3000/api/consent/access-history", candCookie),
      deps(),
    );
    expect(historyRes.status).toBe(200);
    const { accessHistory } = (await historyRes.json()) as {
      accessHistory: Array<{ outcome: string; fieldsViewed: string[] }>;
    };
    expect(accessHistory.some((l) => l.outcome === "SUCCESS")).toBe(true);
    expect(accessHistory.some((l) => l.outcome === "DENIED")).toBe(true);
  });

  it("handles full approval, denial, expiry, revocation, concurrent revocation, and fail-closed audit errors", async () => {
    // 1. Full approval -> verifiedCtc returned -> then revocation blocks subsequent read
    const req1Res = await handleCreateConsentRequest(
      reqWithCookie("http://localhost:3000/api/consent/requests", hrACookie, {
        method: "POST",
        body: JSON.stringify({
          candidateEmail: "alice@example.com",
          offerId,
          purpose: "Full CTC verification",
          requestedFields: ["authenticityStatus", "verifiedCtc", "fixedVariableBreakdown"],
        }),
      }),
      deps(),
    );
    const { consentRequest: cr1 } = (await req1Res.json()) as {
      consentRequest: { id: string };
    };

    const approveAll = await handleRespondConsentRequest(
      reqWithCookie(`http://localhost:3000/api/consent/requests/${cr1.id}/respond`, candCookie, {
        method: "POST",
        body: JSON.stringify({ decision: "APPROVE_ALL" }),
      }),
      cr1.id,
      deps(),
    );
    expect(approveAll.status).toBe(200);

    // Failed audit creation MUST fail closed and expose ZERO CTC fields
    gateways.failNextConsentAuditWrite = true;
    const failedAuditRes = await handleReadConsentedOffer(
      reqWithCookie(
        `http://localhost:3000/api/hr/offers/${offerId}/consented?requestId=${cr1.id}`,
        hrACookie,
      ),
      offerId,
      deps(),
    );
    expect(failedAuditRes.status).toBe(500);
    const failedAuditJson = JSON.stringify(await failedAuditRes.json());
    expect(failedAuditJson).not.toContain("3500000");

    // Normal full read succeeds
    const fullRead = await handleReadConsentedOffer(
      reqWithCookie(
        `http://localhost:3000/api/hr/offers/${offerId}/consented?requestId=${cr1.id}`,
        hrACookie,
      ),
      offerId,
      deps(),
    );
    expect(fullRead.status).toBe(200);
    const fullBody = (await fullRead.json()) as {
      consentedOffer: { verifiedCtc?: { statedTotalCtc: number } };
    };
    expect(fullBody.consentedOffer.verifiedCtc?.statedTotalCtc).toBe(3_500_000);

    // Concurrent revocation mid-flight blocks access atomically
    gateways.onBeforeConsumeConsent = async () => {
      await gateways.consent.updateConsentRequest(cr1.id, {
        status: "REVOKED",
        approvedFields: [],
        revokedAt: new Date().toISOString(),
      });
    };
    const concurrentRead = await handleReadConsentedOffer(
      reqWithCookie(
        `http://localhost:3000/api/hr/offers/${offerId}/consented?requestId=${cr1.id}`,
        hrACookie,
      ),
      offerId,
      deps(),
    );
    expect(concurrentRead.status).toBe(403);
    gateways.onBeforeConsumeConsent = null;

    // 2. Explicit revocation via API blocks access
    const req2Res = await handleCreateConsentRequest(
      reqWithCookie("http://localhost:3000/api/consent/requests", hrACookie, {
        method: "POST",
        body: JSON.stringify({
          candidateEmail: "alice@example.com",
          offerId,
          purpose: "Re-verification",
          requestedFields: ["verifiedCtc"],
        }),
      }),
      deps(),
    );
    const { consentRequest: cr2 } = (await req2Res.json()) as { consentRequest: { id: string } };
    await handleRespondConsentRequest(
      reqWithCookie(`http://localhost:3000/api/consent/requests/${cr2.id}/respond`, candCookie, {
        method: "POST",
        body: JSON.stringify({ decision: "APPROVE_ALL" }),
      }),
      cr2.id,
      deps(),
    );
    const revokeRes = await handleRevokeConsentRequest(
      reqWithCookie(`http://localhost:3000/api/consent/requests/${cr2.id}/revoke`, candCookie, {
        method: "POST",
      }),
      cr2.id,
      deps(),
    );
    expect(revokeRes.status).toBe(200);
    const postRevokeRead = await handleReadConsentedOffer(
      reqWithCookie(
        `http://localhost:3000/api/hr/offers/${offerId}/consented?requestId=${cr2.id}`,
        hrACookie,
      ),
      offerId,
      deps(),
    );
    expect(postRevokeRead.status).toBe(403);

    // 3. Consent denial blocks access
    const req3Res = await handleCreateConsentRequest(
      reqWithCookie("http://localhost:3000/api/consent/requests", hrACookie, {
        method: "POST",
        body: JSON.stringify({
          candidateEmail: "alice@example.com",
          offerId,
          purpose: "Denied test",
          requestedFields: ["verifiedCtc"],
        }),
      }),
      deps(),
    );
    const { consentRequest: cr3 } = (await req3Res.json()) as { consentRequest: { id: string } };
    await handleRespondConsentRequest(
      reqWithCookie(`http://localhost:3000/api/consent/requests/${cr3.id}/respond`, candCookie, {
        method: "POST",
        body: JSON.stringify({ decision: "DENY" }),
      }),
      cr3.id,
      deps(),
    );
    const deniedRead = await handleReadConsentedOffer(
      reqWithCookie(
        `http://localhost:3000/api/hr/offers/${offerId}/consented?requestId=${cr3.id}`,
        hrACookie,
      ),
      offerId,
      deps(),
    );
    expect(deniedRead.status).toBe(403);

    // 4. Expired consent grant blocks access
    const req4Res = await handleCreateConsentRequest(
      reqWithCookie("http://localhost:3000/api/consent/requests", hrACookie, {
        method: "POST",
        body: JSON.stringify({
          candidateEmail: "alice@example.com",
          offerId,
          purpose: "Expiry test",
          requestedFields: ["verifiedCtc"],
        }),
      }),
      deps(),
    );
    const { consentRequest: cr4 } = (await req4Res.json()) as { consentRequest: { id: string } };
    await handleRespondConsentRequest(
      reqWithCookie(`http://localhost:3000/api/consent/requests/${cr4.id}/respond`, candCookie, {
        method: "POST",
        body: JSON.stringify({ decision: "APPROVE_ALL" }),
      }),
      cr4.id,
      deps(),
    );
    await gateways.consent.updateConsentRequest(cr4.id, {
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const expiredRead = await handleReadConsentedOffer(
      reqWithCookie(
        `http://localhost:3000/api/hr/offers/${offerId}/consented?requestId=${cr4.id}`,
        hrACookie,
      ),
      offerId,
      deps(),
    );
    expect(expiredRead.status).toBe(403);
  });
});
