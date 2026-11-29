import { describe, expect, it } from "vitest";
import { ZodError, z } from "zod";
import { mapFirebaseAuthClientError } from "@/lib/adapters/firebase-client";
import { mapFirebaseAdminTokenError } from "@/lib/adapters/firebase-admin";
import { assertTrustedOrigin } from "@/lib/auth/csrf";
import {
  assertNoExposedServerSecrets,
  getPublicEnv,
  inspectFirebaseConfigurationStatus,
  isPlaceholderEnvValue,
  parsePublicEnv,
  parseServerEnv,
  resetEnvCacheForTesting,
  setRuntimePublicEnv,
} from "@/lib/env";
import { ForbiddenError, toErrorResponse } from "@/lib/errors";
import { SlidingWindowRateLimiter } from "@/lib/rate-limit";

describe("Environment & Secret Protection", () => {
  it("validates public env and rejects missing fields", () => {
    expect(() =>
      parsePublicEnv({
        NEXT_PUBLIC_FIREBASE_API_KEY: "",
      }),
    ).toThrow(/Invalid public environment configuration/);

    const valid = parsePublicEnv({
      NEXT_PUBLIC_FIREBASE_API_KEY: "api-key",
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "demo.firebaseapp.com",
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo",
      NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "demo.firebasestorage.app",
      NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "12345",
      NEXT_PUBLIC_FIREBASE_APP_ID: "1:12345:web:abc",
    });
    expect(valid.NEXT_PUBLIC_FIREBASE_PROJECT_ID).toBe("demo");
  });

  it("blocks secret-named variables from being prefixed with NEXT_PUBLIC_", () => {
    expect(() =>
      assertNoExposedServerSecrets({
        NEXT_PUBLIC_FIREBASE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----",
      }),
    ).toThrow(/Security violation/);

    expect(() =>
      assertNoExposedServerSecrets({
        NEXT_PUBLIC_GEMINI_API_KEY: "AIzaSecret",
      }),
    ).toThrow(/Security violation/);
  });

  it("normalizes escaped newlines in FIREBASE_PRIVATE_KEY", () => {
    const parsed = parseServerEnv({
      FIREBASE_PROJECT_ID: "demo",
      FIREBASE_CLIENT_EMAIL: "admin@demo.iam.gserviceaccount.com",
      FIREBASE_PRIVATE_KEY: "line1\\nline2",
    });
    expect(parsed.FIREBASE_PRIVATE_KEY).toBe("line1\nline2");
    expect(parsed.ALLOWED_ORIGINS).toEqual(["http://localhost:3000"]);
  });
});

describe("Security Primitives", () => {
  it("enforces sliding-window rate limits", () => {
    const limiter = new SlidingWindowRateLimiter();
    const rule = { maxRequests: 2, windowMs: 10_000 };

    expect(limiter.check("auth:1.2.3.4", rule, 1000).allowed).toBe(true);
    expect(limiter.check("auth:1.2.3.4", rule, 2000).allowed).toBe(true);
    const blocked = limiter.check("auth:1.2.3.4", rule, 3000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(8);
    expect(limiter.check("auth:1.2.3.4", rule, 12_000).allowed).toBe(true);
  });

  it("rejects cross-origin and cross-site mutations", () => {
    const crossOriginReq = new Request("http://localhost:3000/api/auth/session", {
      method: "POST",
      headers: { origin: "https://attacker.example" },
    });
    expect(() =>
      assertTrustedOrigin(crossOriginReq, ["http://localhost:3000"], "offertrust_session"),
    ).toThrow(ForbiddenError);

    const crossSiteFetch = new Request("http://localhost:3000/api/auth/logout", {
      method: "POST",
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect(() =>
      assertTrustedOrigin(crossSiteFetch, ["http://localhost:3000"], "offertrust_session"),
    ).toThrow(ForbiddenError);
  });

  it("sanitizes unexpected errors without leaking stack traces or internals", async () => {
    const secretError = new Error("Firestore connection failed at /internal/secret/key.json");
    const response = toErrorResponse(secretError);
    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("INTERNAL_ERROR");
    expect(body.error.message).not.toContain("/internal/secret");
  });

  it("maps Zod validation errors to 400 VALIDATION_ERROR", async () => {
    const parsed = z.object({ name: z.string().min(3) }).safeParse({ name: "a" });
    expect(parsed.success).toBe(false);
    const response = toErrorResponse(parsed.error as ZodError);
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string; issues: unknown[] } };
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.issues.length).toBe(1);
  });

  it("maps Firebase client and admin auth errors safely", () => {
    expect(mapFirebaseAuthClientError({ code: "auth/invalid-credential" })).toBe(
      "Invalid email or password.",
    );
    expect(mapFirebaseAuthClientError({ code: "auth/operation-not-allowed" })).toMatch(
      /disabled in Firebase/i,
    );
    expect(
      mapFirebaseAuthClientError(
        new Error("Invalid public environment configuration: NEXT_PUBLIC_FIREBASE_API_KEY"),
      ),
    ).toMatch(/Invalid public environment configuration/);
    expect(mapFirebaseAdminTokenError({ code: "auth/id-token-expired" }).code).toBe(
      "SESSION_EXPIRED",
    );
    expect(mapFirebaseAdminTokenError({ code: "auth/user-disabled" }).code).toBe(
      "ACCOUNT_SUSPENDED",
    );
  });

  it("detects placeholder .env.example keys and supports runtime public config without leaking server secrets", () => {
    resetEnvCacheForTesting();
    expect(isPlaceholderEnvValue("your_firebase_web_api_key")).toBe(true);
    expect(isPlaceholderEnvValue("REPLACE_WITH_REAL_PRIVATE_KEY")).toBe(true);
    expect(isPlaceholderEnvValue("AIzaSyRealWebKey123")).toBe(false);

    const incomplete = inspectFirebaseConfigurationStatus({
      NEXT_PUBLIC_FIREBASE_API_KEY: "your_firebase_web_api_key",
      FIREBASE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\nREPLACE_WITH_REAL_PRIVATE_KEY",
    });
    expect(incomplete.clientConfigured).toBe(false);
    expect(incomplete.serverConfigured).toBe(false);
    expect(incomplete.clientConfig).toBeNull();
    expect(incomplete.missingClientKeys).toContain("NEXT_PUBLIC_FIREBASE_API_KEY");
    expect(incomplete.missingServerKeys).toContain("FIREBASE_PRIVATE_KEY");

    const configured = inspectFirebaseConfigurationStatus({
      NEXT_PUBLIC_FIREBASE_API_KEY: "AIzaSyDemoRealKey",
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "offertrust.firebaseapp.com",
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: "offertrust",
      NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "offertrust.firebasestorage.app",
      NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "987654321",
      NEXT_PUBLIC_FIREBASE_APP_ID: "1:987654321:web:abcdef",
      FIREBASE_PROJECT_ID: "offertrust",
      FIREBASE_CLIENT_EMAIL: "firebase-adminsdk@offertrust.iam.gserviceaccount.com",
      FIREBASE_PRIVATE_KEY: "line1\\nline2",
    });
    expect(configured.clientConfigured).toBe(true);
    expect(configured.serverConfigured).toBe(true);
    expect(configured.clientConfig?.NEXT_PUBLIC_FIREBASE_PROJECT_ID).toBe("offertrust");

    setRuntimePublicEnv(configured.clientConfig as unknown as Record<string, string | undefined>);
    expect(getPublicEnv().NEXT_PUBLIC_FIREBASE_API_KEY).toBe("AIzaSyDemoRealKey");
    resetEnvCacheForTesting();
  });
});
