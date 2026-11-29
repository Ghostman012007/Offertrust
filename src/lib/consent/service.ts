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
  CONSENT_FIELDS,
  createConsentRequestSchema,
  respondConsentSchema,
  type ConsentAccessLog,
  type ConsentedOfferProjection,
  type ConsentField,
  type ConsentRequestRecord,
} from "@/types/consent";
import type { OfferRecord } from "@/types/offer";

export interface ConsentServiceDeps {
  gateways?: ServerGateways;
  env?: Pick<
    ServerEnv,
    "AUTH_SESSION_COOKIE_NAME" | "AUTH_SESSION_MAX_AGE_SECONDS" | "ALLOWED_ORIGINS" | "NODE_ENV"
  >;
  rateLimiter?: SlidingWindowRateLimiter;
}

async function parseJsonBody(request: Request): Promise<unknown> {
  return request.json();
}

const VALID_FIELD_SET = new Set<string>(CONSENT_FIELDS);

export function buildConsentedOfferProjection(
  offer: OfferRecord,
  grant: ConsentRequestRecord,
  fieldsToInclude: readonly ConsentField[],
): ConsentedOfferProjection {
  const allowed = new Set<ConsentField>(
    fieldsToInclude.filter((f) => grant.approvedFields.includes(f)),
  );

  const projection: ConsentedOfferProjection = {
    offerId: offer.id,
    consentRequestId: grant.id,
    approvedFields: [...grant.approvedFields],
    expiresAt: grant.expiresAt,
  };

  if (allowed.has("authenticityStatus")) {
    projection.authenticityStatus = {
      verdict: offer.verdict,
      groundTruthStatus: offer.ctcVerification.groundTruthStatus,
      sumCheckStatus: offer.ctcVerification.sumCheckStatus,
      wordsVsNumbersStatus: offer.ctcVerification.wordsVsNumbersStatus,
    };
  }

  if (allowed.has("verifiedCtc")) {
    projection.verifiedCtc = {
      statedTotalCtc: offer.ctcVerification.statedTotalCtc,
      currency: offer.extractedData?.currency ?? "INR",
      paymentPeriod: offer.extractedData?.paymentPeriod ?? "ANNUAL",
    };
  }

  if (allowed.has("fixedVariableBreakdown")) {
    projection.fixedVariableBreakdown = {
      baseSalary: offer.extractedData?.baseSalary ?? null,
      hra: offer.extractedData?.hra ?? null,
      allowances: offer.extractedData?.allowances ?? null,
      employerPf: offer.extractedData?.employerPf ?? null,
      fixedTotal: offer.ctcVerification.fixedTotal,
      variableCompensation: offer.extractedData?.variableCompensation ?? null,
      equityAnnualized: offer.extractedData?.equityAnnualized ?? null,
    };
  }

  if (allowed.has("role")) {
    projection.role = {
      roleTitle: offer.extractedData?.roleTitle ?? null,
    };
  }

  if (allowed.has("issuer")) {
    projection.issuer = {
      companyName: offer.extractedData?.companyName ?? null,
      matchedCompanyId: offer.matchedCompanyId,
    };
  }

  return projection;
}

