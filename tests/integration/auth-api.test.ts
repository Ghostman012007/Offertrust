import { beforeEach, describe, expect, it } from "vitest";
import {
  handleCreateSession,
  handleGetCurrentUser,
  handleLogout,
  handleRegister,
  handleUpdateCurrentUser,
} from "@/lib/auth/service";
import { SlidingWindowRateLimiter } from "@/lib/rate-limit";
import { InMemoryServerGateways, TEST_SERVER_ENV } from "../helpers/fake-server-gateways";

describe("Authentication & Account Security API Integration", () => {
  let gateways: InMemoryServerGateways;
  let limiter: SlidingWindowRateLimiter;

  beforeEach(() => {
    gateways = new InMemoryServerGateways();
    limiter = new SlidingWindowRateLimiter();
  });

  const deps = () => ({ gateways, env: TEST_SERVER_ENV, rateLimiter: limiter });

  it("allows Candidate registration with server-controlled defaults", async () => {
    gateways.seedAuthUser({
      uid: "cand-1",
      email: "Alice@Example.com",
      emailVerified: false,
      disabled: false,
    });
    gateways.issueMockIdToken("tok-cand-1", {
      uid: "cand-1",
      email: "Alice@Example.com",
      emailVerified: false,
    });

    const req = new Request("http://localhost:3000/api/auth/register", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        authorization: "Bearer tok-cand-1",
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Alice Candidate", role: "CANDIDATE" }),
    });

    const res = await handleRegister(req, deps());
    expect(res.status).toBe(201);
    const data = (await res.json()) as { user: Record<string, unknown> };
    expect(data.user.role).toBe("CANDIDATE");
    expect(data.user.email).toBe("alice@example.com");
    expect(data.user.status).toBe("ACTIVE");
    expect(data.user.companyId).toBeNull();
    expect(data.user.membershipStatus).toBe("NONE");
    expect(gateways.customClaims.get("cand-1")).toEqual({
      role: "CANDIDATE",
      companyId: null,
      status: "ACTIVE",
    });
  });

  it("restricts HR registration initial privileges to unassigned company state", async () => {
    gateways.seedAuthUser({
      uid: "hr-1",
      email: "hr@acme.com",
      emailVerified: true,
      disabled: false,
    });
    gateways.issueMockIdToken("tok-hr-1", {
      uid: "hr-1",
      email: "hr@acme.com",
      emailVerified: true,
    });

    const req = new Request("http://localhost:3000/api/auth/register", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        authorization: "Bearer tok-hr-1",
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Bob Recruiter", role: "HR" }),
    });

    const res = await handleRegister(req, deps());
    expect(res.status).toBe(201);
    const data = (await res.json()) as { user: Record<string, unknown> };
    expect(data.user.role).toBe("HR");
    expect(data.user.companyId).toBeNull();
    expect(data.user.membershipStatus).toBe("UNASSIGNED");
  });

  it("rejects duplicate registration with 409 EMAIL_ALREADY_EXISTS", async () => {
    gateways.seedAuthUser({
      uid: "dup-1",
      email: "dup@example.com",
      emailVerified: true,
      disabled: false,
    });
    gateways.issueMockIdToken("tok-dup", {
      uid: "dup-1",
      email: "dup@example.com",
      emailVerified: true,
    });

    const makeReq = () =>
      new Request("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          authorization: "Bearer tok-dup",
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "Dup User", role: "CANDIDATE" }),
      });

    expect((await handleRegister(makeReq(), deps())).status).toBe(201);
    const second = await handleRegister(makeReq(), deps());
    expect(second.status).toBe(409);
    const body = (await second.json()) as { error: { code: string } };
    expect(body.error.code).toBe("EMAIL_ALREADY_EXISTS");
  });

  it("blocks privileged role self-assignment attempts and audits them", async () => {
    gateways.seedAuthUser({
      uid: "attacker-1",
      email: "attacker@example.com",
      emailVerified: true,
      disabled: false,
    });
    gateways.issueMockIdToken("tok-atk", {
      uid: "attacker-1",
      email: "attacker@example.com",
      emailVerified: true,
    });

    for (const attemptedRole of ["PLATFORM_ADMIN", "COMPANY_ADMIN"]) {
      const req = new Request("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          authorization: "Bearer tok-atk",
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "Mallory", role: attemptedRole }),
      });

      const res = await handleRegister(req, deps());
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe("ROLE_SELF_ASSIGNMENT_FORBIDDEN");
    }

    // Also block privileged field injection such as companyId or status
    const injectReq = new Request("http://localhost:3000/api/auth/register", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        authorization: "Bearer tok-atk",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Mallory",
        role: "HR",
        companyId: "verified-co-123",
      }),
    });
    const injectRes = await handleRegister(injectReq, deps());
    expect(injectRes.status).toBe(403);
    expect(gateways.auditEvents.some((e) => e.outcome === "DENIED")).toBe(true);
  });

  it("blocks login session creation and protected routes for unverified email", async () => {
    gateways.seedAuthUser({
      uid: "unv-1",
      email: "unverified@example.com",
      emailVerified: false,
      disabled: false,
    });
    gateways.issueMockIdToken("tok-unv", {
      uid: "unv-1",
      email: "unverified@example.com",
      emailVerified: false,
    });
    await gateways.users.createUserProfile({
      uid: "unv-1",
      name: "Unverified User",
      email: "unverified@example.com",
      status: "ACTIVE",
      emailVerified: false,
      role: "CANDIDATE",
      companyId: null,
      membershipStatus: "NONE",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const sessionRes = await handleCreateSession(
      new Request("http://localhost:3000/api/auth/session", {
        method: "POST",
        headers: { origin: "http://localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({ idToken: "tok-unv-padded-to-twenty-chars" }).replace(
          "tok-unv-padded-to-twenty-chars",
          "tok-unv",
        ),
      }),
      deps(),
    );
    // Notice schema enforces min 20 chars; let's issue a realistic >20 char token
    expect(sessionRes.status).toBe(400);

    gateways.issueMockIdToken("tok-unverified-valid-length-token", {
      uid: "unv-1",
      email: "unverified@example.com",
      emailVerified: false,
    });

    const unverifiedLogin = await handleCreateSession(
      new Request("http://localhost:3000/api/auth/session", {
        method: "POST",
        headers: { origin: "http://localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({ idToken: "tok-unverified-valid-length-token" }),
      }),
      deps(),
    );
    expect(unverifiedLogin.status).toBe(403);
    expect(((await unverifiedLogin.json()) as { error: { code: string } }).error.code).toBe(
      "EMAIL_NOT_VERIFIED",
    );
    expect(unverifiedLogin.headers.get("set-cookie")).toBeNull();

    const protectedRes = await handleGetCurrentUser(
      new Request("http://localhost:3000/api/auth/me", {
        headers: { authorization: "Bearer tok-unverified-valid-length-token" },
      }),
      deps(),
    );
    expect(protectedRes.status).toBe(403);
    expect(((await protectedRes.json()) as { error: { code: string } }).error.code).toBe(
      "EMAIL_NOT_VERIFIED",
    );
  });

  it("creates HttpOnly session cookie on verified login and authenticates protected routes", async () => {
    gateways.seedAuthUser({
      uid: "ver-1",
      email: "verified@example.com",
      emailVerified: true,
      disabled: false,
    });
    gateways.issueMockIdToken("tok-verified-user-token-0001", {
      uid: "ver-1",
      email: "verified@example.com",
      emailVerified: true,
    });
    await gateways.users.createUserProfile({
      uid: "ver-1",
      name: "Verified Candidate",
      email: "verified@example.com",
      status: "ACTIVE",
      emailVerified: false,
      role: "CANDIDATE",
      companyId: null,
      membershipStatus: "NONE",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const loginRes = await handleCreateSession(
      new Request("http://localhost:3000/api/auth/session", {
        method: "POST",
        headers: { origin: "http://localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({ idToken: "tok-verified-user-token-0001" }),
      }),
      deps(),
    );
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("offertrust_session=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");

    const cookiePair = setCookie.split(";")[0] ?? "";
    const meRes = await handleGetCurrentUser(
      new Request("http://localhost:3000/api/auth/me", {
        headers: { cookie: cookiePair },
      }),
      deps(),
    );
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as { user: { uid: string; emailVerified: boolean } };
    expect(meBody.user.uid).toBe("ver-1");
    expect(meBody.user.emailVerified).toBe(true);
  });

  it("rejects missing, invalid, and expired tokens/sessions", async () => {
    const missingRes = await handleGetCurrentUser(
      new Request("http://localhost:3000/api/auth/me"),
      deps(),
    );
    expect(missingRes.status).toBe(401);
    expect(((await missingRes.json()) as { error: { code: string } }).error.code).toBe(
      "UNAUTHENTICATED",
    );

    const invalidRes = await handleGetCurrentUser(
      new Request("http://localhost:3000/api/auth/me", {
        headers: { authorization: "Bearer fabricated-invalid-token" },
      }),
      deps(),
    );
    expect(invalidRes.status).toBe(401);
    expect(((await invalidRes.json()) as { error: { code: string } }).error.code).toBe(
      "INVALID_TOKEN",
    );

    gateways.issueMockSessionCookie("expired_cookie_1", {
      uid: "u1",
      email: "u1@example.com",
      emailVerified: true,
      expired: true,
    });
    const expiredRes = await handleGetCurrentUser(
      new Request("http://localhost:3000/api/auth/me", {
        headers: { cookie: "offertrust_session=expired_cookie_1" },
      }),
      deps(),
    );
    expect(expiredRes.status).toBe(401);
    expect(((await expiredRes.json()) as { error: { code: string } }).error.code).toBe(
      "SESSION_EXPIRED",
    );
  });

  it("blocks suspended accounts and clears session cookie", async () => {
    gateways.seedAuthUser({
      uid: "susp-1",
      email: "suspended@example.com",
      emailVerified: true,
      disabled: false,
    });
    gateways.issueMockSessionCookie("susp_cookie_1", {
      uid: "susp-1",
      email: "suspended@example.com",
      emailVerified: true,
    });
    await gateways.users.createUserProfile({
      uid: "susp-1",
      name: "Suspended User",
      email: "suspended@example.com",
      status: "SUSPENDED",
      emailVerified: true,
      role: "CANDIDATE",
      companyId: null,
      membershipStatus: "NONE",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const res = await handleGetCurrentUser(
      new Request("http://localhost:3000/api/auth/me", {
        headers: { cookie: "offertrust_session=susp_cookie_1" },
      }),
      deps(),
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("prevents role modification via PATCH /api/auth/me and enforces logout revocation", async () => {
    gateways.seedAuthUser({
      uid: "u-edit",
      email: "edit@example.com",
      emailVerified: true,
      disabled: false,
    });
    gateways.issueMockSessionCookie("edit_cookie", {
      uid: "u-edit",
      email: "edit@example.com",
      emailVerified: true,
    });
    await gateways.users.createUserProfile({
      uid: "u-edit",
      name: "Original Name",
      email: "edit@example.com",
      status: "ACTIVE",
      emailVerified: true,
      role: "CANDIDATE",
      companyId: null,
      membershipStatus: "NONE",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const escalateRes = await handleUpdateCurrentUser(
      new Request("http://localhost:3000/api/auth/me", {
        method: "PATCH",
        headers: {
          origin: "http://localhost:3000",
          cookie: "offertrust_session=edit_cookie",
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "Original Name", role: "PLATFORM_ADMIN" }),
      }),
      deps(),
    );
    expect(escalateRes.status).toBe(403);

    const validUpdate = await handleUpdateCurrentUser(
      new Request("http://localhost:3000/api/auth/me", {
        method: "PATCH",
        headers: {
          origin: "http://localhost:3000",
          cookie: "offertrust_session=edit_cookie",
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "Updated Name" }),
      }),
      deps(),
    );
    expect(validUpdate.status).toBe(200);

    const logoutRes = await handleLogout(
      new Request("http://localhost:3000/api/auth/logout", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          cookie: "offertrust_session=edit_cookie",
        },
      }),
      deps(),
    );
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(gateways.revokedUids.has("u-edit")).toBe(true);

    // Reusing old cookie after logout revocation fails with 401 SESSION_EXPIRED
    const postLogoutMe = await handleGetCurrentUser(
      new Request("http://localhost:3000/api/auth/me", {
        headers: { cookie: "offertrust_session=edit_cookie" },
      }),
      deps(),
    );
    expect(postLogoutMe.status).toBe(401);
    expect(((await postLogoutMe.json()) as { error: { code: string } }).error.code).toBe(
      "SESSION_EXPIRED",
    );
  });

  it("rate limits excessive authentication requests with 429", async () => {
    for (let i = 0; i < 15; i += 1) {
      await handleCreateSession(
        new Request("http://localhost:3000/api/auth/session", {
          method: "POST",
          headers: {
            origin: "http://localhost:3000",
            "x-forwarded-for": "203.0.113.5",
            "content-type": "application/json",
          },
          body: JSON.stringify({ idToken: "short" }),
        }),
        deps(),
      );
    }

    const limitedRes = await handleCreateSession(
      new Request("http://localhost:3000/api/auth/session", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "x-forwarded-for": "203.0.113.5",
          "content-type": "application/json",
        },
        body: JSON.stringify({ idToken: "short" }),
      }),
      deps(),
    );
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get("retry-after")).toBeTruthy();
  });

  it("blocks Firebase-disabled accounts even before Firestore sync and rejects CSRF origins", async () => {
    gateways.seedAuthUser({
      uid: "fb-disabled-1",
      email: "disabled@example.com",
      emailVerified: true,
      disabled: true,
    });
    gateways.issueMockIdToken("tok-disabled-valid-length-001", {
      uid: "fb-disabled-1",
      email: "disabled@example.com",
      emailVerified: true,
    });

    const disabledSessionRes = await handleCreateSession(
      new Request("http://localhost:3000/api/auth/session", {
        method: "POST",
        headers: { origin: "http://localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({ idToken: "tok-disabled-valid-length-001" }),
      }),
      deps(),
    );
    expect(disabledSessionRes.status).toBe(403);
    expect(((await disabledSessionRes.json()) as { error: { code: string } }).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );

    const csrfRes = await handleRegister(
      new Request("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: {
          origin: "https://evil.example",
          authorization: "Bearer tok-disabled-valid-length-001",
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "Evil", role: "CANDIDATE" }),
      }),
      deps(),
    );
    expect(csrfRes.status).toBe(403);
    expect(((await csrfRes.json()) as { error: { code: string } }).error.code).toBe(
      "CSRF_ORIGIN_MISMATCH",
    );
  });
});
