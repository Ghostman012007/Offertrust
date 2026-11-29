import {
  createFirebaseServerGateways,
  type DecodedAuthToken,
  type ServerGateways,
} from "@/lib/adapters/firebase-admin";
import { getServerEnv, type ServerEnv } from "@/lib/env";
import { ForbiddenError, UnauthorizedError } from "@/lib/errors";
import type { UserProfile } from "@/types/user";

export interface AuthenticatedContext {
  token: DecodedAuthToken;
  user: UserProfile;
  authMethod: "bearer" | "cookie";
}

export interface AuthenticateOptions {
  requireVerifiedEmail?: boolean;
}

export interface AuthDependencies {
  gateways?: ServerGateways;
  env?: Pick<
    ServerEnv,
    "AUTH_SESSION_COOKIE_NAME" | "AUTH_SESSION_MAX_AGE_SECONDS" | "ALLOWED_ORIGINS" | "NODE_ENV"
  >;
}

export function parseCookieValue(cookieHeader: string | null, cookieName: string): string | null {
  if (!cookieHeader) {
    return null;
  }
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const name = part.slice(0, eqIndex).trim();
    if (name !== cookieName) {
      continue;
    }
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!rawValue) {
      return null;
    }
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

export function extractAuthCredential(
  request: Request,
  sessionCookieName: string,
): { method: "bearer" | "cookie"; value: string } {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== null) {
    const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
    if (!match?.[1]) {
      throw new UnauthorizedError("INVALID_TOKEN", "Malformed Authorization Bearer header.");
    }
    return { method: "bearer", value: match[1] };
  }

  const cookieToken = parseCookieValue(request.headers.get("cookie"), sessionCookieName);
  if (cookieToken) {
    return { method: "cookie", value: cookieToken };
  }

  throw new UnauthorizedError("UNAUTHENTICATED", "Authentication credentials are required.");
}

export async function authenticateRequest(
  request: Request,
  options: AuthenticateOptions = {},
  deps: AuthDependencies = {},
): Promise<AuthenticatedContext> {
  const env = deps.env ?? getServerEnv();
  const gateways = deps.gateways ?? createFirebaseServerGateways();
  const requireVerifiedEmail = options.requireVerifiedEmail ?? true;

  const credential = extractAuthCredential(request, env.AUTH_SESSION_COOKIE_NAME);
  const decoded =
    credential.method === "bearer"
      ? await gateways.auth.verifyIdToken(credential.value, true)
      : await gateways.auth.verifySessionCookie(credential.value, true);

  const authUser = await gateways.auth.getAuthUser(decoded.uid).catch((err) => {
    throw new UnauthorizedError(
      "INVALID_TOKEN",
      err instanceof Error ? "Unable to verify user identity." : "Unable to verify user identity.",
    );
  });

  if (authUser.disabled) {
    throw new ForbiddenError("ACCOUNT_SUSPENDED", "This account has been suspended.");
  }

  const profile = await gateways.users.getUserProfile(decoded.uid);
  if (!profile) {
    throw new UnauthorizedError(
      "UNAUTHENTICATED",
      "Account registration is incomplete. Please complete registration.",
    );
  }

  if (profile.status === "SUSPENDED") {
    throw new ForbiddenError("ACCOUNT_SUSPENDED", "This account has been suspended.");
  }

  const effectiveEmailVerified = Boolean(decoded.emailVerified || authUser.emailVerified);
  let activeProfile = profile;

  if (effectiveEmailVerified && !profile.emailVerified) {
    const updatedAt = new Date().toISOString();
    await gateways.users.updateUserProfile(profile.uid, {
      emailVerified: true,
      updatedAt,
    });
    activeProfile = {
      ...profile,
      emailVerified: true,
      updatedAt,
    };
  }

  if (requireVerifiedEmail && !effectiveEmailVerified) {
    throw new ForbiddenError(
      "EMAIL_NOT_VERIFIED",
      "Email verification is required before accessing this resource.",
    );
  }

  return {
    token: { ...decoded, emailVerified: effectiveEmailVerified },
    user: activeProfile,
    authMethod: credential.method,
  };
}
