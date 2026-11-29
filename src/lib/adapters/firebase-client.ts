"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  getAuth,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  verifyPasswordResetCode,
  type Auth,
  type User,
} from "firebase/auth";
import {
  getPublicEnv,
  isPlaceholderEnvValue,
  setRuntimePublicEnv,
  type PublicEnv,
} from "@/lib/env";

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedConfigStatus: {
  clientConfigured: boolean;
  serverConfigured: boolean;
  configIssue: string | null;
} | null = null;

export interface ClientConfigStatus {
  clientConfigured: boolean;
  serverConfigured: boolean;
  configIssue: string | null;
}

export async function ensureFirebaseClientConfig(): Promise<ClientConfigStatus> {
  if (cachedConfigStatus?.clientConfigured && cachedConfigStatus.serverConfigured) {
    return cachedConfigStatus;
  }

  let hasStaticClient = false;
  try {
    const pub = getPublicEnv();
    hasStaticClient =
      !isPlaceholderEnvValue(pub.NEXT_PUBLIC_FIREBASE_API_KEY) &&
      !isPlaceholderEnvValue(pub.NEXT_PUBLIC_FIREBASE_PROJECT_ID);
  } catch {
    hasStaticClient = false;
  }

  try {
    const res = await fetch("/api/auth/client-config", {
      method: "GET",
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as {
        clientConfigured?: boolean;
        serverConfigured?: boolean;
        clientConfig?: PublicEnv | null;
        message?: string | null;
      };
      if (data.clientConfig && data.clientConfigured) {
        setRuntimePublicEnv(data.clientConfig as unknown as Record<string, string | undefined>);
        hasStaticClient = true;
      }
      const status: ClientConfigStatus = {
        clientConfigured: Boolean(hasStaticClient && data.clientConfigured !== false),
        serverConfigured: Boolean(data.serverConfigured),
        configIssue: data.message ?? null,
      };
      cachedConfigStatus = status;
      return status;
    }
  } catch {
    // Offline or mocked browser test fallback
  }

  const fallback: ClientConfigStatus = {
    clientConfigured: hasStaticClient,
    serverConfigured: hasStaticClient,
    configIssue: hasStaticClient
      ? null
      : "Firebase Client & Admin configuration is missing in .env.local. Copy .env.example to .env.local, add your Firebase project credentials, and restart the server.",
  };
  cachedConfigStatus = fallback;
  return fallback;
}

export function getFirebaseClientApp(): FirebaseApp {
  if (cachedApp) {
    return cachedApp;
  }
  const env = getPublicEnv();
  if (
    isPlaceholderEnvValue(env.NEXT_PUBLIC_FIREBASE_API_KEY) ||
    isPlaceholderEnvValue(env.NEXT_PUBLIC_FIREBASE_PROJECT_ID)
  ) {
    throw new Error(
      "Firebase Client configuration contains placeholder values. Update .env.local with real Firebase project credentials.",
    );
  }
  const config = {
    apiKey: env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.NEXT_PUBLIC_FIREBASE_APP_ID,
  };
  cachedApp = getApps().length > 0 ? getApp() : initializeApp(config);
  return cachedApp;
}

export function getFirebaseClientAuth(): Auth {
  if (cachedAuth) {
    return cachedAuth;
  }
  cachedAuth = getAuth(getFirebaseClientApp());
  return cachedAuth;
}

export async function signUpWithFirebaseEmail(
  email: string,
  password: string,
  displayName: string,
): Promise<{ user: User; idToken: string; verificationEmailSent: boolean }> {
  const status = await ensureFirebaseClientConfig();
  if (!status.clientConfigured || !status.serverConfigured) {
    throw new Error(
      status.configIssue ??
        "Firebase configuration (.env.local) is incomplete. Configure both Client and Admin SDK variables before registering.",
    );
  }

  const auth = getFirebaseClientAuth();
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(credential.user, { displayName });

  let verificationEmailSent = false;
  try {
    await sendEmailVerification(credential.user);
    verificationEmailSent = true;
  } catch {
    verificationEmailSent = false;
  }

  const idToken = await credential.user.getIdToken(true);
  return { user: credential.user, idToken, verificationEmailSent };
}

export async function rollbackFirebaseSignupUser(user: User | null): Promise<void> {
  if (!user) {
    return;
  }
  try {
    await user.delete();
  } catch {
    try {
      await signOut(getFirebaseClientAuth());
    } catch {
      // Ignore cleanup failures
    }
  }
}

async function assertConfiguredForAuth(): Promise<Auth> {
  const status = await ensureFirebaseClientConfig();
  if (!status.clientConfigured) {
    throw new Error(
      status.configIssue ??
        "Firebase configuration (.env.local) is missing or contains placeholders.",
    );
  }
  return getFirebaseClientAuth();
}

export async function signInWithFirebaseEmail(
  email: string,
  password: string,
): Promise<{ user: User; idToken: string }> {
  const status = await ensureFirebaseClientConfig();
  if (!status.clientConfigured || !status.serverConfigured) {
    throw new Error(
      status.configIssue ??
        "Firebase configuration (.env.local) is incomplete. Configure both Client and Admin SDK variables.",
    );
  }
  const auth = getFirebaseClientAuth();
  const credential = await signInWithEmailAndPassword(auth, email, password);
  const idToken = await credential.user.getIdToken(true);
  return { user: credential.user, idToken };
}

export async function sendClientVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function sendClientPasswordReset(email: string): Promise<void> {
  const auth = await assertConfiguredForAuth();
  await sendPasswordResetEmail(auth, email);
}

export async function verifyClientResetCode(oobCode: string): Promise<string> {
  const auth = await assertConfiguredForAuth();
  return verifyPasswordResetCode(auth, oobCode);
}

export async function confirmClientPasswordReset(
  oobCode: string,
  newPassword: string,
): Promise<void> {
  const auth = await assertConfiguredForAuth();
  await confirmPasswordReset(auth, oobCode, newPassword);
}

export async function signOutFirebaseClient(): Promise<void> {
  const auth = getFirebaseClientAuth();
  await signOut(auth);
}

export function mapFirebaseAuthClientError(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String((error as { code: unknown }).code);
    switch (code) {
      case "auth/email-already-in-use":
        return "An account with this email already exists.";
      case "auth/invalid-email":
        return "Please enter a valid email address.";
      case "auth/invalid-credential":
      case "auth/wrong-password":
      case "auth/user-not-found":
        return "Invalid email or password.";
      case "auth/user-disabled":
        return "This account has been suspended. Contact support for assistance.";
      case "auth/operation-not-allowed":
        return "Email/Password sign-in is disabled in Firebase Authentication settings.";
      case "auth/invalid-api-key":
      case "auth/api-key-not-valid.-please-pass-a-valid-api-key.":
        return "Invalid Firebase Web API key. Check NEXT_PUBLIC_FIREBASE_API_KEY in .env.local.";
      case "auth/unauthorized-domain":
        return "This domain is not authorized in Firebase Authentication Authorized Domains.";
      case "auth/too-many-requests":
        return "Too many failed attempts. Please wait before trying again.";
      case "auth/weak-password":
        return "Password does not meet security strength requirements.";
      case "auth/expired-action-code":
        return "This reset link has expired. Please request a new password reset.";
      case "auth/invalid-action-code":
        return "This reset link is invalid or has already been used.";
      case "auth/network-request-failed":
        return "Network error communicating with authentication service.";
      default:
        return "Authentication request failed. Please check your details and try again.";
    }
  }
  if (error instanceof Error) {
    const msg = error.message;
    if (
      msg.includes("Firebase") ||
      msg.includes("Invalid public environment configuration") ||
      msg.includes(".env.local")
    ) {
      return msg;
    }
  }
  return "Authentication request failed.";
}
