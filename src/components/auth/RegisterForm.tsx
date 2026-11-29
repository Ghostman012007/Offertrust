"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Building2, ShieldCheck, UserCheck } from "lucide-react";
import {
  mapFirebaseAuthClientError,
  rollbackFirebaseSignupUser,
  signUpWithFirebaseEmail,
} from "@/lib/adapters/firebase-client";
import type { User } from "firebase/auth";
import { useAuth } from "@/components/auth/AuthProvider";
import { AlertBanner } from "@/components/ui/AlertBanner";
import type { SelfAssignableRole } from "@/types/user";

export function RegisterForm() {
  const { configError } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [role, setRole] = useState<SelfAssignableRole>("CANDIDATE");
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2) {
      setErrorMessage("Full name must be at least 2 characters.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage("Please enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setErrorMessage("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    let createdFirebaseUser: User | null = null;
    try {
      const { user, idToken, verificationEmailSent } = await signUpWithFirebaseEmail(
        trimmedEmail,
        password,
        trimmedName,
      );
      createdFirebaseUser = user;

      const response = await fetch("/api/auth/register", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          name: trimmedName,
          role,
        }),
      });

      const payload = (await response.json().catch(() => null)) as {
        error?: { code?: string; message?: string };
      } | null;

      if (!response.ok) {
        await rollbackFirebaseSignupUser(createdFirebaseUser);
        createdFirebaseUser = null;
        setErrorMessage(
          payload?.error?.message ??
            `Unable to complete server registration (HTTP ${response.status}). Please verify server configuration and try again.`,
        );
        return;
      }

      const verificationNote = verificationEmailSent
        ? "Check your inbox to verify your email address before signing in."
        : "Your account was created, though the verification email could not be sent right away. Sign in to resend your verification email.";

      setSuccessMessage(
        role === "HR"
          ? `HR account created with restricted initial access. ${verificationNote} After verifying, await a Company Admin invitation.`
          : `Candidate account created. ${verificationNote}`,
      );
      setPassword("");
      setConfirmPassword("");
    } catch (err) {
      if (createdFirebaseUser) {
        await rollbackFirebaseSignupUser(createdFirebaseUser);
      }
      setErrorMessage(mapFirebaseAuthClientError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="register-heading"
      className="mx-auto max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg shadow-slate-900/5"
    >
      <div className="bg-gradient-to-r from-slate-950 via-indigo-950 to-indigo-900 px-6 py-5 text-white sm:px-8">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-cyan-300 uppercase">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          <span>OfferTrust Onboarding</span>
        </div>
        <h1 id="register-heading" className="mt-1.5 text-2xl font-bold tracking-tight">
          Create your OfferTrust account
        </h1>
        <p className="mt-1 text-sm text-slate-200">
          Register as a Candidate or HR Professional. Admin roles are provisioned exclusively by
          verified platform administrators.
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
          {errorMessage ? (
            <AlertBanner tone="error" title="Registration failed" message={errorMessage} />
          ) : null}
          {successMessage ? (
            <AlertBanner tone="success" title="Verify your email" message={successMessage} />
          ) : null}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-5" noValidate>
          <div>
            <label htmlFor="register-name" className="block text-sm font-semibold text-slate-800">
              Full name
            </label>
            <input
              id="register-name"
              name="name"
              type="text"
              autoComplete="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:bg-white"
            />
          </div>

          <div>
            <label htmlFor="register-email" className="block text-sm font-semibold text-slate-800">
              Work or personal email
            </label>
            <input
              id="register-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:bg-white"
            />
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-slate-800">Account type</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <label
                htmlFor="role-candidate"
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm transition-all ${
                  role === "CANDIDATE"
                    ? "border-indigo-700 bg-indigo-50/90 text-slate-900 ring-2 ring-indigo-600/20"
                    : "border-slate-300 bg-white text-slate-800 hover:border-slate-400"
                }`}
              >
                <input
                  id="role-candidate"
                  name="role"
                  type="radio"
                  value="CANDIDATE"
                  checked={role === "CANDIDATE"}
                  onChange={() => setRole("CANDIDATE")}
                  className="mt-1 accent-indigo-700"
                />
                <span>
                  <span className="flex items-center gap-1.5 font-semibold">
                    <UserCheck className="h-4 w-4 text-indigo-700" aria-hidden="true" />
                    Candidate
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-600">
                    Verify offers &amp; control HR consent
                  </span>
                </span>
              </label>

              <label
                htmlFor="role-hr"
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm transition-all ${
                  role === "HR"
                    ? "border-indigo-700 bg-indigo-50/90 text-slate-900 ring-2 ring-indigo-600/20"
                    : "border-slate-300 bg-white text-slate-800 hover:border-slate-400"
                }`}
              >
                <input
                  id="role-hr"
                  name="role"
                  type="radio"
                  value="HR"
                  checked={role === "HR"}
                  onChange={() => setRole("HR")}
                  className="mt-1 accent-indigo-700"
                />
                <span>
                  <span className="flex items-center gap-1.5 font-semibold">
                    <Building2 className="h-4 w-4 text-indigo-700" aria-hidden="true" />
                    HR Professional
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-600">
                    Restricted until invited by a verified company
                  </span>
                </span>
              </label>
            </div>
          </fieldset>

          <div>
            <div className="flex items-center justify-between">
              <label
                htmlFor="register-password"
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
              id="register-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby="register-password-hint"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:bg-white"
            />
            <p id="register-password-hint" className="mt-1 text-xs text-slate-600">
              Use at least 8 characters.
            </p>
          </div>

          <div>
            <label
              htmlFor="register-confirm-password"
              className="block text-sm font-semibold text-slate-800"
            >
              Confirm password
            </label>
            <input
              id="register-confirm-password"
              name="confirmPassword"
              type={showPassword ? "text" : "password"}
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
            {isSubmitting ? "Creating account..." : "Create account"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Already registered?{" "}
          <Link href="/login" className="font-semibold text-indigo-700 hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </section>
  );
}
