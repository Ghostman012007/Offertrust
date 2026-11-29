import { beforeEach, describe, expect, it } from "vitest";
import {
  handleAcceptInvite,
  handleAdminUpdateUserStatus,
  handleAnchorEligibilityCheck,
  handleApplyCompany,
  handleCreateHrInvite,
  handleGetHrWorkspace,
  handleGetUserById,
  handleListCompanies,
  handleListCompanyMembers,
  handleProvisionCompanyAdmin,
  handleReviewCompany,
  handleRevokeCompanyMember,
  handleVerifyCompanyDomain,
} from "@/lib/companies/service";
import type { UserProfile } from "@/types/user";
import {
  InMemoryDnsResolver,
  InMemoryServerGateways,
  TEST_SERVER_ENV,
} from "../helpers/fake-server-gateways";

function makeProfile(overrides: Partial<UserProfile>): UserProfile {
  return {
    uid: "user-1",
    name: "User One",
    email: "user1@acme.com",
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

describe("Phase 2 RBAC, Multi-Tenant Isolation & Company Verification", () => {
  let gateways: InMemoryServerGateways;
  let dns: InMemoryDnsResolver;

  let candASession: string;
  let candBSession: string;
  let unassignedHrSession: string;
  let adminCandidateSession: string;
  let platformAdminSession: string;

  beforeEach(() => {
    gateways = new InMemoryServerGateways();
    dns = new InMemoryDnsResolver();

    candASession = gateways.seedVerifiedUserWithSession(
      makeProfile({ uid: "cand-a", email: "canda@personal.org", role: "CANDIDATE" }),
    );
    candBSession = gateways.seedVerifiedUserWithSession(
      makeProfile({ uid: "cand-b", email: "candb@personal.org", role: "CANDIDATE" }),
    );
    unassignedHrSession = gateways.seedVerifiedUserWithSession(
      makeProfile({
        uid: "hr-applicant",
        email: "recruiter@acme.com",
        role: "HR",
        membershipStatus: "UNASSIGNED",
      }),
    );
    adminCandidateSession = gateways.seedVerifiedUserWithSession(
      makeProfile({
        uid: "ca-user",
        email: "admin@acme.com",
        role: "HR",
        membershipStatus: "UNASSIGNED",
      }),
    );
    platformAdminSession = gateways.seedVerifiedUserWithSession(
      makeProfile({
        uid: "platform-admin-1",
        email: "secops@offertrust.io",
        role: "PLATFORM_ADMIN",
        membershipStatus: "NONE",
      }),
    );
  });

  const deps = () => ({ gateways, dns, env: TEST_SERVER_ENV });

  const authedReq = (url: string, cookie: string, init: RequestInit = {}) =>
    new Request(url, {
      ...init,
      headers: {
        origin: "http://localhost:3000",
        cookie: `offertrust_session=${cookie}`,
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...init.headers,
      },
    });

  it("blocks Candidate from HR and Company routes and isolates Candidate ownership", async () => {
    const hrRes = await handleGetHrWorkspace(
      authedReq("http://localhost:3000/api/hr/workspace", candASession),
      deps(),
    );
    expect(hrRes.status).toBe(403);

    const applyRes = await handleApplyCompany(
      authedReq("http://localhost:3000/api/companies", candASession, {
        method: "POST",
        body: JSON.stringify({
          name: "Candidate Co",
          officialWebsite: "https://candco.com",
          officialDomain: "candco.com",
          registrationId: "REG-1",
          supportingDetails: "Candidate attempting HR flow",
        }),
      }),
      deps(),
    );
    expect(applyRes.status).toBe(403);

    // Candidate A cannot read Candidate B's profile
    const crossCandidate = await handleGetUserById(
      authedReq("http://localhost:3000/api/users/cand-b", candASession),
      "cand-b",
      deps(),
    );
    expect(crossCandidate.status).toBe(403);

    // Candidate B can read own profile
    const ownProfile = await handleGetUserById(
      authedReq("http://localhost:3000/api/users/cand-b", candBSession),
      "cand-b",
      deps(),
    );
    expect(ownProfile.status).toBe(200);
  });

  it("rejects free consumer email domains and enforces domain ownership != company authenticity", async () => {
    const freeEmailApply = await handleApplyCompany(
      authedReq("http://localhost:3000/api/companies", unassignedHrSession, {
        method: "POST",
        body: JSON.stringify({
          name: "Fake Gmail Org",
          officialWebsite: "https://gmail.com",
          officialDomain: "gmail.com",
          registrationId: "REG-99",
          supportingDetails: "Trying to register gmail as official domain",
        }),
      }),
      deps(),
    );
    expect(freeEmailApply.status).toBe(400);

    const validApply = await handleApplyCompany(
      authedReq("http://localhost:3000/api/companies", unassignedHrSession, {
        method: "POST",
        body: JSON.stringify({
          name: "Acme Robotics Inc",
          officialWebsite: "https://acme.com",
          officialDomain: "acme.com",
          registrationId: "CIN-ACME-2026",
          supportingDetails: "Incorporated entity CIN-ACME-2026 verified via registry.",
        }),
      }),
      deps(),
    );
    expect(validApply.status).toBe(201);
    const { company } = (await validApply.json()) as {
      company: { id: string; status: string; domainVerificationToken: string };
    };
    expect(company.status).toBe("PENDING");

    // Cannot approve VERIFIED before domain ownership is verified
    const prematureVerify = await handleReviewCompany(
      authedReq(
        `http://localhost:3000/api/admin/companies/${company.id}/review`,
        platformAdminSession,
        {
          method: "POST",
          body: JSON.stringify({ decision: "VERIFIED", reviewNotes: "Skipping DNS" }),
        },
      ),
      company.id,
      deps(),
    );
    expect(prematureVerify.status).toBe(400);

    // DNS TXT check passes -> moves only to UNDER_REVIEW, NOT VERIFIED!
    dns.setTxtRecords("acme.com", [company.domainVerificationToken]);
    const domainRes = await handleVerifyCompanyDomain(
      authedReq(
        `http://localhost:3000/api/companies/${company.id}/verify-domain`,
        unassignedHrSession,
        { method: "POST" },
      ),
      company.id,
      deps(),
    );
    expect(domainRes.status).toBe(200);
    const { company: afterDomain } = (await domainRes.json()) as {
      company: { status: string; domainVerified: boolean };
    };
    expect(afterDomain.domainVerified).toBe(true);
    expect(afterDomain.status).toBe("UNDER_REVIEW");

    // Unverified company (UNDER_REVIEW) cannot anchor trusted offers
    // Even if someone inspects eligibility, it is blocked
    const tempAdminCookie = gateways.seedVerifiedUserWithSession(
      makeProfile({
        uid: "temp-ca",
        email: "tempca@acme.com",
        role: "COMPANY_ADMIN",
        companyId: company.id,
        membershipStatus: "ACTIVE",
      }),
    );
    const unverifiedAnchor = await handleAnchorEligibilityCheck(
      authedReq(
        `http://localhost:3000/api/companies/${company.id}/anchor-eligibility`,
        tempAdminCookie,
      ),
      company.id,
      deps(),
    );
    expect(unverifiedAnchor.status).toBe(403);
  });

  it("enforces full Company Verification -> Admin Provisioning -> HR Invite -> Revocation -> Suspension", async () => {
    // 1. Apply + verify DNS
    const applyRes = await handleApplyCompany(
      authedReq("http://localhost:3000/api/companies", unassignedHrSession, {
        method: "POST",
        body: JSON.stringify({
          name: "Acme Robotics Inc",
          officialWebsite: "https://acme.com",
          officialDomain: "acme.com",
          registrationId: "CIN-ACME-2026",
          supportingDetails: "Incorporated entity CIN-ACME-2026 verified via corporate registry.",
        }),
      }),
      deps(),
    );
    const { company } = (await applyRes.json()) as {
      company: { id: string; domainVerificationToken: string };
    };
    dns.setTxtRecords("acme.com", [company.domainVerificationToken]);
    await handleVerifyCompanyDomain(
      authedReq(
        `http://localhost:3000/api/companies/${company.id}/verify-domain`,
        unassignedHrSession,
        { method: "POST" },
      ),
      company.id,
      deps(),
    );

    // 2. Non-Platform Admin cannot review company
    const hrReviewAttempt = await handleReviewCompany(
      authedReq(
        `http://localhost:3000/api/admin/companies/${company.id}/review`,
        unassignedHrSession,
        {
          method: "POST",
          body: JSON.stringify({ decision: "VERIFIED", reviewNotes: "Self approving" }),
        },
      ),
      company.id,
      deps(),
    );
    expect(hrReviewAttempt.status).toBe(403);

    // 3. Platform Admin approves company -> VERIFIED
    const approveRes = await handleReviewCompany(
      authedReq(
        `http://localhost:3000/api/admin/companies/${company.id}/review`,
        platformAdminSession,
        {
          method: "POST",
          body: JSON.stringify({ decision: "VERIFIED", reviewNotes: "Registry confirmed." }),
        },
      ),
      company.id,
      deps(),
    );
    expect(approveRes.status).toBe(200);

    // 4. Platform Admin provisions Company Admin via invite token
    const provRes = await handleProvisionCompanyAdmin(
      authedReq(
        `http://localhost:3000/api/admin/companies/${company.id}/admins`,
        platformAdminSession,
        {
          method: "POST",
          body: JSON.stringify({ email: "admin@acme.com", mode: "INVITE" }),
        },
      ),
      company.id,
      deps(),
    );
    expect(provRes.status).toBe(201);
    const { inviteToken: adminToken } = (await provRes.json()) as { inviteToken: string };

    // Wrong-email user cannot steal the Company Admin invite token
    const stolenInviteRes = await handleAcceptInvite(
      authedReq("http://localhost:3000/api/invites/accept", unassignedHrSession, {
        method: "POST",
        body: JSON.stringify({ token: adminToken }),
      }),
      deps(),
    );
    expect(stolenInviteRes.status).toBe(403);

    // Intended admin accepts invite -> promoted to COMPANY_ADMIN for acme
    const acceptAdminRes = await handleAcceptInvite(
      authedReq("http://localhost:3000/api/invites/accept", adminCandidateSession, {
        method: "POST",
        body: JSON.stringify({ token: adminToken }),
      }),
      deps(),
    );
    expect(acceptAdminRes.status).toBe(200);

    // Company Admin CANNOT access Platform Admin endpoints
    const caPlatformAttempt = await handleAdminUpdateUserStatus(
      authedReq("http://localhost:3000/api/admin/users/cand-a/status", adminCandidateSession, {
        method: "POST",
        body: JSON.stringify({ status: "SUSPENDED", reason: "Unauthorized attempt" }),
      }),
      "cand-a",
      deps(),
    );
    expect(caPlatformAttempt.status).toBe(403);

    // Company Admin CAN anchor offers for VERIFIED company
    const anchorOk = await handleAnchorEligibilityCheck(
      authedReq(
        `http://localhost:3000/api/companies/${company.id}/anchor-eligibility`,
        adminCandidateSession,
      ),
      company.id,
      deps(),
    );
    expect(anchorOk.status).toBe(200);

    // 5. Company Admin invites HR (`recruiter@acme.com`)
    const hrInviteRes = await handleCreateHrInvite(
      authedReq(
        `http://localhost:3000/api/companies/${company.id}/invites`,
        adminCandidateSession,
        {
          method: "POST",
          body: JSON.stringify({ email: "recruiter@acme.com" }),
        },
      ),
      company.id,
      deps(),
    );
    expect(hrInviteRes.status).toBe(201);
    const { inviteToken: hrToken } = (await hrInviteRes.json()) as { inviteToken: string };

    // Candidate cannot accept HR invite (denied by RBAC)
    const candInviteAttempt = await handleAcceptInvite(
      authedReq("http://localhost:3000/api/invites/accept", candASession, {
        method: "POST",
        body: JSON.stringify({ token: hrToken }),
      }),
      deps(),
    );
    expect(candInviteAttempt.status).toBe(403);

    // HR accepts invite -> gains verified company workspace access
    const hrAcceptRes = await handleAcceptInvite(
      authedReq("http://localhost:3000/api/invites/accept", unassignedHrSession, {
        method: "POST",
        body: JSON.stringify({ token: hrToken }),
      }),
      deps(),
    );
    expect(hrAcceptRes.status).toBe(200);

    const hrWorkspaceOk = await handleGetHrWorkspace(
      authedReq("http://localhost:3000/api/hr/workspace", unassignedHrSession),
      deps(),
    );
    expect(hrWorkspaceOk.status).toBe(200);

    // HR CANNOT access Company Admin invite endpoint
    const hrInviteAttempt = await handleCreateHrInvite(
      authedReq(`http://localhost:3000/api/companies/${company.id}/invites`, unassignedHrSession, {
        method: "POST",
        body: JSON.stringify({ email: "other@acme.com" }),
      }),
      company.id,
      deps(),
    );
    expect(hrInviteAttempt.status).toBe(403);

    // HR CANNOT access another company's records
    const otherCompanyCookie = gateways.seedVerifiedUserWithSession(
      makeProfile({
        uid: "hr-other-co",
        email: "hr@beta.com",
        role: "HR",
        companyId: "co_beta_999",
        membershipStatus: "ACTIVE",
      }),
    );
    const crossCompanyMembers = await handleListCompanyMembers(
      authedReq(`http://localhost:3000/api/companies/${company.id}/members`, otherCompanyCookie),
      company.id,
      deps(),
    );
    expect(crossCompanyMembers.status).toBe(403);

    const otherListRes = await handleListCompanies(
      authedReq("http://localhost:3000/api/companies", otherCompanyCookie),
      deps(),
    );
    expect(((await otherListRes.json()) as { companies: unknown[] }).companies).toEqual([]);

    // 6. Company Admin revokes HR membership -> HR immediately loses access (tokens revoked + membership REVOKED)
    const revokeRes = await handleRevokeCompanyMember(
      authedReq(
        `http://localhost:3000/api/companies/${company.id}/members/hr-applicant`,
        adminCandidateSession,
        { method: "DELETE" },
      ),
      company.id,
      "hr-applicant",
      deps(),
    );
    expect(revokeRes.status).toBe(200);
    expect(gateways.auditEvents.some((e) => e.action === "HR_MEMBERSHIP_REVOKED")).toBe(true);

    // Clear mock revocation set to also verify even with fresh cookie/token, membership check denies removed HR
    gateways.revokedUids.delete("hr-applicant");
    const removedHrWorkspace = await handleGetHrWorkspace(
      authedReq("http://localhost:3000/api/hr/workspace", unassignedHrSession),
      deps(),
    );
    expect(removedHrWorkspace.status).toBe(403);

    // 7. Suspending the company immediately strips Company Admin's trusted-participating access
    const suspendRes = await handleReviewCompany(
      authedReq(
        `http://localhost:3000/api/admin/companies/${company.id}/review`,
        platformAdminSession,
        {
          method: "POST",
          body: JSON.stringify({ decision: "SUSPENDED", reviewNotes: "Compliance hold." }),
        },
      ),
      company.id,
      deps(),
    );
    expect(suspendRes.status).toBe(200);

    gateways.revokedUids.delete("ca-user");
    const suspendedAnchor = await handleAnchorEligibilityCheck(
      authedReq(
        `http://localhost:3000/api/companies/${company.id}/anchor-eligibility`,
        adminCandidateSession,
      ),
      company.id,
      deps(),
    );
    expect(suspendedAnchor.status).toBe(403);

    const suspendedWorkspace = await handleGetHrWorkspace(
      authedReq("http://localhost:3000/api/hr/workspace", adminCandidateSession),
      deps(),
    );
    expect(suspendedWorkspace.status).toBe(403);
  });
});
