/**
 * Phase 7 — Negative Security Tests
 *
 * Verifies that all security invariants hold by testing rejection paths.
 * Uses real service handlers with mocked gateways/auth.
 */
// @vitest-environment node
import { describe, it, expect, vi } from "vitest";

// ─── Mock infrastructure ──────────────────────────────────────────────────────

vi.mock("@/lib/auth/session", () => ({
  authenticateRequest: vi.fn(),
}));

vi.mock("@/lib/auth/csrf", () => ({
  assertTrustedOrigin: vi.fn(), // Allow all in tests
}));

vi.mock("@/lib/rate-limit", () => ({
  authRateLimiter: {},
  enforceRateLimit: vi.fn(),
}));

vi.mock("@/lib/env", () => ({
  getServerEnv: vi.fn(() => makeEnv()),
}));

import type { ServerGateways } from "@/lib/adapters/firebase-admin";
import { authenticateRequest } from "@/lib/auth/session";
import { UnauthorizedError, ForbiddenError } from "@/lib/errors";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeEnv() {
  return {
    AUTH_SESSION_COOKIE_NAME: "session",
    AUTH_SESSION_MAX_AGE_SECONDS: 3600,
    ALLOWED_ORIGINS: ["http://localhost:3000"],
    NODE_ENV: "test" as const,
  };
}

function makeUser(overrides: Record<string, unknown> = {}) {
  return {
    uid: "uid-alice",
    email: "alice@example.com",
    role: "CANDIDATE" as const,
    emailVerified: true,
    status: "ACTIVE" as const,
    companyId: null,
    membershipStatus: "ACTIVE" as const,
    ...overrides,
  };
}

