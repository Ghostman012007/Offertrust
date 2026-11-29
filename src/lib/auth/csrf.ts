import { ForbiddenError } from "@/lib/errors";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Validates Origin/Referer strictly against configured ALLOWED_ORIGINS
 * to prevent Host-header spoofing and cross-site request forgery.
 */
export function assertTrustedOrigin(
  request: Request,
  allowedOrigins: readonly string[],
  sessionCookieName: string,
): void {
  if (!STATE_CHANGING_METHODS.has(request.method.toUpperCase())) {
    return;
  }

  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const secFetchSite = request.headers.get("sec-fetch-site");
  const cookieHeader = request.headers.get("cookie") ?? "";
  const hasSessionCookie = cookieHeader.includes(`${sessionCookieName}=`);

  if (secFetchSite === "cross-site") {
    throw new ForbiddenError("CSRF_ORIGIN_MISMATCH", "Cross-site state-changing request denied.");
  }

  const trustedSet = new Set(allowedOrigins.map((item) => item.toLowerCase()));

  if (origin) {
    if (!trustedSet.has(origin.toLowerCase())) {
      throw new ForbiddenError("CSRF_ORIGIN_MISMATCH", "Untrusted request origin.");
    }
    return;
  }

  if (referer) {
    try {
      const refOrigin = new URL(referer).origin.toLowerCase();
      if (!trustedSet.has(refOrigin)) {
        throw new ForbiddenError("CSRF_ORIGIN_MISMATCH", "Untrusted request referer.");
      }
      return;
    } catch (error) {
      if (error instanceof ForbiddenError) {
        throw error;
      }
      throw new ForbiddenError("CSRF_ORIGIN_MISMATCH", "Invalid referer header.");
    }
  }

  // Cookie-authenticated mutations from browsers must present Origin or Referer.
  // Bearer-only API requests without cookies are permitted when no browser origin is sent.
  const hasBearer = (request.headers.get("authorization") ?? "").startsWith("Bearer ");
  if (hasSessionCookie && !hasBearer) {
    throw new ForbiddenError(
      "CSRF_ORIGIN_MISMATCH",
      "Missing Origin header on cookie-authenticated mutation.",
    );
  }
}
