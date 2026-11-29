"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { KeyRound } from "lucide-react";
import {
  confirmClientPasswordReset,
  mapFirebaseAuthClientError,
  verifyClientResetCode,
} from "@/lib/adapters/firebase-client";
import { useAuth } from "@/components/auth/AuthProvider";
import { AlertBanner } from "@/components/ui/AlertBanner";

export function ResetPasswordForm() {
  const { configError } = useAuth();
  const searchParams = useSearchParams();
  const oobCode = searchParams.get("oobCode") ?? "";

  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);
  const [validatedCode, setValidatedCode] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isValidatingCode = Boolean(oobCode) && validatedCode !== oobCode && !errorMessage;
  const effectiveError = !oobCode
    ? "Missing password reset token. Open the full link from your email."
    : errorMessage;

  useEffect(() => {
    let active = true;
    if (!oobCode) {
      return () => {
        active = false;
      };
    }

    verifyClientResetCode(oobCode)
      .then((email) => {
        if (active) {
          setVerifiedEmail(email);
          setValidatedCode(oobCode);
        }
      })
      .catch((err) => {
        if (active) {
          setErrorMessage(mapFirebaseAuthClientError(err));
          setValidatedCode(oobCode);
        }
      });

    return () => {
      active = false;
    };
  }, [oobCode]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting || !oobCode) {
      return;
    }

    setErrorMessage(null);
    if (password.length < 8) {
      setErrorMessage("New password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    try {
      await confirmClientPasswordReset(oobCode, password);
      setSuccessMessage("Your password has been updated. You may now sign in.");
      setPassword("");
      setConfirmPassword("");
    } catch (err) {
      setErrorMessage(mapFirebaseAuthClientError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="reset-heading"
      className="mx-auto max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg shadow-slate-900/5"
    >
      <div className="bg-gradient-to-r from-slate-950 via-indigo-950 to-indigo-900 px-6 py-5 text-white sm:px-8">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-cyan-300 uppercase">
          <KeyRound className="h-4 w-4" aria-hidden="true" />
          <span>Password Update</span>
        </div>
        <h1 id="reset-heading" className="mt-1.5 text-2xl font-bold tracking-tight">
          Choose a new password
        </h1>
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
          {isValidatingCode ? (
            <AlertBanner tone="info" message="Validating your password reset link..." />
          ) : null}
          {verifiedEmail ? (
            <AlertBanner tone="info" message={`Resetting password for ${verifiedEmail}`} />
          ) : null}
          {effectiveError ? <AlertBanner tone="error" message={effectiveError} /> : null}
          {successMessage ? <AlertBanner tone="success" message={successMessage} /> : null}
        </div>

        {!isValidatingCode && verifiedEmail && !successMessage ? (
          <form onSubmit={handleSubmit} className="mt-5 space-y-5" noValidate>
            <div>
              <label
                htmlFor="reset-password"
                className="block text-sm font-semibold text-slate-800"
              >
                New password
              </label>
              <input
                id="reset-password"
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:bg-white"
              />
            </div>

            <div>
              <label
                htmlFor="reset-confirm-password"
                className="block text-sm font-semibold text-slate-800"
              >
                Confirm new password
              </label>
              <input
                id="reset-confirm-password"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:bg-white"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full rounded-xl bg-indigo-700 px-4 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? "Updating password..." : "Update password"}
            </button>
          </form>
        ) : null}

        <p className="mt-6 text-center text-sm text-slate-600">
          <Link href="/login" className="font-semibold text-indigo-700 hover:underline">
            Return to sign in
          </Link>
        </p>
      </div>
    </section>
  );
}
