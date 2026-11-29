"use client";

import React, { useState } from "react";
import Link from "next/link";
import { KeyRound } from "lucide-react";
import {
  mapFirebaseAuthClientError,
  sendClientPasswordReset,
} from "@/lib/adapters/firebase-client";
import { useAuth } from "@/components/auth/AuthProvider";
import { AlertBanner } from "@/components/ui/AlertBanner";

export function ForgotPasswordForm() {
  const { configError } = useAuth();
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    setErrorMessage(null);
    if (!email.trim()) {
      setErrorMessage("Please enter your email address.");
      return;
    }

    setIsSubmitting(true);
    try {
      await sendClientPasswordReset(email.trim());
      setSubmitted(true);
    } catch (err) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code: unknown }).code)
          : "";
      if (code === "auth/user-not-found") {
        setSubmitted(true);
      } else {
        setErrorMessage(mapFirebaseAuthClientError(err));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="forgot-heading"
      className="mx-auto max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg shadow-slate-900/5"
    >
      <div className="bg-gradient-to-r from-slate-950 via-indigo-950 to-indigo-900 px-6 py-5 text-white sm:px-8">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-cyan-300 uppercase">
          <KeyRound className="h-4 w-4" aria-hidden="true" />
          <span>Account Recovery</span>
        </div>
        <h1 id="forgot-heading" className="mt-1.5 text-2xl font-bold tracking-tight">
          Reset your password
        </h1>
        <p className="mt-1 text-sm text-slate-200">
          Enter your email to receive secure password reset instructions.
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
          {errorMessage ? <AlertBanner tone="error" message={errorMessage} /> : null}
          {submitted ? (
            <AlertBanner
              tone="success"
              title="Check your inbox"
              message="If an account matches that email, a password reset link has been sent."
            />
          ) : null}
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5" noValidate>
          <div>
            <label htmlFor="forgot-email" className="block text-sm font-semibold text-slate-800">
              Email address
            </label>
            <input
              id="forgot-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:bg-white"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-indigo-700 px-4 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? "Sending reset link..." : "Send password reset email"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Remembered your password?{" "}
          <Link href="/login" className="font-semibold text-indigo-700 hover:underline">
            Back to sign in
          </Link>
        </p>
      </div>
    </section>
  );
}
