import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { ExtractedOfferData } from "@/types/offer";
import {
  InMemoryDnsResolver,
  InMemoryServerGateways,
  TEST_SERVER_ENV,
} from "../helpers/fake-server-gateways";

const state: {
  gateways: InMemoryServerGateways;
  dns: InMemoryDnsResolver;
  nextGeminiOutput: ExtractedOfferData;
} = {
  gateways: new InMemoryServerGateways(),
  dns: new InMemoryDnsResolver(),
  nextGeminiOutput: {
    candidateName: "Alice Candidate",
    candidateEmail: "alice@example.com",
    companyName: "Apex Systems",
    roleTitle: "Senior Software Engineer",
    offerId: "APEX-2026-01",
    currency: "INR",
    paymentPeriod: "ANNUAL",
    baseSalary: 1_500_000,
    hra: 250_000,
    allowances: 150_000,
    employerPf: 100_000,
    variableCompensation: 500_000,
    equityAnnualized: 0,
    equityTotalGrant: null,
    equityVestingYears: null,
    statedTotalCtc: 2_500_000,
    totalCtcInWords: "Twenty Five Lakhs Only",
    statedFixedCtc: 2_000_000,
  },
};

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    getServerEnv: () => TEST_SERVER_ENV,
  };
});

vi.mock("@/lib/adapters/firebase-admin", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/adapters/firebase-admin")>();
  return {
    ...actual,
    createFirebaseServerGateways: () => state.gateways,
  };
});

vi.mock("@/lib/adapters/dns", () => ({
  createNodeDnsResolver: () => state.dns,
}));

vi.mock("@/lib/adapters/gemini", () => ({
  createRealGeminiGateway: () => ({
    extractOfferFields: async () => state.nextGeminiOutput,
  }),
}));

vi.mock("@/lib/adapters/vision-ocr", () => ({
  createCloudVisionOcrGateway: () => ({
    extractTextFromPdf: async () => ({
      text: "Fallback OCR text",
      pagesProcessed: 1,
    }),
  }),
}));

import { GET as healthGet } from "@/app/api/health/route";
import { POST as registerPost } from "@/app/api/auth/register/route";
import { POST as sessionPost } from "@/app/api/auth/session/route";
import { GET as meGet, PATCH as mePatch } from "@/app/api/auth/me/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { GET as userByIdGet } from "@/app/api/users/[uid]/route";
import { GET as companiesGet, POST as companiesPost } from "@/app/api/companies/route";
import { POST as verifyDomainPost } from "@/app/api/companies/[id]/verify-domain/route";
import { POST as reviewCompanyPost } from "@/app/api/admin/companies/[id]/review/route";
import { POST as provisionAdminPost } from "@/app/api/admin/companies/[id]/admins/route";
import { GET as invitesGet, POST as invitesPost } from "@/app/api/companies/[id]/invites/route";
import { POST as acceptInvitePost } from "@/app/api/invites/accept/route";
import { GET as membersGet } from "@/app/api/companies/[id]/members/route";
import { DELETE as memberDelete } from "@/app/api/companies/[id]/members/[uid]/route";
import { GET as anchorEligibilityGet } from "@/app/api/companies/[id]/anchor-eligibility/route";
import { GET as hrWorkspaceGet } from "@/app/api/hr/workspace/route";
import { GET as companyOffersGet, POST as companyOffersPost } from "@/app/api/company-offers/route";
import { GET as offersGet, POST as offersPost } from "@/app/api/offers/route";
import { GET as offerByIdGet } from "@/app/api/offers/[id]/route";
import { GET as offerDownloadGet } from "@/app/api/offers/[id]/download/route";
import {
  GET as consentRequestsGet,
  POST as consentRequestsPost,
} from "@/app/api/consent/requests/route";
import { POST as consentRespondPost } from "@/app/api/consent/requests/[id]/respond/route";
import { GET as hrConsentedOfferGet } from "@/app/api/hr/offers/[offerId]/consented/route";
import { POST as consentRevokePost } from "@/app/api/consent/requests/[id]/revoke/route";
import { GET as consentAuditGet } from "@/app/api/consent/access-history/route";
import { GET as fraudReportsGet, POST as fraudReportsPost } from "@/app/api/fraud-reports/route";
import { GET as bundlesGet, POST as bundlesPost } from "@/app/api/evidence-bundles/route";
import { POST as lockBundlePost } from "@/app/api/evidence-bundles/[id]/lock/route";
import { GET as blacklistGet, POST as blacklistPost } from "@/app/api/blacklist/route";
import { GET as notificationsGet } from "@/app/api/notifications/route";
import { GET as appealsGet, POST as appealsPost } from "@/app/api/appeals/route";
import { POST as resolveAppealPost } from "@/app/api/appeals/[id]/resolve/route";
import { GET as adminUsersGet } from "@/app/api/admin/users/route";
import { POST as adminUserStatusPost } from "@/app/api/admin/users/[uid]/status/route";

