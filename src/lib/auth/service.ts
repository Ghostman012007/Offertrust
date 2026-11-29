import { NextResponse } from "next/server";
import { createFirebaseServerGateways, type ServerGateways } from "@/lib/adapters/firebase-admin";
import { assertTrustedOrigin } from "@/lib/auth/csrf";
import { authenticateRequest, extractAuthCredential, parseCookieValue } from "@/lib/auth/session";
import { getServerEnv, type ServerEnv } from "@/lib/env";
import {
  ConflictError,
  ForbiddenError,
  toErrorResponse,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";
import { authRateLimiter, enforceRateLimit, type SlidingWindowRateLimiter } from "@/lib/rate-limit";
import {
  isSelfAssignableRole,
  profileUpdatePayloadSchema,
  registerPayloadSchema,
  sessionCreatePayloadSchema,
  type UserProfile,
} from "@/types/user";

export interface AuthServiceDeps {
  gateways?: ServerGateways;
  env?: Pick<
    ServerEnv,
    "AUTH_SESSION_COOKIE_NAME" | "AUTH_SESSION_MAX_AGE_SECONDS" | "ALLOWED_ORIGINS" | "NODE_ENV"
  >;
  rateLimiter?: SlidingWindowRateLimiter;
}

const PRIVILEGED_PROFILE_KEYS = new Set([
  "status",
  "companyId",
  "membershipStatus",
  "emailVerified",
  "uid",
  "createdAt",
  "updatedAt",
]);

function buildSessionCookieHeader(
  cookieName: string,
  value: string,
  maxAgeSeconds: number,
  isProduction: boolean,
): string {
  const directives = [
    `${cookieName}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isProduction) {
    directives.push("Secure");
  }
  return directives.join("; ");
}

function isAlreadyExistsError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const code = "code" in error ? (error as { code: unknown }).code : undefined;
  return code === 6 || code === "ALREADY_EXISTS" || code === "already-exists";
}

async function detectPrivilegedSelfAssignment(
  rawBody: Record<string, unknown>,
  actorUid: string,
  gateways: ServerGateways,
  actionContext: string,
): Promise<void> {
  if (typeof rawBody.role === "string") {
    const normalizedRole = rawBody.role.trim().toUpperCase();
    if (!isSelfAssignableRole(normalizedRole)) {
      await gateways.users.recordSecurityAuditEvent({
        actorUid,
        actorRole: null,
        action: `${actionContext}_PRIVILEGED_ROLE_ATTEMPT`,
        targetType: "USER",
        targetId: actorUid,
        outcome: "DENIED",
        metadata: { attemptedRole: normalizedRole },
        timestamp: new Date().toISOString(),
      });
      throw new ForbiddenError(
        "ROLE_SELF_ASSIGNMENT_FORBIDDEN",
        "Privileged roles cannot be self-assigned.",
      );
    }
  }

  for (const key of Object.keys(rawBody)) {
    if (PRIVILEGED_PROFILE_KEYS.has(key)) {
      await gateways.users.recordSecurityAuditEvent({
        actorUid,
        actorRole: null,
        action: `${actionContext}_PROTECTED_FIELD_INJECTION`,
        targetType: "USER",
        targetId: actorUid,
        outcome: "DENIED",
        metadata: { attemptedField: key },
        timestamp: new Date().toISOString(),
      });
      throw new ForbiddenError(
        "ROLE_SELF_ASSIGNMENT_FORBIDDEN",
        "Protected identity and authorization fields are server-controlled.",
      );
    }
  }
}

async function parseJsonObject(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json();
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ValidationError("Request body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}

export async function handleRegister(
  request: Request,
  deps: AuthServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const limiter = deps.rateLimiter ?? authRateLimiter;

    assertTrustedOrigin(request, env.ALLOWED_ORIGINS, env.AUTH_SESSION_COOKIE_NAME);
    enforceRateLimit(request, "register", limiter);

    const credential = extractAuthCredential(request, env.AUTH_SESSION_COOKIE_NAME);
    if (credential.method !== "bearer") {
      throw new UnauthorizedError(
        "UNAUTHENTICATED",
        "Registration requires a valid Firebase Bearer ID token.",
      );
    }

    const decoded = await gateways.auth.verifyIdToken(credential.value, true);
    const authUser = await gateways.auth.getAuthUser(decoded.uid);
    if (authUser.disabled) {
      throw new ForbiddenError("ACCOUNT_SUSPENDED", "This account has been suspended.");
    }

    const rawBody = await parseJsonObject(request);
    await detectPrivilegedSelfAssignment(rawBody, decoded.uid, gateways, "REGISTER");

    const parsed = registerPayloadSchema.parse(rawBody);
    const normalizedRole = parsed.role.trim().toUpperCase();
    if (!isSelfAssignableRole(normalizedRole)) {
      throw new ForbiddenError(
        "ROLE_SELF_ASSIGNMENT_FORBIDDEN",
        "Privileged roles cannot be self-assigned.",
      );
    }

    const existing = await gateways.users.getUserProfile(decoded.uid);
    if (existing) {
      throw new ConflictError(
        "EMAIL_ALREADY_EXISTS",
        "An account profile already exists for this user.",
      );
    }

    const email = (decoded.email ?? authUser.email ?? "").trim().toLowerCase();
    if (!email) {
      throw new ValidationError("Authenticated account does not contain a valid email.");
    }

    const now = new Date().toISOString();
    const profile: UserProfile = {
      uid: decoded.uid,
      name: parsed.name,
      email,
      status: "ACTIVE",
      emailVerified: Boolean(decoded.emailVerified || authUser.emailVerified),
      role: normalizedRole,
      companyId: null,
      membershipStatus: normalizedRole === "HR" ? "UNASSIGNED" : "NONE",
      createdAt: now,
      updatedAt: now,
    };

    try {
      await gateways.users.createUserProfile(profile);
    } catch (error) {
      if (isAlreadyExistsError(error)) {
        throw new ConflictError(
          "EMAIL_ALREADY_EXISTS",
          "An account profile already exists for this user.",
        );
      }
      throw error;
    }

    await gateways.auth.setCustomUserClaims(profile.uid, {
      role: profile.role,
      companyId: null,
      status: profile.status,
    });

    await gateways.users.recordSecurityAuditEvent({
      actorUid: profile.uid,
      actorRole: profile.role,
      action: "USER_REGISTERED",
      targetType: "USER",
      targetId: profile.uid,
      outcome: "SUCCESS",
      metadata: { role: profile.role, emailVerified: profile.emailVerified },
      timestamp: now,
    });

    return NextResponse.json({ user: profile }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleCreateSession(
  request: Request,
  deps: AuthServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const limiter = deps.rateLimiter ?? authRateLimiter;

    assertTrustedOrigin(request, env.ALLOWED_ORIGINS, env.AUTH_SESSION_COOKIE_NAME);
    enforceRateLimit(request, "session", limiter);

    const rawBody = await parseJsonObject(request);
    const { idToken } = sessionCreatePayloadSchema.parse(rawBody);

    const decoded = await gateways.auth.verifyIdToken(idToken, true);
    const authUser = await gateways.auth.getAuthUser(decoded.uid);
    if (authUser.disabled) {
      throw new ForbiddenError("ACCOUNT_SUSPENDED", "This account has been suspended.");
    }

    const profile = await gateways.users.getUserProfile(decoded.uid);
    if (!profile) {
      throw new UnauthorizedError(
        "UNAUTHENTICATED",
        "Account profile not found. Please register first.",
      );
    }

    if (profile.status === "SUSPENDED") {
      throw new ForbiddenError("ACCOUNT_SUSPENDED", "This account has been suspended.");
    }

    const emailVerified = Boolean(decoded.emailVerified || authUser.emailVerified);
    if (!emailVerified) {
      throw new ForbiddenError(
        "EMAIL_NOT_VERIFIED",
        "Please verify your email address before signing in.",
      );
    }

    let activeProfile = profile;
    if (!profile.emailVerified) {
      const updatedAt = new Date().toISOString();
      await gateways.users.updateUserProfile(profile.uid, {
        emailVerified: true,
        updatedAt,
      });
      activeProfile = { ...profile, emailVerified: true, updatedAt };
    }

    const expiresInMs = env.AUTH_SESSION_MAX_AGE_SECONDS * 1000;
    const sessionCookie = await gateways.auth.createSessionCookie(idToken, expiresInMs);

    await gateways.users.recordSecurityAuditEvent({
      actorUid: activeProfile.uid,
      actorRole: activeProfile.role,
      action: "USER_LOGIN_SESSION_CREATED",
      targetType: "USER",
      targetId: activeProfile.uid,
      outcome: "SUCCESS",
      timestamp: new Date().toISOString(),
    });

    const response = NextResponse.json({ user: activeProfile }, { status: 200 });
    response.headers.append(
      "Set-Cookie",
      buildSessionCookieHeader(
        env.AUTH_SESSION_COOKIE_NAME,
        sessionCookie,
        env.AUTH_SESSION_MAX_AGE_SECONDS,
        env.NODE_ENV === "production",
      ),
    );
    return response;
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleLogout(
  request: Request,
  deps: AuthServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const limiter = deps.rateLimiter ?? authRateLimiter;

    assertTrustedOrigin(request, env.ALLOWED_ORIGINS, env.AUTH_SESSION_COOKIE_NAME);
    enforceRateLimit(request, "logout", limiter);

    const cookieValue = parseCookieValue(
      request.headers.get("cookie"),
      env.AUTH_SESSION_COOKIE_NAME,
    );
    const authHeader = request.headers.get("authorization");
    const bearerMatch = authHeader ? /^Bearer\s+(\S+)$/i.exec(authHeader.trim()) : null;

    let uid: string | null = null;
    try {
      if (bearerMatch?.[1]) {
        uid = (await gateways.auth.verifyIdToken(bearerMatch[1], false)).uid;
      } else if (cookieValue) {
        uid = (await gateways.auth.verifySessionCookie(cookieValue, false)).uid;
      }
    } catch {
      // Logout still clears cookies cleanly even if the credential already expired.
      uid = null;
    }

    if (uid) {
      await gateways.auth.revokeRefreshTokens(uid).catch(() => undefined);
      await gateways.users
        .recordSecurityAuditEvent({
          actorUid: uid,
          actorRole: null,
          action: "USER_LOGOUT",
          targetType: "USER",
          targetId: uid,
          outcome: "SUCCESS",
          timestamp: new Date().toISOString(),
        })
        .catch(() => undefined);
    }

    const response = NextResponse.json({ ok: true }, { status: 200 });
    response.headers.append(
      "Set-Cookie",
      buildSessionCookieHeader(env.AUTH_SESSION_COOKIE_NAME, "", 0, env.NODE_ENV === "production"),
    );
    return response;
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleGetCurrentUser(
  request: Request,
  deps: AuthServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const limiter = deps.rateLimiter ?? authRateLimiter;

    enforceRateLimit(request, "me", limiter);
    const context = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    return NextResponse.json({ user: context.user }, { status: 200 });
  } catch (error) {
    if (error instanceof ForbiddenError && error.code === "ACCOUNT_SUSPENDED") {
      const env = deps.env ?? getServerEnv();
      const response = toErrorResponse(error);
      response.headers.append(
        "Set-Cookie",
        buildSessionCookieHeader(
          env.AUTH_SESSION_COOKIE_NAME,
          "",
          0,
          env.NODE_ENV === "production",
        ),
      );
      return response;
    }
    return toErrorResponse(error);
  }
}

export async function handleUpdateCurrentUser(
  request: Request,
  deps: AuthServiceDeps = {},
): Promise<Response> {
  try {
    const env = deps.env ?? getServerEnv();
    const gateways = deps.gateways ?? createFirebaseServerGateways();
    const limiter = deps.rateLimiter ?? authRateLimiter;

    assertTrustedOrigin(request, env.ALLOWED_ORIGINS, env.AUTH_SESSION_COOKIE_NAME);
    enforceRateLimit(request, "me", limiter);

    const context = await authenticateRequest(
      request,
      { requireVerifiedEmail: true },
      { env, gateways },
    );
    const rawBody = await parseJsonObject(request);

    if ("role" in rawBody) {
      await gateways.users.recordSecurityAuditEvent({
        actorUid: context.user.uid,
        actorRole: context.user.role,
        action: "PROFILE_ROLE_MODIFICATION_ATTEMPT",
        targetType: "USER",
        targetId: context.user.uid,
        outcome: "DENIED",
        metadata: { attemptedRole: String(rawBody.role) },
        timestamp: new Date().toISOString(),
      });
      throw new ForbiddenError(
        "ROLE_SELF_ASSIGNMENT_FORBIDDEN",
        "Roles cannot be modified by the user.",
      );
    }

    await detectPrivilegedSelfAssignment(rawBody, context.user.uid, gateways, "PROFILE_UPDATE");

    const parsed = profileUpdatePayloadSchema.parse(rawBody);
    const updatedAt = new Date().toISOString();

    await gateways.users.updateUserProfile(context.user.uid, {
      name: parsed.name,
      updatedAt,
    });

    const updatedProfile: UserProfile = {
      ...context.user,
      name: parsed.name,
      updatedAt,
    };

    return NextResponse.json({ user: updatedProfile }, { status: 200 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
