import { z } from "zod";

const FORBIDDEN_PUBLIC_SECRET_FRAGMENTS = [
  "PRIVATE_KEY",
  "CLIENT_EMAIL",
  "SECRET",
  "GEMINI_API_KEY",
  "GOOGLE_APPLICATION_CREDENTIALS",
] as const;

export const publicEnvSchema = z.object({
  NEXT_PUBLIC_FIREBASE_API_KEY: z.string().min(1, "NEXT_PUBLIC_FIREBASE_API_KEY is required."),
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: z
    .string()
    .min(1, "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN is required."),
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: z
    .string()
    .min(1, "NEXT_PUBLIC_FIREBASE_PROJECT_ID is required."),
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: z
    .string()
    .min(1, "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET is required."),
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: z
    .string()
    .min(1, "NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID is required."),
  NEXT_PUBLIC_FIREBASE_APP_ID: z.string().min(1, "NEXT_PUBLIC_FIREBASE_APP_ID is required."),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_BASE_URL: z.string().url().default("http://localhost:3000"),
  FIREBASE_PROJECT_ID: z.string().min(1, "FIREBASE_PROJECT_ID is required."),
  FIREBASE_CLIENT_EMAIL: z
    .string()
    .email("FIREBASE_CLIENT_EMAIL must be a valid service account email."),
  FIREBASE_PRIVATE_KEY: z
    .string()
    .min(1, "FIREBASE_PRIVATE_KEY is required.")
    .transform((val) => val.replace(/\\n/g, "\n")),
  FIREBASE_STORAGE_BUCKET: z.string().min(1).optional(),
  AUTH_SESSION_COOKIE_NAME: z
    .string()
    .regex(/^[a-zA-Z0-9_-]+$/)
    .default("offertrust_session"),
  AUTH_SESSION_MAX_AGE_SECONDS: z.coerce
    .number()
    .int()
    .min(300)
    .max(1209600) // Firebase max session cookie duration is 14 days
    .default(432000),
  ALLOWED_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((val) =>
      val
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function assertNoExposedServerSecrets(env: Record<string, string | undefined>): void {
  for (const key of Object.keys(env)) {
    if (!key.startsWith("NEXT_PUBLIC_")) {
      continue;
    }
    const upperKey = key.toUpperCase();
    for (const fragment of FORBIDDEN_PUBLIC_SECRET_FRAGMENTS) {
      if (upperKey.includes(fragment) && env[key]) {
        throw new Error(
          `Security violation: Secret-like environment variable "${key}" must never be prefixed with NEXT_PUBLIC_.`,
        );
      }
    }
  }
}

export function parsePublicEnv(raw: Record<string, string | undefined>): PublicEnv {
  assertNoExposedServerSecrets(raw);
  const parsed = publicEnvSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid public environment configuration: ${details}`);
  }
  return parsed.data;
}

export function parseServerEnv(raw: Record<string, string | undefined>): ServerEnv {
  assertNoExposedServerSecrets(raw);
  const parsed = serverEnvSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid server environment configuration: ${details}`);
  }
  return parsed.data;
}

let cachedPublicEnv: PublicEnv | null = null;
let cachedServerEnv: ServerEnv | null = null;
let runtimePublicEnv: PublicEnv | null = null;

export function isPlaceholderEnvValue(value: string | undefined): boolean {
  if (!value) {
    return true;
  }
  const normalized = value.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  return (
    normalized.startsWith("your_") ||
    normalized.startsWith("your-") ||
    normalized.includes("replace_with_real") ||
    normalized.includes("firebase-adminsdk-xxxxx@") ||
    normalized.includes("000000000000")
  );
}

export function setRuntimePublicEnv(raw: Record<string, string | undefined>): PublicEnv {
  const parsed = parsePublicEnv(raw);
  runtimePublicEnv = parsed;
  cachedPublicEnv = parsed;
  return parsed;
}

/**
 * Static property reads ensure Next.js inlines NEXT_PUBLIC_* into client bundles safely.
 * Falls back to runtime-injected public config when loaded via /api/auth/client-config.
 */
export function getPublicEnv(): PublicEnv {
  if (cachedPublicEnv) {
    return cachedPublicEnv;
  }
  if (runtimePublicEnv) {
    cachedPublicEnv = runtimePublicEnv;
    return cachedPublicEnv;
  }
  cachedPublicEnv = parsePublicEnv({
    NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    NEXT_PUBLIC_FIREBASE_APP_ID: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  });
  return cachedPublicEnv;
}

export function inspectFirebaseConfigurationStatus(
  rawEnv: Record<string, string | undefined> = process.env,
): {
  clientConfig: PublicEnv | null;
  clientConfigured: boolean;
  serverConfigured: boolean;
  missingClientKeys: string[];
  missingServerKeys: string[];
} {
  assertNoExposedServerSecrets(rawEnv);

  const clientKeys = [
    "NEXT_PUBLIC_FIREBASE_API_KEY",
    "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
    "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
    "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET",
    "NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID",
    "NEXT_PUBLIC_FIREBASE_APP_ID",
  ] as const;

  const missingClientKeys = clientKeys.filter((key) => isPlaceholderEnvValue(rawEnv[key]));
  let clientConfig: PublicEnv | null = null;
  if (missingClientKeys.length === 0) {
    try {
      clientConfig = parsePublicEnv({
        NEXT_PUBLIC_FIREBASE_API_KEY: rawEnv.NEXT_PUBLIC_FIREBASE_API_KEY,
        NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: rawEnv.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
        NEXT_PUBLIC_FIREBASE_PROJECT_ID: rawEnv.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
        NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: rawEnv.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
        NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: rawEnv.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
        NEXT_PUBLIC_FIREBASE_APP_ID: rawEnv.NEXT_PUBLIC_FIREBASE_APP_ID,
      });
    } catch {
      clientConfig = null;
    }
  }

  const serverKeys = [
    "FIREBASE_PROJECT_ID",
    "FIREBASE_CLIENT_EMAIL",
    "FIREBASE_PRIVATE_KEY",
  ] as const;
  const missingServerKeys = serverKeys.filter((key) => isPlaceholderEnvValue(rawEnv[key]));
  let serverConfigured = false;
  if (missingServerKeys.length === 0) {
    try {
      parseServerEnv(rawEnv);
      serverConfigured = true;
    } catch {
      serverConfigured = false;
    }
  }

  return {
    clientConfig,
    clientConfigured: clientConfig !== null,
    serverConfigured,
    missingClientKeys: [...missingClientKeys],
    missingServerKeys: [...missingServerKeys],
  };
}

export function getServerEnv(): ServerEnv {
  if (typeof window !== "undefined") {
    throw new Error("Security violation: getServerEnv() cannot be executed in a browser context.");
  }
  if (cachedServerEnv) {
    return cachedServerEnv;
  }
  cachedServerEnv = parseServerEnv(process.env as Record<string, string | undefined>);
  return cachedServerEnv;
}

export function resetEnvCacheForTesting(): void {
  cachedPublicEnv = null;
  cachedServerEnv = null;
  runtimePublicEnv = null;
}

export interface AiServerEnv {
  GEMINI_API_KEY: string | null;
  GEMINI_MODEL: string;
  GOOGLE_CLOUD_PROJECT: string | null;
}

export function getAiServerEnv(): AiServerEnv {
  if (typeof window !== "undefined") {
    throw new Error(
      "Security violation: getAiServerEnv() cannot be executed in a browser context.",
    );
  }
  assertNoExposedServerSecrets(process.env as Record<string, string | undefined>);
  return {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY?.trim() || null,
    GEMINI_MODEL: process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash",
    GOOGLE_CLOUD_PROJECT:
      process.env.GOOGLE_CLOUD_PROJECT?.trim() || process.env.FIREBASE_PROJECT_ID?.trim() || null,
  };
}