function makeCompany(overrides: Record<string, unknown> = {}) {
  return {
    id: "co-1",
    name: "ACME Corp",
    domain: "acme.com",
    status: "VERIFIED",
    adminUid: "uid-admin",
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeBlacklist(overrides: Record<string, unknown> = {}) {
  return {
    id: "bl-1",
    candidateUid: "uid-alice",
    offerId: "offer-1",
    addedByUid: "uid-admin-1",
    evidenceBundleId: "bundle-1",
    status: "ACTIVE" as const,
    reason: "Fake offer",
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeBundle(overrides: Record<string, unknown> = {}) {
  return {
    id: "bundle-1",
    candidateUid: "uid-alice",
    offerId: "offer-1",
    lockedAt: new Date().toISOString(),
    lockedByUid: "uid-admin-1",
    manifestSha256: "deadbeef",
    items: [],
    createdByUid: "uid-admin-1",
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeGateways(overrides: Partial<Record<string, unknown>> = {}): ServerGateways {
  return {
    users: {
      getUserBySessionCookie: vi.fn(),
      getUserByEmail: vi.fn(),
      getUserById: vi.fn(),
      getUserProfile: vi.fn(),
      updateUserRole: vi.fn(),
      updateUserProfile: vi.fn(),
      updateUserStatus: vi.fn(),
      recordSecurityAuditEvent: vi.fn().mockResolvedValue(undefined),
      revokeUserSessions: vi.fn().mockResolvedValue(undefined),
    },
    auth: {
      setAuthUserDisabled: vi.fn().mockResolvedValue(undefined),
      setCustomUserClaims: vi.fn().mockResolvedValue(undefined),
      revokeRefreshTokens: vi.fn().mockResolvedValue(undefined),
    },
    companies: {
      getCompanyById: vi.fn(),
      getCompanyByDomain: vi.fn(),
      listCompanies: vi.fn(),
      createCompany: vi.fn(),
      updateCompany: vi.fn(),
    },
    offers: {
      getOfferById: vi.fn(),
      getOfferBySha256: vi.fn(),
      listOffersByOwner: vi.fn(),
      createOffer: vi.fn(),
      updateOffer: vi.fn(),
      createCompanyGroundTruthOffer: vi.fn(),
      listGroundTruthOffersByCompany: vi.fn(),
    },
    consent: {
      getConsentRequestById: vi.fn(),
      findDuplicateConsentRequest: vi.fn(),
      createConsentRequest: vi.fn(),
      updateConsentRequest: vi.fn(),
      listConsentRequestsByCandidate: vi.fn(),
      listConsentRequestsByCompany: vi.fn(),
      listConsentRequestsForCompany: vi.fn(),
      verifyActiveConsentAndRecordAudit: vi.fn(),
      writeConsentAccessLog: vi.fn().mockResolvedValue(undefined),
    },
    evidence: {
      createFraudReport: vi.fn(),
      listFraudReports: vi.fn(),
      getFraudReportById: vi.fn(),
      createEvidenceBundle: vi.fn(),
      getEvidenceBundleById: vi.fn(),
      lockEvidenceBundle: vi.fn(),
      listEvidenceBundleItems: vi.fn(),
      createBlacklistRecord: vi.fn(),
      getBlacklistRecordById: vi.fn(),
      getBlacklistRecordByCandidateUid: vi.fn(),
      updateBlacklistRecord: vi.fn(),
      createAppeal: vi.fn(),
      getAppealById: vi.fn(),
      resolveAppeal: vi.fn(),
    },
    storage: {
      uploadPdf: vi.fn(),
      getPdfDownloadUrl: vi.fn(),
    },
    ...overrides,
  } as unknown as ServerGateways;
}

function makeJsonRequest(url: string, method: string, body: unknown, uid?: string): Request {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    origin: "http://localhost:3000",
  };
  if (uid) {
    headers["cookie"] = `session=tok-${uid}`;
  }
  return new Request(url, {
    method,
    headers,
    body: method !== "GET" ? JSON.stringify(body) : undefined,
  });
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("Invariant 1 — CANDIDATE role cannot perform HR consent request", () => {
  it("returns 403 FORBIDDEN when CANDIDATE tries to create consent request", async () => {
    const { handleCreateConsentRequest } = await import("@/lib/consent/service");
    const gateways = makeGateways();
    const candUser = makeUser({ uid: "uid-alice", role: "CANDIDATE" });
    vi.mocked(authenticateRequest).mockResolvedValueOnce({ user: candUser } as never);

    const req = makeJsonRequest(
      "http://localhost:3000/api/consent",
      "POST",
      {
        offerId: "offer-1",
        candidateEmail: "bob@example.com",
        requestedFields: ["role"],
        purposeStatement: "Background check",
        expiresInDays: 7,
      },
      "uid-alice",
    );
    const res = await handleCreateConsentRequest(req, { gateways, env: makeEnv() });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error.code).toBe("FORBIDDEN");
  });
});

describe("Invariant 2 — Unauthenticated requests are rejected", () => {
  it("returns 401 when session authentication fails", async () => {
    const { handleListMyOffers } = await import("@/lib/offers/service");
    const gateways = makeGateways();
    vi.mocked(authenticateRequest).mockRejectedValueOnce(
      new UnauthorizedError("UNAUTHENTICATED", "Authentication required."),
    );

    const req = new Request("http://localhost:3000/api/offers", {
      method: "GET",
      headers: { origin: "http://localhost:3000" },
    });
    const res = await handleListMyOffers(req, { gateways, env: makeEnv() });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.code).toBe("UNAUTHENTICATED");
  });
});

describe("Invariant 3 — Suspended user cannot access API", () => {
  it("returns 403 ACCOUNT_SUSPENDED when user is suspended", async () => {
    const { handleListMyOffers } = await import("@/lib/offers/service");
    const gateways = makeGateways();
    vi.mocked(authenticateRequest).mockRejectedValueOnce(
      new ForbiddenError("ACCOUNT_SUSPENDED", "Account has been suspended."),
    );

    const req = makeJsonRequest("http://localhost:3000/api/offers", "GET", {}, "uid-suspended");
    const res = await handleListMyOffers(req, { gateways, env: makeEnv() });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error.code).toBe("ACCOUNT_SUSPENDED");
  });
});

describe("Invariant 4 — Platform Admin cannot self-suspend (409 CONFLICT)", () => {
  it("returns 409 when PLATFORM_ADMIN tries to suspend themselves", async () => {
    const { handleAdminUpdateUserStatus } = await import("@/lib/companies/service");
    const gateways = makeGateways();
    const adminUser = makeUser({
      uid: "uid-admin",
      role: "PLATFORM_ADMIN",
      companyId: null,
    });
    vi.mocked(authenticateRequest).mockResolvedValueOnce({ user: adminUser } as never);

    const req = makeJsonRequest(
      "http://localhost:3000/api/admin/users/uid-admin/status",
      "PATCH",
      { status: "SUSPENDED" },
      "uid-admin",
    );
    const res = await handleAdminUpdateUserStatus(req, "uid-admin", {
      gateways,
      env: makeEnv(),
    });
    // Self-suspend check fires before JSON parsing → returns 409 CONFLICT
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe("CONFLICT");
  });
});

describe("Invariant 5 — HR cannot list ground-truth offers (Company Admin only)", () => {
  it("returns 403 when HR user tries to list GT offers", async () => {
    const { handleListCompanyGroundTruthOffers } = await import("@/lib/offers/service");
    const gateways = makeGateways();
    const hrUser = makeUser({ uid: "uid-hr", role: "HR", companyId: "co-1" });
    vi.mocked(authenticateRequest).mockResolvedValueOnce({ user: hrUser } as never);

    const req = new Request("http://localhost:3000/api/offers/ground-truth?companyId=co-1", {
      method: "GET",
      headers: { origin: "http://localhost:3000", cookie: "session=tok-uid-hr" },
    });
    const res = await handleListCompanyGroundTruthOffers(req, { gateways, env: makeEnv() });
    expect(res.status).toBe(403);
  });
});

describe("Invariant 6 — Blacklist requires locked Evidence Bundle", () => {
  it("returns 409 CONFLICT when bundle is not locked", async () => {
    const { handleCreateBlacklistDecision } = await import("@/lib/evidence/service");
    const gateways = makeGateways();
    const adminUser = makeUser({
      uid: "uid-admin-2",
      role: "PLATFORM_ADMIN",
      companyId: null,
    });
    const unlockedBundle = makeBundle({ locked: false, lockedAt: null, lockedByUid: null });
    vi.mocked(authenticateRequest).mockResolvedValueOnce({ user: adminUser } as never);
    (gateways.evidence.getEvidenceBundleById as ReturnType<typeof vi.fn>).mockResolvedValue(
      unlockedBundle,
    );

    const req = makeJsonRequest(
      "http://localhost:3000/api/evidence/blacklist",
      "POST",
      {
        candidateUid: "uid-alice",
        evidenceBundleId: "bundle-1",
        reason: "Fake offer letter verified against ground truth",
      },
      "uid-admin-2",
    );
    const res = await handleCreateBlacklistDecision(req, { gateways, env: makeEnv() });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe("CONFLICT");
  });
});

describe("Invariant 7 — Same admin/reporter cannot approve their own blacklist", () => {
  it("returns 403 when report filer attempts to approve the blacklist decision", async () => {
    const { handleCreateBlacklistDecision } = await import("@/lib/evidence/service");
    const { computeEvidenceManifestSha256, extractBundleManifest } =
      await import("@/lib/evidence/bundle");
    const gateways = makeGateways();
    const adminUser = makeUser({
      uid: "uid-admin-1",
      role: "PLATFORM_ADMIN",
      companyId: null,
    });
    const baseBundle = {
      bundleId: "bundle-1",
      reportId: "rep-1",
      offerId: "offer-1",
      subjectCandidateUid: "uid-alice",
      offerSha256: "aabbcc",
      emlSha256: null,
      companyAttestationId: null,
      deterministicDifferences: [],
      qualifyingGrounds: ["COMPANY_GROUND_TRUTH_MISMATCH"],
      nonQualifyingSignals: [],
      verificationStatus: "QUALIFIED" as const,
      createdAt: new Date().toISOString(),
      createdByUid: "uid-admin-1",
      locked: true,
      lockedAt: new Date().toISOString(),
      lockedByUid: "uid-admin-1",
      manifestSha256: "",
    };
    baseBundle.manifestSha256 = computeEvidenceManifestSha256(
      extractBundleManifest(baseBundle as never),
    );

    vi.mocked(authenticateRequest).mockResolvedValueOnce({ user: adminUser } as never);
    (gateways.evidence.getEvidenceBundleById as ReturnType<typeof vi.fn>).mockResolvedValue(
      baseBundle,
    );
    (gateways.evidence.getFraudReportById as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "rep-1",
      reporterUid: "uid-admin-1",
    });

    const req = makeJsonRequest(
      "http://localhost:3000/api/evidence/blacklist",
      "POST",
      {
        candidateUid: "uid-alice",
        evidenceBundleId: "bundle-1",
        reason: "Fake offer letter verified against ground truth",
      },
      "uid-admin-1",
    );
    const res = await handleCreateBlacklistDecision(req, { gateways, env: makeEnv() });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error.code).toBe("FORBIDDEN");
  });
});

describe("Invariant 8 — Appeal can only be submitted by the blacklisted candidate", () => {
  it("returns 403 when different candidate tries to submit appeal for another's blacklist", async () => {
    const { handleCreateAppeal } = await import("@/lib/evidence/service");
    const gateways = makeGateways();
    // bob tries to appeal alice's blacklist
    const bobUser = makeUser({ uid: "uid-bob", role: "CANDIDATE" });
    const alicesBlacklist = makeBlacklist({ candidateUid: "uid-alice" });
    vi.mocked(authenticateRequest).mockResolvedValueOnce({ user: bobUser } as never);
    (gateways.evidence.getBlacklistRecordById as ReturnType<typeof vi.fn>).mockResolvedValue(
      alicesBlacklist,
    );

    const req = makeJsonRequest(
      "http://localhost:3000/api/evidence/blacklist/bl-1/appeal",
      "POST",
      {
        blacklistRecordId: "bl-1",
        statement: "I did not submit any fraudulent offer letter.",
      },
      "uid-bob",
    );
    const res = await handleCreateAppeal(req, { gateways, env: makeEnv() });
    expect(res.status).toBe(403);
  });
});

describe("Invariant 9 — HR with no company membership cannot request consent", () => {
  it("returns 403 when HR user has no companyId", async () => {
    const { handleCreateConsentRequest } = await import("@/lib/consent/service");
    const gateways = makeGateways();
    // HR user with no companyId (membership revoked)
    const hrUser = makeUser({ uid: "uid-hr", role: "HR", companyId: null });
    vi.mocked(authenticateRequest).mockResolvedValueOnce({ user: hrUser } as never);

    const req = makeJsonRequest(
      "http://localhost:3000/api/consent",
      "POST",
      {
        offerId: "offer-1",
        candidateEmail: "alice@example.com",
        requestedFields: ["role"],
        purposeStatement: "Background check",
        expiresInDays: 7,
      },
      "uid-hr",
    );
    const res = await handleCreateConsentRequest(req, { gateways, env: makeEnv() });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error.code).toBe("FORBIDDEN");
  });
});

