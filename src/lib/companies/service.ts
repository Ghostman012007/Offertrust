import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createNodeDnsResolver, type DnsResolverGateway } from "@/lib/adapters/dns";
import { createFirebaseServerGateways, type ServerGateways } from "@/lib/adapters/firebase-admin";
import { assertTrustedOrigin } from "@/lib/auth/csrf";
import {
  assertCompanyMembership,
  assertResourceOwner,
  assertTrustedCompany,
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
import {
  acceptInviteSchema,
  companyApplicationSchema,
  companyReviewSchema,
  createInviteSchema,
  provisionAdminSchema,
  userStatusUpdateSchema,
  type CompanyRecord,
  type CompanyStatus,
  type HrInvitationRecord,
} from "@/types/company";
import type { UserProfile } from "@/types/user";

export interface CompanyServiceDeps {
  gateways?: ServerGateways;
  dns?: DnsResolverGateway;
  env?: Pick<
    ServerEnv,
    "AUTH_SESSION_COOKIE_NAME" | "AUTH_SESSION_MAX_AGE_SECONDS" | "ALLOWED_ORIGINS" | "NODE_ENV"
  >;
}

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function hashInviteToken(rawToken: string): string {
  return createHash("sha256").update(rawToken.trim()).digest("hex");
}

function emailMatchesCorporateDomain(email: string, officialDomain: string): boolean {
  const domainPart = email.trim().toLowerCase().split("@")[1];
  if (!domainPart) {
    return false;
  }
  const norm = officialDomain.trim().toLowerCase();
  return domainPart === norm || domainPart.endsWith(`.${norm}`);
}

function sanitizeInvite(invite: HrInvitationRecord): Omit<HrInvitationRecord, "tokenHash"> {
  const { tokenHash: _hidden, ...rest } = invite;
  return rest;
}

async function parseJsonBody(request: Request): Promise<unknown> {
  return request.json();
}

export async function handleListCompanies(
  request: Request,
  deps: CompanyServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );

    requireRole(user, ["HR", "COMPANY_ADMIN", "PLATFORM_ADMIN"]);

    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status") as CompanyStatus | null;

    if (user.role === "PLATFORM_ADMIN") {
      const companies = await gateways.companies.listCompanies(statusParam ?? undefined);
      return NextResponse.json({ companies }, { status: 200 });
    }

    const allCompanies = await gateways.companies.listCompanies();
    const visible = allCompanies.filter(
      (c) => c.applicantUid === user.uid || (user.companyId !== null && c.id === user.companyId),
    );
    return NextResponse.json({ companies: visible }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleApplyCompany(
  request: Request,
  deps: CompanyServiceDeps = {},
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
    requirePermission(user, "COMPANY_APPLY");

    const parsed = companyApplicationSchema.parse(await parseJsonBody(request));
    const existing = await gateways.companies.getCompanyByDomain(parsed.officialDomain);
    if (existing && existing.status !== "REJECTED") {
      throw new ConflictError(
        "CONFLICT",
        `A company verification application already exists for ${parsed.officialDomain}.`,
      );
    }

    const now = new Date().toISOString();
    const company: CompanyRecord = {
      id: `co_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      name: parsed.name,
      officialWebsite: parsed.officialWebsite,
      officialDomain: parsed.officialDomain,
      supportingDetails: parsed.supportingDetails,
      registrationId: parsed.registrationId,
      applicantUid: user.uid,
      applicantEmail: user.email,
      domainVerificationToken: `offertrust-domain-verification=${randomBytes(16).toString("hex")}`,
      domainVerified: false,
      domainVerifiedAt: null,
      status: "PENDING",
      reviewNotes: null,
      reviewedByUid: null,
      reviewedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    await gateways.companies.createCompany(company);
    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: "COMPANY_APPLICATION_SUBMITTED",
      targetType: "COMPANY",
      targetId: company.id,
      outcome: "SUCCESS",
      metadata: { officialDomain: company.officialDomain },
      timestamp: now,
    });

    return NextResponse.json({ company }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleVerifyCompanyDomain(
  request: Request,
  companyId: string,
  deps: CompanyServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const dns = deps.dns ?? createNodeDnsResolver();

    assertTrustedOrigin(request, env.ALLOWED_ORIGINS, env.AUTH_SESSION_COOKIE_NAME);
    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "COMPANY_VERIFY_DOMAIN");

    const company = await gateways.companies.getCompanyById(companyId);
    if (!company) {
      throw new NotFoundError("NOT_FOUND", "Company application not found.");
    }

    const canTrigger =
      company.applicantUid === user.uid ||
      (user.companyId === company.id && user.membershipStatus === "ACTIVE");
    if (!canTrigger) {
      throw new ForbiddenError(
        "FORBIDDEN",
        "Only the company applicant or admin can verify its domain.",
      );
    }

    if (company.status === "REJECTED" || company.status === "SUSPENDED") {
      throw new ForbiddenError(
        "FORBIDDEN",
        `Cannot verify domain while company status is ${company.status}.`,
      );
    }

    const txtRecords = await dns.resolveTxtRecords(company.officialDomain).catch(() => []);
    const matched = txtRecords.some((record) => record.trim() === company.domainVerificationToken);
    const now = new Date().toISOString();

    if (!matched) {
      await gateways.users.recordSecurityAuditEvent({
        actorUid: user.uid,
        actorRole: user.role,
        action: "COMPANY_DOMAIN_VERIFY_FAILED",
        targetType: "COMPANY",
        targetId: company.id,
        outcome: "DENIED",
        metadata: { officialDomain: company.officialDomain },
        timestamp: now,
      });
      throw new ValidationError(
        `DNS TXT verification record "${company.domainVerificationToken}" was not found for ${company.officialDomain}.`,
      );
    }

    // Domain ownership alone never grants VERIFIED status; it advances to UNDER_REVIEW for Platform Admin review.
    const nextStatus: CompanyStatus =
      company.status === "PENDING" ? "UNDER_REVIEW" : company.status;

    await gateways.companies.updateCompany(company.id, {
      domainVerified: true,
      domainVerifiedAt: now,
      status: nextStatus,
      updatedAt: now,
    });

    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: "COMPANY_DOMAIN_VERIFIED",
      targetType: "COMPANY",
      targetId: company.id,
      outcome: "SUCCESS",
      metadata: { officialDomain: company.officialDomain, nextStatus },
      timestamp: now,
    });

    const updated = await gateways.companies.getCompanyById(company.id);
    return NextResponse.json({ company: updated }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleReviewCompany(
  request: Request,
  companyId: string,
  deps: CompanyServiceDeps = {},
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
    requirePermission(user, "COMPANY_REVIEW");

    const company = await gateways.companies.getCompanyById(companyId);
    if (!company) {
      throw new NotFoundError("NOT_FOUND", "Company not found.");
    }

    const parsed = companyReviewSchema.parse(await parseJsonBody(request));
    if (parsed.decision === "VERIFIED" && !company.domainVerified) {
      throw new ValidationError(
        "Domain ownership must be verified before approving a company to VERIFIED.",
      );
    }

    const now = new Date().toISOString();
    await gateways.companies.updateCompany(company.id, {
      status: parsed.decision,
      reviewNotes: parsed.reviewNotes,
      reviewedByUid: user.uid,
      reviewedAt: now,
      updatedAt: now,
    });

    if (parsed.decision === "SUSPENDED") {
      const members = await gateways.users.listUsersByCompany(company.id);
      await Promise.all(
        members.map((member) =>
          gateways.auth.revokeRefreshTokens(member.uid).catch(() => undefined),
        ),
      );
    }

    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: `COMPANY_STATUS_${parsed.decision}`,
      targetType: "COMPANY",
      targetId: company.id,
      outcome: "SUCCESS",
      metadata: { reviewNotes: parsed.reviewNotes },
      timestamp: now,
    });

    const updated = await gateways.companies.getCompanyById(company.id);
    return NextResponse.json({ company: updated }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleProvisionCompanyAdmin(
  request: Request,
  companyId: string,
  deps: CompanyServiceDeps = {},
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
    requirePermission(user, "COMPANY_PROVISION_ADMIN");

    const company = await gateways.companies.getCompanyById(companyId);
    assertTrustedCompany(company);

    const parsed = provisionAdminSchema.parse(await parseJsonBody(request));
    if (!emailMatchesCorporateDomain(parsed.email, company.officialDomain)) {
      throw new ValidationError(
        `Company Admin email must belong to verified domain @${company.officialDomain}.`,
      );
    }

    const now = new Date().toISOString();

    if (parsed.mode === "DIRECT_PROMOTE") {
      const targetUser = await gateways.users.getUserByEmail(parsed.email);
      if (!targetUser) {
        throw new NotFoundError("USER_NOT_FOUND", "Target user account not found.");
      }
      if (!targetUser.emailVerified || targetUser.status === "SUSPENDED") {
        throw new ForbiddenError(
          "FORBIDDEN",
          "Target user must be active and email-verified before promotion.",
        );
      }
      if (targetUser.role === "PLATFORM_ADMIN") {
        throw new ConflictError("CONFLICT", "Platform Admin accounts cannot be reassigned.");
      }
      if (
        targetUser.companyId &&
        targetUser.companyId !== company.id &&
        targetUser.membershipStatus === "ACTIVE"
      ) {
        throw new ConflictError("CONFLICT", "Target user belongs to another active company.");
      }

      await gateways.users.updateUserProfile(targetUser.uid, {
        role: "COMPANY_ADMIN",
        companyId: company.id,
        membershipStatus: "ACTIVE",
        updatedAt: now,
      });
      await gateways.auth.setCustomUserClaims(targetUser.uid, {
        role: "COMPANY_ADMIN",
        companyId: company.id,
        status: targetUser.status,
      });
      await gateways.auth.revokeRefreshTokens(targetUser.uid);

      await gateways.users.recordSecurityAuditEvent({
        actorUid: user.uid,
        actorRole: user.role,
        action: "COMPANY_ADMIN_PROVISIONED_DIRECT",
        targetType: "USER",
        targetId: targetUser.uid,
        outcome: "SUCCESS",
        metadata: { companyId: company.id },
        timestamp: now,
      });

      const updatedUser = await gateways.users.getUserProfile(targetUser.uid);
      return NextResponse.json({ companyAdmin: updatedUser }, { status: 200 });
    }

    const rawToken = randomBytes(32).toString("hex");
    const invite: HrInvitationRecord = {
      id: `inv_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      companyId: company.id,
      companyName: company.name,
      invitedEmail: parsed.email,
      targetRole: "COMPANY_ADMIN",
      tokenHash: hashInviteToken(rawToken),
      invitedByUid: user.uid,
      status: "PENDING",
      expiresAt: new Date(Date.now() + INVITE_TTL_MS).toISOString(),
      acceptedByUid: null,
      acceptedAt: null,
      revokedByUid: null,
      revokedAt: null,
      createdAt: now,
    };

    await gateways.companies.createInvitation(invite);
    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: "COMPANY_ADMIN_INVITE_CREATED",
      targetType: "INVITATION",
      targetId: invite.id,
      outcome: "SUCCESS",
      metadata: { companyId: company.id, invitedEmail: parsed.email },
      timestamp: now,
    });

    return NextResponse.json(
      { invitation: sanitizeInvite(invite), inviteToken: rawToken },
      { status: 201 },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleCreateHrInvite(
  request: Request,
  companyId: string,
  deps: CompanyServiceDeps = {},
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
    requirePermission(user, "COMPANY_INVITE_HR");

    const company = await gateways.companies.getCompanyById(companyId);
    assertCompanyMembership(user, companyId, company);

    const parsed = createInviteSchema.parse(await parseJsonBody(request));
    if (!emailMatchesCorporateDomain(parsed.email, company.officialDomain)) {
      throw new ValidationError(
        `Invited HR email must belong to verified domain @${company.officialDomain}.`,
      );
    }

    const existingInvites = await gateways.companies.listInvitationsByCompany(company.id);
    const duplicate = existingInvites.some(
      (i) => i.invitedEmail === parsed.email && i.status === "PENDING",
    );
    if (duplicate) {
      throw new ConflictError(
        "CONFLICT",
        "An active pending invitation already exists for this email.",
      );
    }

    const now = new Date().toISOString();
    const rawToken = randomBytes(32).toString("hex");
    const invite: HrInvitationRecord = {
      id: `inv_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      companyId: company.id,
      companyName: company.name,
      invitedEmail: parsed.email,
      targetRole: "HR",
      tokenHash: hashInviteToken(rawToken),
      invitedByUid: user.uid,
      status: "PENDING",
      expiresAt: new Date(Date.now() + INVITE_TTL_MS).toISOString(),
      acceptedByUid: null,
      acceptedAt: null,
      revokedByUid: null,
      revokedAt: null,
      createdAt: now,
    };

    await gateways.companies.createInvitation(invite);
    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: "HR_INVITATION_CREATED",
      targetType: "INVITATION",
      targetId: invite.id,
      outcome: "SUCCESS",
      metadata: { companyId: company.id, invitedEmail: parsed.email },
      timestamp: now,
    });

    return NextResponse.json(
      { invitation: sanitizeInvite(invite), inviteToken: rawToken },
      { status: 201 },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleListCompanyInvites(
  request: Request,
  companyId: string,
  deps: CompanyServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();

    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "COMPANY_INVITE_HR");

    const company = await gateways.companies.getCompanyById(companyId);
    assertCompanyMembership(user, companyId, company);

    const invites = await gateways.companies.listInvitationsByCompany(company.id);
    return NextResponse.json({ invitations: invites.map(sanitizeInvite) }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleAcceptInvite(
  request: Request,
  deps: CompanyServiceDeps = {},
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
    requirePermission(user, "INVITE_ACCEPT");

    const parsed = acceptInviteSchema.parse(await parseJsonBody(request));
    const invite = await gateways.companies.getInvitationByTokenHash(hashInviteToken(parsed.token));
    if (!invite) {
      throw new NotFoundError("NOT_FOUND", "Invitation token is invalid or does not exist.");
    }

    if (invite.status !== "PENDING") {
      throw new ConflictError("CONFLICT", `Invitation is already ${invite.status}.`);
    }

    const now = new Date().toISOString();
    if (new Date(invite.expiresAt).getTime() <= Date.now()) {
      await gateways.companies.updateInvitation(invite.id, { status: "EXPIRED" });
      throw new ForbiddenError("FORBIDDEN", "This invitation has expired.");
    }

    if (invite.invitedEmail.toLowerCase() !== user.email.toLowerCase()) {
      await gateways.users.recordSecurityAuditEvent({
        actorUid: user.uid,
        actorRole: user.role,
        action: "INVITE_ACCEPT_EMAIL_MISMATCH",
        targetType: "INVITATION",
        targetId: invite.id,
        outcome: "DENIED",
        metadata: { invitedEmail: invite.invitedEmail, actorEmail: user.email },
        timestamp: now,
      });
      throw new ForbiddenError(
        "FORBIDDEN",
        "Invitation email does not match your authenticated email address.",
      );
    }

    const company = await gateways.companies.getCompanyById(invite.companyId);
    assertTrustedCompany(company);

    if (user.companyId && user.companyId !== company.id && user.membershipStatus === "ACTIVE") {
      throw new ConflictError("CONFLICT", "You are already an active member of another company.");
    }

    await gateways.users.updateUserProfile(user.uid, {
      role: invite.targetRole,
      companyId: company.id,
      membershipStatus: "ACTIVE",
      updatedAt: now,
    });
    await gateways.companies.updateInvitation(invite.id, {
      status: "ACCEPTED",
      acceptedByUid: user.uid,
      acceptedAt: now,
    });
    await gateways.auth.setCustomUserClaims(user.uid, {
      role: invite.targetRole,
      companyId: company.id,
      status: user.status,
    });

    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: invite.targetRole,
      action:
        invite.targetRole === "COMPANY_ADMIN"
          ? "COMPANY_ADMIN_INVITE_ACCEPTED"
          : "HR_INVITE_ACCEPTED",
      targetType: "COMPANY",
      targetId: company.id,
      outcome: "SUCCESS",
      metadata: { inviteId: invite.id },
      timestamp: now,
    });

    const updatedUser = await gateways.users.getUserProfile(user.uid);
    return NextResponse.json({ user: updatedUser, company }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleListCompanyMembers(
  request: Request,
  companyId: string,
  deps: CompanyServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();

    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "COMPANY_VIEW_MEMBERS");

    const company = await gateways.companies.getCompanyById(companyId);
    if (user.role !== "PLATFORM_ADMIN") {
      assertCompanyMembership(user, companyId, company);
    } else if (!company) {
      throw new NotFoundError("NOT_FOUND", "Company not found.");
    }

    const members = await gateways.users.listUsersByCompany(companyId);
    return NextResponse.json({ members }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleRevokeCompanyMember(
  request: Request,
  companyId: string,
  targetUid: string,
  deps: CompanyServiceDeps = {},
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
    requirePermission(user, "COMPANY_REVOKE_HR");

    const company = await gateways.companies.getCompanyById(companyId);
    assertCompanyMembership(user, companyId, company);

    if (targetUid === user.uid) {
      throw new ConflictError(
        "CONFLICT",
        "Company Administrator cannot revoke their own membership.",
      );
    }

    const target = await gateways.users.getUserProfile(targetUid);
    if (!target) {
      throw new NotFoundError("USER_NOT_FOUND", "Target user not found.");
    }

    if (target.companyId !== companyId) {
      throw new ForbiddenError(
        "FORBIDDEN",
        "Cannot revoke membership of a user in another company.",
      );
    }

    const now = new Date().toISOString();
    await gateways.users.updateUserProfile(target.uid, {
      role: "HR",
      companyId: null,
      membershipStatus: "REVOKED",
      updatedAt: now,
    });
    await gateways.auth.setCustomUserClaims(target.uid, {
      role: "HR",
      companyId: null,
      status: target.status,
    });
    await gateways.auth.revokeRefreshTokens(target.uid);

    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: "HR_MEMBERSHIP_REVOKED",
      targetType: "USER",
      targetId: target.uid,
      outcome: "SUCCESS",
      metadata: { companyId },
      timestamp: now,
    });

    const updatedMember = await gateways.users.getUserProfile(target.uid);
    return NextResponse.json({ member: updatedMember }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleGetHrWorkspace(
  request: Request,
  deps: CompanyServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();

    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "HR_ACCESS_WORKSPACE");

    if (!user.companyId) {
      throw new ForbiddenError(
        "FORBIDDEN",
        "HR account is not linked to a verified participating company.",
      );
    }

    const company = await gateways.companies.getCompanyById(user.companyId);
    assertCompanyMembership(user, user.companyId, company);

    return NextResponse.json({ user, company }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleAnchorEligibilityCheck(
  request: Request,
  companyId: string,
  deps: CompanyServiceDeps = {},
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

    const company = await gateways.companies.getCompanyById(companyId);
    assertCompanyMembership(user, companyId, company);
    assertTrustedCompany(company);

    return NextResponse.json(
      { eligible: true, companyId: company.id, status: company.status },
      { status: 200 },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleGetUserById(
  request: Request,
  targetUid: string,
  deps: CompanyServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();

    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    if (user.role !== "PLATFORM_ADMIN") {
      assertResourceOwner(user, targetUid);
    }

    const target = await gateways.users.getUserProfile(targetUid);
    if (!target) {
      throw new NotFoundError("USER_NOT_FOUND", "User profile not found.");
    }
    return NextResponse.json({ user: target }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleAdminListUsers(
  request: Request,
  deps: CompanyServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();

    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "ADMIN_MANAGE_USERS");

    const users: UserProfile[] = await gateways.users.listUsers(100);
    return NextResponse.json({ users }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleAdminUpdateUserStatus(
  request: Request,
  targetUid: string,
  deps: CompanyServiceDeps = {},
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
    requirePermission(user, "ADMIN_MANAGE_USERS");

    if (targetUid === user.uid) {
      throw new ConflictError("CONFLICT", "Platform Admin cannot suspend their own account.");
    }

    const parsed = userStatusUpdateSchema.parse(await parseJsonBody(request));
    const target = await gateways.users.getUserProfile(targetUid);
    if (!target) {
      throw new NotFoundError("USER_NOT_FOUND", "User not found.");
    }

    const now = new Date().toISOString();
    await gateways.users.updateUserProfile(target.uid, {
      status: parsed.status,
      updatedAt: now,
    });
    await gateways.auth.setAuthUserDisabled(target.uid, parsed.status === "SUSPENDED");
    await gateways.auth.setCustomUserClaims(target.uid, {
      role: target.role,
      companyId: target.companyId,
      status: parsed.status,
    });
    if (parsed.status === "SUSPENDED") {
      await gateways.auth.revokeRefreshTokens(target.uid);
    }

    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: `USER_ACCOUNT_${parsed.status}`,
      targetType: "USER",
      targetId: target.uid,
      outcome: "SUCCESS",
      metadata: { reason: parsed.reason },
      timestamp: now,
    });

    const updated = await gateways.users.getUserProfile(target.uid);
    return NextResponse.json({ user: updated }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