async function buildSamplePdf(lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("Official Offer Letter");
  doc.setProducer("Workday PDF Generator");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  lines.forEach((line, idx) => {
    page.drawText(line, {
      x: 48,
      y: 740 - idx * 24,
      size: 12,
      font,
      color: rgb(0.1, 0.1, 0.1),
    });
  });
  return doc.save();
}

function extractSessionCookie(res: Response): string {
  const rawCookie = res.headers.get("set-cookie") ?? "";
  const match = /offertrust_session=([^;]+)/.exec(rawCookie);
  if (!match?.[1]) {
    throw new Error("Expected offertrust_session Set-Cookie header.");
  }
  return decodeURIComponent(match[1]);
}

function jsonReq(url: string, cookie: string | null, method = "GET", body?: unknown): Request {
  const headers: Record<string, string> = { origin: "http://localhost:3000" };
  if (cookie) {
    headers.cookie = `offertrust_session=${encodeURIComponent(cookie)}`;
  }
  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }
  return new Request(url, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("Phase 6 End-to-End Platform Journey Across All Next.js API Routes", () => {
  beforeEach(() => {
    state.gateways = new InMemoryServerGateways();
    state.dns = new InMemoryDnsResolver();
  });

  it("executes complete Phases 1–5 E2E flow via live API route handlers without external cloud secrets", async () => {
    // 0. Health check
    const healthRes = await healthGet();
    expect(healthRes.status).toBe(200);

    // 1. Seed Platform Admins + register Candidate, HR Applicant, Company Admin Candidate
    const pa1Cookie = state.gateways.seedVerifiedUserWithSession({
      uid: "pa-1",
      name: "Platform Admin 1",
      email: "pa1@offertrust.io",
      status: "ACTIVE",
      emailVerified: true,
      role: "PLATFORM_ADMIN",
      companyId: null,
      membershipStatus: "NONE",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const pa2Cookie = state.gateways.seedVerifiedUserWithSession({
      uid: "pa-2",
      name: "Platform Admin 2",
      email: "pa2@offertrust.io",
      status: "ACTIVE",
      emailVerified: true,
      role: "PLATFORM_ADMIN",
      companyId: null,
      membershipStatus: "NONE",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    const registerVerifiedUser = async (
      uid: string,
      email: string,
      name: string,
      role: "CANDIDATE" | "HR",
    ): Promise<string> => {
      state.gateways.seedAuthUser({ uid, email, emailVerified: true, disabled: false });
      const mockIdToken = `mock-firebase-id-token-${uid}-123456`;
      state.gateways.issueMockIdToken(mockIdToken, { uid, email, emailVerified: true });

      const regRes = await registerPost(
        new Request("http://localhost:3000/api/auth/register", {
          method: "POST",
          headers: {
            origin: "http://localhost:3000",
            authorization: `Bearer ${mockIdToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ name, role }),
        }),
      );
      expect(regRes.status).toBe(201);

      const sessRes = await sessionPost(
        new Request("http://localhost:3000/api/auth/session", {
          method: "POST",
          headers: {
            origin: "http://localhost:3000",
            "content-type": "application/json",
          },
          body: JSON.stringify({ idToken: mockIdToken }),
        }),
      );
      expect(sessRes.status).toBe(200);
      return extractSessionCookie(sessRes);
    };

    const candCookie = await registerVerifiedUser(
      "cand-e2e",
      "alice@example.com",
      "Alice Candidate",
      "CANDIDATE",
    );
    const hrCookie = await registerVerifiedUser("hr-e2e", "hr@apex.io", "Hannah Recruiter", "HR");
    const adminApplicantCookie = await registerVerifiedUser(
      "ca-e2e",
      "admin@apex.io",
      "Carl Admin",
      "HR",
    );

    // Me & profile update + /api/users/[uid]
    const patchMe = await mePatch(
      jsonReq("http://localhost:3000/api/auth/me", candCookie, "PATCH", {
        name: "Alice Verified",
      }),
    );
    expect(patchMe.status).toBe(200);
    const meRes = await meGet(jsonReq("http://localhost:3000/api/auth/me", candCookie));
    expect(((await meRes.json()) as { user: { name: string } }).user.name).toBe("Alice Verified");
    const ownUserRes = await userByIdGet(
      jsonReq("http://localhost:3000/api/users/cand-e2e", candCookie),
      { params: Promise.resolve({ uid: "cand-e2e" }) },
    );
    expect(ownUserRes.status).toBe(200);

    // 2. Company Verification + DNS + Admin Provisioning + HR Invite
    const coApplyRes = await companiesPost(
      jsonReq("http://localhost:3000/api/companies", hrCookie, "POST", {
        name: "Apex Systems",
        officialWebsite: "https://apex.io",
        officialDomain: "apex.io",
        registrationId: "CIN-APEX-2026",
        supportingDetails: "Apex Systems Incorporated active corporate registry record.",
      }),
    );
    expect(coApplyRes.status).toBe(201);
    const { company } = (await coApplyRes.json()) as {
      company: { id: string; domainVerificationToken: string };
    };

    const listCoRes = await companiesGet(jsonReq("http://localhost:3000/api/companies", hrCookie));
    expect(listCoRes.status).toBe(200);

    state.dns.setTxtRecords("apex.io", [company.domainVerificationToken]);
    const dnsRes = await verifyDomainPost(
      jsonReq(`http://localhost:3000/api/companies/${company.id}/verify-domain`, hrCookie, "POST"),
      { params: Promise.resolve({ id: company.id }) },
    );
    expect(dnsRes.status).toBe(200);

    const reviewRes = await reviewCompanyPost(
      jsonReq(`http://localhost:3000/api/admin/companies/${company.id}/review`, pa1Cookie, "POST", {
        decision: "VERIFIED",
        reviewNotes: "Verified corporate entity.",
      }),
      { params: Promise.resolve({ id: company.id }) },
    );
    expect(reviewRes.status).toBe(200);

    const provRes = await provisionAdminPost(
      jsonReq(`http://localhost:3000/api/admin/companies/${company.id}/admins`, pa1Cookie, "POST", {
        email: "admin@apex.io",
        mode: "INVITE",
      }),
      { params: Promise.resolve({ id: company.id }) },
    );
    expect(provRes.status).toBe(201);
    const { inviteToken: adminToken } = (await provRes.json()) as { inviteToken: string };

    const acceptAdmin = await acceptInvitePost(
      jsonReq("http://localhost:3000/api/invites/accept", adminApplicantCookie, "POST", {
        token: adminToken,
      }),
    );
    expect(acceptAdmin.status).toBe(200);

    const hrInviteRes = await invitesPost(
      jsonReq(
        `http://localhost:3000/api/companies/${company.id}/invites`,
        adminApplicantCookie,
        "POST",
        { email: "hr@apex.io" },
      ),
      { params: Promise.resolve({ id: company.id }) },
    );
    expect(hrInviteRes.status).toBe(201);
    const { inviteToken: hrToken } = (await hrInviteRes.json()) as { inviteToken: string };

    const listInvites = await invitesGet(
      jsonReq(`http://localhost:3000/api/companies/${company.id}/invites`, adminApplicantCookie),
      { params: Promise.resolve({ id: company.id }) },
    );
    expect(listInvites.status).toBe(200);

    const hrAcceptRes = await acceptInvitePost(
      jsonReq("http://localhost:3000/api/invites/accept", hrCookie, "POST", { token: hrToken }),
    );
    expect(hrAcceptRes.status).toBe(200);

    const membersRes = await membersGet(
      jsonReq(`http://localhost:3000/api/companies/${company.id}/members`, adminApplicantCookie),
      { params: Promise.resolve({ id: company.id }) },
    );
    expect(membersRes.status).toBe(200);

    const anchorElig = await anchorEligibilityGet(
      jsonReq(
        `http://localhost:3000/api/companies/${company.id}/anchor-eligibility`,
        adminApplicantCookie,
      ),
      { params: Promise.resolve({ id: company.id }) },
    );
    expect(anchorElig.status).toBe(200);

    const hrWs = await hrWorkspaceGet(jsonReq("http://localhost:3000/api/hr/workspace", hrCookie));
    expect(hrWs.status).toBe(200);

    // Register company ground-truth offer (2.0M Total CTC)
    const gtCreate = await companyOffersPost(
      jsonReq("http://localhost:3000/api/company-offers", adminApplicantCookie, "POST", {
        offerCode: "APEX-2026-01",
        candidateEmail: "alice@example.com",
        candidateName: "Alice Verified",
        roleTitle: "Senior Software Engineer",
        currency: "INR",
        paymentPeriod: "ANNUAL",
        baseSalary: 1_500_000,
        fixedCtc: 1_750_000,
        variableCtc: 250_000,
        equityAnnualized: 0,
        totalCtc: 2_000_000,
        issuedAt: "2026-01-15",
      }),
    );
    expect(gtCreate.status).toBe(201);
    const gtListForbiddenForHr = await companyOffersGet(
      jsonReq("http://localhost:3000/api/company-offers", hrCookie),
    );
    expect(gtListForbiddenForHr.status).toBe(403);
    const gtList = await companyOffersGet(
      jsonReq("http://localhost:3000/api/company-offers", adminApplicantCookie),
    );
    expect(gtList.status).toBe(200);

    // 3. Candidate uploads manipulated PDF (claims 2.5M vs ground-truth 2.0M)
    const tamperedPdfBytes = await buildSamplePdf([
      "Apex Systems Official Offer Letter",
      "Offer ID: APEX-2026-01",
      "Candidate: Alice Verified (alice@example.com)",
      "Total CTC: INR 2500000",
    ]);
    const offerFd = new FormData();
    offerFd.append(
      "file",
      new File([Buffer.from(tamperedPdfBytes)], "apex-offer.pdf", { type: "application/pdf" }),
    );
    const uploadRes = await offersPost(
      new Request("http://localhost:3000/api/offers", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          cookie: `offertrust_session=${encodeURIComponent(candCookie)}`,
        },
        body: offerFd,
      }),
    );
    expect(uploadRes.status).toBe(201);
    const { offer } = (await uploadRes.json()) as { offer: { id: string; verdict: string } };
    expect(offer.verdict).toBe("MISMATCH");

    expect((await offersGet(jsonReq("http://localhost:3000/api/offers", candCookie))).status).toBe(
      200,
    );
    expect(
      (
        await offerByIdGet(jsonReq(`http://localhost:3000/api/offers/${offer.id}`, candCookie), {
          params: Promise.resolve({ id: offer.id }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await offerDownloadGet(
          jsonReq(`http://localhost:3000/api/offers/${offer.id}/download`, candCookie),
          { params: Promise.resolve({ id: offer.id }) },
        )
      ).status,
    ).toBe(200);

    // 4. Selective Consent + Fail-Closed Audit + Revocation
    const reqConsentRes = await consentRequestsPost(
      jsonReq("http://localhost:3000/api/consent/requests", hrCookie, "POST", {
        candidateEmail: "alice@example.com",
        offerId: offer.id,
        purpose: "Final employment background verification",
        requestedFields: ["authenticityStatus", "verifiedCtc", "role"],
        expiresInHours: 48,
      }),
    );
    expect(reqConsentRes.status).toBe(201);
    const { consentRequest } = (await reqConsentRes.json()) as { consentRequest: { id: string } };

    expect(
      (await consentRequestsGet(jsonReq("http://localhost:3000/api/consent/requests", candCookie)))
        .status,
    ).toBe(200);

    const approveConsent = await consentRespondPost(
      jsonReq(
        `http://localhost:3000/api/consent/requests/${consentRequest.id}/respond`,
        candCookie,
        "POST",
        { decision: "APPROVE_SELECTED", approvedFields: ["authenticityStatus", "role"] },
      ),
      { params: Promise.resolve({ id: consentRequest.id }) },
    );
    expect(approveConsent.status).toBe(200);

    const hrViewOk = await hrConsentedOfferGet(
      jsonReq(
        `http://localhost:3000/api/hr/offers/${offer.id}/consented?requestId=${consentRequest.id}`,
        hrCookie,
      ),
      { params: Promise.resolve({ offerId: offer.id }) },
    );
    expect(hrViewOk.status).toBe(200);

    const revokeRes = await consentRevokePost(
      jsonReq(
        `http://localhost:3000/api/consent/requests/${consentRequest.id}/revoke`,
        candCookie,
        "POST",
        { reason: "Completed review" },
      ),
      { params: Promise.resolve({ id: consentRequest.id }) },
    );
    expect(revokeRes.status).toBe(200);

    const hrViewRevoked = await hrConsentedOfferGet(
      jsonReq(
        `http://localhost:3000/api/hr/offers/${offer.id}/consented?requestId=${consentRequest.id}`,
        hrCookie,
      ),
      { params: Promise.resolve({ offerId: offer.id }) },
    );
    expect(hrViewRevoked.status).toBe(403);

    const auditHistoryRes = await consentAuditGet(
      jsonReq("http://localhost:3000/api/consent/access-history", candCookie),
    );
    expect(auditHistoryRes.status).toBe(200);

    // 5. Fraud Report + Evidence Bundle + Lock + Blacklist + Notification + Appeal Resolution
    const frPostRes = await fraudReportsPost(
      jsonReq("http://localhost:3000/api/fraud-reports", hrCookie, "POST", {
        reportType: "ALTERED_COMPENSATION",
        offerId: offer.id,
        subjectCandidateEmail: "alice@example.com",
        description: "Submitted PDF shows 2.5M INR vs issued ground truth 2.0M INR.",
        attestation: {
          attestationType: "ALTERED_COMPENSATION",
          expectedOfferCode: "APEX-2026-01",
          expectedTotalCtc: 2_000_000,
          notes: "HR ledger verified 2.0M INR total CTC.",
        },
      }),
    );
    expect(frPostRes.status).toBe(201);
    const { fraudReport } = (await frPostRes.json()) as { fraudReport: { id: string } };
    expect(
      (await fraudReportsGet(jsonReq("http://localhost:3000/api/fraud-reports", pa1Cookie))).status,
    ).toBe(200);

    const ebPostRes = await bundlesPost(
      jsonReq("http://localhost:3000/api/evidence-bundles", pa1Cookie, "POST", {
        reportId: fraudReport.id,
      }),
    );
    expect(ebPostRes.status).toBe(201);
    const { evidenceBundle } = (await ebPostRes.json()) as {
      evidenceBundle: { bundleId: string };
    };
    expect(
      (await bundlesGet(jsonReq("http://localhost:3000/api/evidence-bundles", pa1Cookie))).status,
    ).toBe(200);

    const lockRes = await lockBundlePost(
      jsonReq(
        `http://localhost:3000/api/evidence-bundles/${evidenceBundle.bundleId}/lock`,
        pa1Cookie,
        "POST",
      ),
      { params: Promise.resolve({ id: evidenceBundle.bundleId }) },
    );
    expect(lockRes.status).toBe(200);

    const blPostRes = await blacklistPost(
      jsonReq("http://localhost:3000/api/blacklist", pa2Cookie, "POST", {
        candidateUid: "cand-e2e",
        evidenceBundleId: evidenceBundle.bundleId,
        reason: "Verified ground-truth compensation alteration confirmed in locked bundle.",
      }),
    );
    expect(blPostRes.status).toBe(201);
    const { blacklistRecord } = (await blPostRes.json()) as { blacklistRecord: { id: string } };
    expect(
      (await blacklistGet(jsonReq("http://localhost:3000/api/blacklist", candCookie))).status,
    ).toBe(200);
    expect(
      (await notificationsGet(jsonReq("http://localhost:3000/api/notifications", candCookie)))
        .status,
    ).toBe(200);

    const appealPostRes = await appealsPost(
      jsonReq("http://localhost:3000/api/appeals", candCookie, "POST", {
        blacklistRecordId: blacklistRecord.id,
        statement: "Addendum revision increased base package; please inspect supplemental offer.",
      }),
    );
    expect(appealPostRes.status).toBe(201);
    const { appeal } = (await appealPostRes.json()) as { appeal: { id: string } };
    expect(
      (await appealsGet(jsonReq("http://localhost:3000/api/appeals", candCookie))).status,
    ).toBe(200);

    const resolveRes = await resolveAppealPost(
      jsonReq(`http://localhost:3000/api/appeals/${appeal.id}/resolve`, pa1Cookie, "POST", {
        decision: "OVERTURNED",
        resolutionReason: "Verified HR addendum confirmed updated package.",
      }),
      { params: Promise.resolve({ id: appeal.id }) },
    );
    expect(resolveRes.status).toBe(200);

    // 6. Governance cleanup: revoke HR access, list users, suspend & logout
    const revokeMember = await memberDelete(
      jsonReq(
        `http://localhost:3000/api/companies/${company.id}/members/hr-e2e`,
        adminApplicantCookie,
        "DELETE",
      ),
      { params: Promise.resolve({ id: company.id, uid: "hr-e2e" }) },
    );
    expect(revokeMember.status).toBe(200);

    expect(
      (await adminUsersGet(jsonReq("http://localhost:3000/api/admin/users", pa1Cookie))).status,
    ).toBe(200);
    const suspendRes = await adminUserStatusPost(
      jsonReq("http://localhost:3000/api/admin/users/hr-e2e/status", pa1Cookie, "POST", {
        status: "SUSPENDED",
        reason: "E2E offboarding test",
      }),
      { params: Promise.resolve({ uid: "hr-e2e" }) },
    );
    expect(suspendRes.status).toBe(200);

    const logoutRes = await logoutPost(
      jsonReq("http://localhost:3000/api/auth/logout", candCookie, "POST"),
    );
    expect(logoutRes.status).toBe(200);
  });
});