describe("Invariant 10 — Malformed JSON returns 400 without leaking stack traces", () => {
  it("returns VALIDATION_ERROR with no internal path leaks for malformed JSON in GT offer", async () => {
    const { handleRegisterCompanyGroundTruthOffer } = await import("@/lib/offers/service");
    const gateways = makeGateways();
    const adminUser = makeUser({ uid: "uid-admin", role: "COMPANY_ADMIN", companyId: "co-1" });
    const company = makeCompany({ id: "co-1", adminUid: "uid-admin" });
    vi.mocked(authenticateRequest).mockResolvedValueOnce({ user: adminUser } as never);
    (gateways.companies.getCompanyById as ReturnType<typeof vi.fn>).mockResolvedValue(company);

    const req = new Request("http://localhost:3000/api/offers/ground-truth", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        cookie: "session=tok-uid-admin",
      },
      body: "{ invalid json !!",
    });
    const res = await handleRegisterCompanyGroundTruthOffer(req, { gateways, env: makeEnv() });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
    const bodyStr = JSON.stringify(body);
    expect(bodyStr).not.toContain("at Object.");
    expect(bodyStr).not.toContain("node_modules");
    expect(bodyStr).not.toContain("stack");
  });
});

describe("Invariant 11 — Fraud report POST is rate limited", () => {
  it("enforceRateLimit is called for fraud-report endpoint", async () => {
    const { enforceRateLimit } = await import("@/lib/rate-limit");
    const { handleCreateFraudReport } = await import("@/lib/evidence/service");
    const gateways = makeGateways();
    const candUser = makeUser({ uid: "uid-alice", role: "CANDIDATE" });
    vi.mocked(authenticateRequest).mockResolvedValueOnce({ user: candUser } as never);

    const req = makeJsonRequest(
      "http://localhost:3000/api/evidence/fraud-reports",
      "POST",
      { offerId: "offer-1", description: "Suspicious" },
      "uid-alice",
    );
    await handleCreateFraudReport(req, { gateways, env: makeEnv() });
    expect(enforceRateLimit).toHaveBeenCalledWith(
      expect.any(Request),
      "fraud-report",
      expect.anything(),
    );
  });
});

