import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertCompanyMembership,
  assertResourceOwner,
  assertTrustedCompany,
  hasPermission,
} from "@/lib/auth/rbac";
import type { CompanyRecord } from "@/types/company";
import type { UserProfile } from "@/types/user";

const ROOT = path.resolve(import.meta.dirname, "../..");

function makeUser(overrides: Partial<UserProfile>): UserProfile {
  return {
    uid: "u-1",
    name: "Test User",
    email: "user@example.com",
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
    id: "co-1",
    name: "Acme Corp",
    officialWebsite: "https://acme.com",
    officialDomain: "acme.com",
    supportingDetails: "CIN 123456",
    registrationId: "CIN-123",
    applicantUid: "hr-1",
    applicantEmail: "hr@acme.com",
    domainVerificationToken: "offertrust-domain-verification=abc",
    domainVerified: true,
    domainVerifiedAt: "2026-01-01T00:00:00.000Z",
    status: "VERIFIED",
    reviewNotes: "Verified",
    reviewedByUid: "pa-1",
    reviewedAt: "2026-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("Firestore & Storage Security Rules Verification", () => {
  const firestoreRules = fs.readFileSync(path.join(ROOT, "firestore.rules"), "utf8");
  const storageRules = fs.readFileSync(path.join(ROOT, "storage.rules"), "utf8");

  it("enforces deny-by-default and never permits unrestricted client access", () => {
    expect(firestoreRules).toContain("rules_version = '2';");
    expect(firestoreRules).toContain("allow read, write: if false;");
    expect(firestoreRules).not.toMatch(/allow\s+(read|write)\s*:\s*if\s+true/);

    expect(storageRules).toContain("rules_version = '2';");
    expect(storageRules).toContain("allow read, write: if false;");
    expect(storageRules).not.toMatch(/allow\s+(read|write)\s*:\s*if\s+true/);
  });

  it("protects all privileged collections and blocks client-side role or verification mutations", () => {
    const requiredCollections = [
      "match /users/{uid}",
      "match /companies/{companyId}",
      "match /hrInvitations/{inviteId}",
      "match /offers/{offerId}",
      "match /companyOffers/{recordId}",
      "match /consentRequests/{requestId}",
      "match /fraudReports/{reportId}",
      "match /evidenceBundles/{bundleId}",
      "match /blacklistRecords/{recordId}",
      "match /blacklistAppeals/{appealId}",
      "match /auditLogs/{logId}",
      "match /consentAccessLogs/{logId}",
      "match /notifications/{notificationId}",
    ];
    for (const block of requiredCollections) {
      expect(firestoreRules).toContain(block);
    }

    // Users may update only name and updatedAt on their own document
    expect(firestoreRules).toContain("affectedKeys().hasOnly(['name', 'updatedAt'])");
    // Company isolation and verified company gate exist in rules
    expect(firestoreRules).toContain("actorProfile().companyId == companyId");
    expect(firestoreRules).toContain(".data.status == 'VERIFIED'");
    // Direct client reads on offers never expose offers to HR
    expect(firestoreRules).toContain("resource.data.ownerUid == request.auth.uid");
  });

  it("aligns server RBAC policy evaluation with Firestore security invariants", () => {
    const candidate = makeUser({ uid: "cand-1", role: "CANDIDATE" });
    const hrVerified = makeUser({
      uid: "hr-1",
      role: "HR",
      companyId: "co-1",
      membershipStatus: "ACTIVE",
    });
    const companyAdmin = makeUser({
      uid: "ca-1",
      role: "COMPANY_ADMIN",
      companyId: "co-1",
      membershipStatus: "ACTIVE",
    });
    const platformAdmin = makeUser({ uid: "pa-1", role: "PLATFORM_ADMIN" });

    expect(hasPermission(candidate, "HR_ACCESS_WORKSPACE")).toBe(false);
    expect(hasPermission(hrVerified, "COMPANY_INVITE_HR")).toBe(false);
    expect(hasPermission(companyAdmin, "COMPANY_REVIEW")).toBe(false);
    expect(hasPermission(platformAdmin, "COMPANY_REVIEW")).toBe(true);

    // Suspended or unverified accounts fail deny-by-default checks
    expect(
      hasPermission(makeUser({ role: "PLATFORM_ADMIN", status: "SUSPENDED" }), "COMPANY_REVIEW"),
    ).toBe(false);
    expect(
      hasPermission(makeUser({ role: "PLATFORM_ADMIN", emailVerified: false }), "COMPANY_REVIEW"),
    ).toBe(false);

    // Ownership & company isolation checks
    expect(() => assertResourceOwner(candidate, "cand-2")).toThrow();
    expect(() =>
      assertCompanyMembership(hrVerified, "co-2", makeCompany({ id: "co-2" })),
    ).toThrow();
    expect(() => assertTrustedCompany(makeCompany({ status: "SUSPENDED" }))).toThrow();
    expect(() => assertTrustedCompany(makeCompany({ status: "UNDER_REVIEW" }))).toThrow();
  });
});