export async function handleCreateConsentRequest(
  request: Request,
  deps: ConsentServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const limiter = deps.rateLimiter ?? authRateLimiter;

    assertTrustedOrigin(request, env.ALLOWED_ORIGINS, env.AUTH_SESSION_COOKIE_NAME);
    enforceRateLimit(request, "consent-request", limiter);
    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "HR_REQUEST_CONSENT");

    if (!user.companyId) {
      throw new ForbiddenError("FORBIDDEN", "HR account is not assigned to a verified company.");
    }
    const company = await gateways.companies.getCompanyById(user.companyId);
    assertCompanyMembership(user, user.companyId, company);

    const parsed = createConsentRequestSchema.parse(await parseJsonBody(request));

    const candidate = await gateways.users.getUserByEmail(parsed.candidateEmail);
    if (!candidate || candidate.role !== "CANDIDATE") {
      throw new NotFoundError("NOT_FOUND", "Target candidate account not found.");
    }

    const offer = await gateways.offers.getOfferById(parsed.offerId);
    if (!offer || offer.ownerUid !== candidate.uid) {
      throw new NotFoundError(
        "NOT_FOUND",
        "Target offer was not found for the specified candidate.",
      );
    }

    const duplicate = await gateways.consent.findDuplicateConsentRequest({
      offerId: offer.id,
      requesterUid: user.uid,
      companyId: company.id,
    });
    if (duplicate) {
      throw new ConflictError(
        "CONFLICT",
        "A pending or active permission request already exists for this offer.",
      );
    }

    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + parsed.expiresInHours * 60 * 60 * 1000).toISOString();

    const record: ConsentRequestRecord = {
      id: `cr_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      offerId: offer.id,
      candidateUid: candidate.uid,
      candidateEmail: candidate.email,
      requesterUid: user.uid,
      requesterName: user.name,
      requesterEmail: user.email,
      companyId: company.id,
      companyName: company.name,
      purpose: parsed.purpose,
      requestedFields: parsed.requestedFields,
      approvedFields: [],
      status: "PENDING",
      expiresAt,
      respondedAt: null,
      revokedAt: null,
      revokedByUid: null,
      createdAt: now,
      updatedAt: now,
    };

    await gateways.consent.createConsentRequest(record);
    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: "CONSENT_REQUEST_CREATED",
      targetType: "CONSENT_REQUEST",
      targetId: record.id,
      outcome: "SUCCESS",
      metadata: {
        offerId: offer.id,
        companyId: company.id,
        requestedFields: parsed.requestedFields.join(","),
      },
      timestamp: now,
    });

    return NextResponse.json({ consentRequest: record }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleListConsentRequests(
  request: Request,
  deps: ConsentServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();

    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requireRole(user, ["CANDIDATE", "HR", "COMPANY_ADMIN"]);

    if (user.role === "CANDIDATE") {
      const requests = await gateways.consent.listConsentRequestsForCandidate(user.uid);
      return NextResponse.json({ consentRequests: requests }, { status: 200 });
    }

    if (!user.companyId) {
      throw new ForbiddenError("FORBIDDEN", "HR account has no active company membership.");
    }
    const company = await gateways.companies.getCompanyById(user.companyId);
    assertCompanyMembership(user, user.companyId, company);

    const requests = await gateways.consent.listConsentRequestsForCompany(company.id);
    return NextResponse.json({ consentRequests: requests }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleRespondConsentRequest(
  request: Request,
  requestId: string,
  deps: ConsentServiceDeps = {},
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
    requirePermission(user, "CANDIDATE_MANAGE_CONSENT");

    const consentRequest = await gateways.consent.getConsentRequestById(requestId);
    if (!consentRequest) {
      throw new NotFoundError("NOT_FOUND", "Consent request not found.");
    }
    assertResourceOwner(user, consentRequest.candidateUid);

    if (consentRequest.status === "REVOKED" || consentRequest.revokedAt !== null) {
      throw new ConflictError("CONFLICT", "Cannot modify a revoked consent request.");
    }
    if (new Date(consentRequest.expiresAt).getTime() <= Date.now()) {
      throw new ConflictError("CONFLICT", "Consent request has already expired.");
    }

    const parsed = respondConsentSchema.parse(await request.json());
    const now = new Date().toISOString();

    let nextStatus: ConsentRequestRecord["status"] = "DENIED";
    let approvedFields: ConsentField[] = [];

    if (parsed.decision === "APPROVE_ALL") {
      nextStatus = "APPROVED";
      approvedFields = [...consentRequest.requestedFields];
    } else if (parsed.decision === "APPROVE_SELECTED") {
      const uniqueSelected = [...new Set(parsed.approvedFields ?? [])];
      if (uniqueSelected.length === 0) {
        throw new ValidationError("Select at least one field or choose Deny.");
      }
      const outsideRequested = uniqueSelected.filter(
        (f) => !consentRequest.requestedFields.includes(f),
      );
      if (outsideRequested.length > 0) {
        throw new ValidationError(
          `Selected field(s) were not part of the request: ${outsideRequested.join(", ")}`,
        );
      }
      approvedFields = uniqueSelected;
      nextStatus =
        uniqueSelected.length === consentRequest.requestedFields.length ? "APPROVED" : "PARTIAL";
    }

    await gateways.consent.updateConsentRequest(consentRequest.id, {
      status: nextStatus,
      approvedFields,
      respondedAt: now,
      updatedAt: now,
    });

    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: `CONSENT_DECISION_${nextStatus}`,
      targetType: "CONSENT_REQUEST",
      targetId: consentRequest.id,
      outcome: "SUCCESS",
      metadata: {
        offerId: consentRequest.offerId,
        approvedFields: approvedFields.join(","),
      },
      timestamp: now,
    });

    const updated = await gateways.consent.getConsentRequestById(consentRequest.id);
    return NextResponse.json({ consentRequest: updated }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleRevokeConsentRequest(
  request: Request,
  requestId: string,
  deps: ConsentServiceDeps = {},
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
    requirePermission(user, "CANDIDATE_MANAGE_CONSENT");

    const consentRequest = await gateways.consent.getConsentRequestById(requestId);
    if (!consentRequest) {
      throw new NotFoundError("NOT_FOUND", "Consent request not found.");
    }
    assertResourceOwner(user, consentRequest.candidateUid);

    if (consentRequest.status === "REVOKED") {
      throw new ConflictError("CONFLICT", "Consent has already been revoked.");
    }

    const now = new Date().toISOString();
    await gateways.consent.updateConsentRequest(consentRequest.id, {
      status: "REVOKED",
      approvedFields: [],
      revokedAt: now,
      revokedByUid: user.uid,
      updatedAt: now,
    });

    await gateways.users.recordSecurityAuditEvent({
      actorUid: user.uid,
      actorRole: user.role,
      action: "CONSENT_REVOKED",
      targetType: "CONSENT_REQUEST",
      targetId: consentRequest.id,
      outcome: "SUCCESS",
      metadata: { offerId: consentRequest.offerId, companyId: consentRequest.companyId },
      timestamp: now,
    });

    const updated = await gateways.consent.getConsentRequestById(consentRequest.id);
    return NextResponse.json({ consentRequest: updated }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleReadConsentedOffer(
  request: Request,
  offerId: string,
  deps: ConsentServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();

    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "HR_READ_CONSENTED_OFFER");

    if (!user.companyId) {
      throw new ForbiddenError("FORBIDDEN", "HR account has no verified company membership.");
    }
    const company = await gateways.companies.getCompanyById(user.companyId);
    assertCompanyMembership(user, user.companyId, company);

    const url = new URL(request.url);
    const requestIdParam = url.searchParams.get("requestId");
    const fieldsParam = url.searchParams.get("fields");

    let requestedReadFields: ConsentField[] | null = null;
    if (fieldsParam && fieldsParam.trim().length > 0) {
      const split = fieldsParam
        .split(",")
        .map((f) => f.trim())
        .filter(Boolean);
      for (const field of split) {
        if (!VALID_FIELD_SET.has(field)) {
          throw new ValidationError(`Unknown consent field requested: ${field}`);
        }
      }
      requestedReadFields = [...new Set(split as ConsentField[])];
    }

    let targetRequestId = requestIdParam;
    if (!targetRequestId) {
      const companyRequests = await gateways.consent.listConsentRequestsForCompany(company.id);
      const candidateGrant = companyRequests.find(
        (r) =>
          r.offerId === offerId &&
          r.requesterUid === user.uid &&
          (r.status === "APPROVED" || r.status === "PARTIAL"),
      );
      if (!candidateGrant) {
        throw new ForbiddenError(
          "FORBIDDEN",
          "No active candidate consent grant exists for this offer.",
        );
      }
      targetRequestId = candidateGrant.id;
    }

    const grantForPurpose = await gateways.consent.getConsentRequestById(targetRequestId);
    if (!grantForPurpose) {
      throw new ForbiddenError("FORBIDDEN", "Consent grant not found.");
    }

    try {
      const { grant, fieldsViewed } = await gateways.consent.verifyActiveConsentAndRecordAudit({
        requestId: targetRequestId,
        offerId,
        requesterUid: user.uid,
        companyId: company.id,
        requestedReadFields,
        accessPurpose: grantForPurpose.purpose,
      });

      const offer = await gateways.offers.getOfferById(offerId);
      if (!offer) {
        throw new NotFoundError("NOT_FOUND", "Offer document not found.");
      }

      const projection = buildConsentedOfferProjection(offer, grant, fieldsViewed);
      return NextResponse.json({ consentedOffer: projection }, { status: 200 });
    } catch (error) {
      if (error instanceof ForbiddenError) {
        const deniedLog: ConsentAccessLog = {
          id: `cal_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
          requestId: grantForPurpose.id,
          offerId,
          candidateUid: grantForPurpose.candidateUid,
          requesterUid: user.uid,
          requesterEmail: user.email,
          companyId: company.id,
          companyName: company.name,
          requestedFields: grantForPurpose.requestedFields,
          approvedFields: grantForPurpose.approvedFields,
          decision: grantForPurpose.status,
          fieldsViewed: requestedReadFields ?? [],
          accessPurpose: grantForPurpose.purpose,
          outcome: "DENIED",
          expiresAt: grantForPurpose.expiresAt,
          revokedAt: grantForPurpose.revokedAt,
          timestamp: new Date().toISOString(),
        };
        await gateways.consent.recordConsentAccessAudit(deniedLog).catch(() => undefined);
      }
      throw error;
    }
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleGetCandidateAccessHistory(
  request: Request,
  deps: ConsentServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();

    const { user } = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    requirePermission(user, "CANDIDATE_MANAGE_CONSENT");

    const accessHistory = await gateways.consent.listConsentAccessLogsForCandidate(user.uid);
    return NextResponse.json({ accessHistory }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