describe("Invariant 12 — Consent request POST is rate limited", () => {
  it("enforceRateLimit is called for consent-request endpoint", async () => {
    const { enforceRateLimit } = await import("@/lib/rate-limit");
    const { handleCreateConsentRequest } = await import("@/lib/consent/service");
    const gateways = makeGateways();
    // Even if the request fails later, rate limit should be called
    const hrUser = makeUser({ uid: "uid-hr", role: "HR", companyId: null });
    vi.mocked(authenticateRequest).mockResolvedValueOnce({ user: hrUser } as never);

    const req = makeJsonRequest(
      "http://localhost:3000/api/consent",
      "POST",
      {
        offerId: "offer-1",
        candidateEmail: "alice@example.com",
        requestedFields: ["role"],
        purposeStatement: "Background check",
        expiresInDays: 7,
      },
      "uid-hr",
    );
    await handleCreateConsentRequest(req, { gateways, env: makeEnv() });
    expect(enforceRateLimit).toHaveBeenCalledWith(
      expect.any(Request),
      "consent-request",
      expect.anything(),
    );
  });
});

describe("Invariant 13 — Appeal POST is rate limited", () => {
  it("enforceRateLimit is called for appeal endpoint", async () => {
    const { enforceRateLimit } = await import("@/lib/rate-limit");
    const { handleCreateAppeal } = await import("@/lib/evidence/service");
    const gateways = makeGateways();
    const candUser = makeUser({ uid: "uid-alice", role: "CANDIDATE" });
    const alicesBlacklist = makeBlacklist({ candidateUid: "uid-alice" });
    vi.mocked(authenticateRequest).mockResolvedValueOnce({ user: candUser } as never);
    (gateways.evidence.getBlacklistRecordById as ReturnType<typeof vi.fn>).mockResolvedValue(
      alicesBlacklist,
    );
    // Appeal already exists — that's fine, we just need rate limit to fire first
    (gateways.evidence.getAppealById as ReturnType<typeof vi.fn>).mockResolvedValue(null);

    const req = makeJsonRequest(
      "http://localhost:3000/api/evidence/blacklist/bl-1/appeal",
      "POST",
      {
        blacklistRecordId: "bl-1",
        statement: "I did not do anything wrong",
        evidenceUrls: [],
      },
      "uid-alice",
    );
    await handleCreateAppeal(req, { gateways, env: makeEnv() });
    expect(enforceRateLimit).toHaveBeenCalledWith(expect.any(Request), "appeal", expect.anything());
  });
});

describe("Invariant 14 — CSP and security headers are configured", () => {
  it("next.config.ts contains Content-Security-Policy, X-Frame-Options, X-Content-Type-Options", async () => {
    const fs = await import("node:fs");
    const configContent = fs.readFileSync("next.config.ts", "utf-8");
    expect(configContent).toContain("Content-Security-Policy");
    expect(configContent).toContain("X-Frame-Options");
    expect(configContent).toContain("X-Content-Type-Options");
    expect(configContent).toContain("Referrer-Policy");
  });
});
