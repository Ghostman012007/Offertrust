"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { LockKeyhole } from "lucide-react";
import type { User } from "firebase/auth";
import {
  mapFirebaseAuthClientError,
  sendClientVerificationEmail,
  signInWithFirebaseEmail,
} from "@/lib/adapters/firebase-client";
import { useAuth } from "@/components/auth/AuthProvider";
import { AlertBanner } from "@/components/ui/AlertBanner";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshSession, configError } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [unverifiedUser, setUnverifiedUser] = useState<User | null>(null);

  const reason = searchParams.get("reason");
  const sessionBanner =
    reason === "session_expired"
      ? "Your session expired. Sign in again to continue."
      : reason === "unauthorized"
        ? "Sign in with a verified account to view that page."
        : null;

  const completeSessionExchange = async (idToken: string) => {
    const res = await fetch("/api/auth/session", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    });

    const payload = (await res.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
    } | null;

    if (!res.ok) {
      setErrorMessage(payload?.error?.message ?? "Unable to start authenticated session.");
      return false;
    }

    await refreshSession();
    router.push("/dashboard");
    return true;
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    setErrorMessage(null);
    setInfoMessage(null);
    setUnverifiedUser(null);

    if (!email.trim() || !password) {
      setErrorMessage("Email and password are required.");
      return;
    }

    setIsSubmitting(true);
    try {
      const { user, idToken } = await signInWithFirebaseEmail(email.trim(), password);
      if (!user.emailVerified) {
        setUnverifiedUser(user);
        setErrorMessage(
          "Your email address is not yet verified. Verify via the link in your inbox before signing in.",
        );
        return;
      }

      await completeSessionExchange(idToken);
    } catch (err) {
      setErrorMessage(mapFirebaseAuthClientError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!unverifiedUser || isResending) {
      return;
    }
    setIsResending(true);
    setErrorMessage(null);
    try {
      await sendClientVerificationEmail(unverifiedUser);
      setInfoMessage("Verification email sent. Check your inbox and click the verification link.");
    } catch (err) {
      setErrorMessage(mapFirebaseAuthClientError(err));
    } finally {
      setIsResending(false);
    }
  };

  const handleRefreshAfterVerify = async () => {
    if (!unverifiedUser || isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await unverifiedUser.reload();
      if (!unverifiedUser.emailVerified) {
        setErrorMessage(
          "Email still shows as unverified. Please click the verification link first.",
        );
        return;
      }
      const freshToken = await unverifiedUser.getIdToken(true);
      await completeSessionExchange(freshToken);
    } catch (err) {
      setErrorMessage(mapFirebaseAuthClientError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="login-heading"
      className="mx-auto max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg shadow-slate-900/5"
    >
      <div className="bg-gradient-to-r from-slate-950 via-indigo-950 to-indigo-900 px-6 py-5 text-white sm:px-8">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-cyan-300 uppercase">
          <LockKeyhole className="h-4 w-4" aria-hidden="true" />
          <span>Verified Session</span>
        </div>
        <h1 id="login-heading" className="mt-1.5 text-2xl font-bold tracking-tight">
          Sign in to OfferTrust
        </h1>
        <p className="mt-1 text-sm text-slate-200">
          Access your verification vault, consent controls, and audit trails.
        </p>
      </div>

      <div className="p-6 sm:p-8">
        <div className="space-y-3">
          {configError ? (
            <AlertBanner
              tone="warning"
              title="Firebase environment setup required"
              message={configError}
            />
          ) : null}
          {sessionBanner ? <AlertBanner tone="info" message={sessionBanner} /> : null}
          {infoMessage ? <AlertBanner tone="success" message={infoMessage} /> : null}
          {errorMessage ? (
            <AlertBanner tone="error" title="Sign-in issue" message={errorMessage} />
          ) : null}
        </div>

        {unverifiedUser ? (
          <div className="mt-4 flex flex-wrap gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5">
            <button
              type="button"
              disabled={isResending}
              onClick={handleResendVerification}
              className="rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-950 disabled:opacity-60"
            >
              {isResending ? "Sending..." : "Resend verification email"}
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleRefreshAfterVerify}
              className="rounded-lg border border-amber-900 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-60"
            >
              I have verified — continue
            </button>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-5 space-y-5" noValidate>
          <div>
            <label htmlFor="login-email" className="block text-sm font-semibold text-slate-800">
              Email address
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:bg-white"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label
                htmlFor="login-password"
                className="block text-sm font-semibold text-slate-800"
              >
                Password
              </label>
              <button
                type="button"
                aria-pressed={showPassword}
                onClick={() => setShowPassword((prev) => !prev)}
                className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 hover:underline"
              >
                {showPassword ? "Hide password" : "Show password"}
              </button>
            </div>
            <input
              id="login-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:bg-white"
            />
          </div>

          <div className="flex items-center justify-end">
            <Link
              href="/forgot-password"
              className="text-sm font-semibold text-indigo-700 hover:underline"
            >
              Forgot password?
            </Link>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-indigo-700 px-4 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Need an account?{" "}
          <Link href="/register" className="font-semibold text-indigo-700 hover:underline">
            Create account
          </Link>
        </p>
      </div>
    </section>
  );
}
