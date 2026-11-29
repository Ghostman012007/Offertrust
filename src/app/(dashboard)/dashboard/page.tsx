"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Building2, FileCheck2, ShieldCheck, UserCheck } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { AlertBanner } from "@/components/ui/AlertBanner";

export default function DashboardPage() {
  const {
    user,
    firebaseUser,
    isLoading,
    configError,
    authNotice,
    refreshSession,
    resendVerification,
  } = useAuth();

  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const effectiveDisplayName = nameDraft ?? user?.name ?? "";

  const handleProfileSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || isSaving) {
      return;
    }

    setSaveError(null);
    setSaveMessage(null);
    const trimmedName = effectiveDisplayName.trim();
    if (trimmedName.length < 2) {
      setSaveError("Name must be at least 2 characters.");
      return;
    }

    setIsSaving(true);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (firebaseUser) {
        headers.Authorization = `Bearer ${await firebaseUser.getIdToken()}`;
      }
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        credentials: "include",
        headers,
        body: JSON.stringify({ name: trimmedName }),
      });

      const payload = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;

      if (!res.ok) {
        setSaveError(payload?.error?.message ?? "Could not update profile.");
        return;
      }

      setNameDraft(null);
      await refreshSession();
      setSaveMessage("Profile name updated.");
    } catch {
      setSaveError("Network error while updating profile.");
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <section
        aria-busy="true"
        className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm"
      >
        <p role="status" aria-live="polite" className="text-sm font-medium text-slate-700">
          Verifying authenticated session...
        </p>
      </section>
    );
  }

  if (configError) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">Account Dashboard</h1>
        <AlertBanner tone="error" title="Configuration required" message={configError} />
      </section>
    );
  }

  if (!user) {
    return (
      <section
        aria-labelledby="unauth-heading"
        className="mx-auto max-w-xl space-y-5 rounded-2xl border border-slate-200 bg-white p-8 shadow-md"
      >
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
          <ShieldCheck className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 id="unauth-heading" className="text-2xl font-bold text-slate-900">
          Authentication required
        </h1>
        {authNotice ? <AlertBanner tone="error" message={authNotice} /> : null}
        <p className="text-sm text-slate-600">
          Sign in with an email-verified OfferTrust account to open your role-protected workspace.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/login?reason=unauthorized"
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-indigo-800"
          >
            Go to sign in
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          {firebaseUser && !firebaseUser.emailVerified ? (
            <button
              type="button"
              onClick={() => resendVerification()}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-100"
            >
              Resend verification email
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      <header className="rounded-2xl border border-indigo-900/30 bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 p-6 text-white shadow-lg sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wider text-cyan-300 uppercase">
              Verified Identity Workspace
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
              Welcome, {user.name}
            </h1>
            <p className="mt-1 text-sm text-slate-200">
              Identity, role permissions, and company membership are continuously enforced
              server-side.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            {user.role === "CANDIDATE" ? (
              <Link
                href="/offers"
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-cyan-300"
              >
                <FileCheck2 className="h-4 w-4" aria-hidden="true" />
                Open Offer Vault
              </Link>
            ) : null}
            {user.role === "HR" || user.role === "COMPANY_ADMIN" ? (
              <Link
                href="/company-verification"
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-cyan-300"
              >
                <Building2 className="h-4 w-4" aria-hidden="true" />
                Company Setup
              </Link>
            ) : null}
            {user.role === "PLATFORM_ADMIN" ? (
              <Link
                href="/admin"
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-cyan-300"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Platform Admin Queue
              </Link>
            ) : null}
          </div>
        </div>
      </header>

      {user.role === "HR" && user.membershipStatus === "UNASSIGNED" ? (
        <AlertBanner
          tone="info"
          title="Restricted HR privilege status"
          message="Your HR account has not yet joined a verified participating company. Offer consent requests and ground-truth access remain disabled until a Company Admin invites you."
        />
      ) : null}

      <section
        aria-labelledby="identity-card-heading"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
          <UserCheck className="h-5 w-5 text-indigo-700" aria-hidden="true" />
          <h2 id="identity-card-heading" className="text-lg font-bold text-slate-900">
            Verified Identity Summary
          </h2>
        </div>
        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-4">
            <dt className="text-xs font-semibold tracking-wide text-slate-600 uppercase">
              User ID
            </dt>
            <dd className="mt-1.5 font-mono text-xs text-slate-900">{user.uid}</dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-4">
            <dt className="text-xs font-semibold tracking-wide text-slate-600 uppercase">Email</dt>
            <dd className="mt-1.5 font-medium text-slate-900">{user.email}</dd>
          </div>
          <div className="rounded-xl bg-indigo-50/70 p-4">
            <dt className="text-xs font-semibold tracking-wide text-indigo-800 uppercase">Role</dt>
            <dd className="mt-1.5 font-bold text-indigo-950">{user.role}</dd>
          </div>
          <div className="rounded-xl bg-emerald-50/70 p-4">
            <dt className="text-xs font-semibold tracking-wide text-emerald-800 uppercase">
              Account status
            </dt>
            <dd className="mt-1.5 font-bold text-emerald-900">{user.status}</dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-4">
            <dt className="text-xs font-semibold tracking-wide text-slate-600 uppercase">
              Email verification
            </dt>
            <dd className="mt-1.5 font-semibold text-slate-900">
              {user.emailVerified ? "Verified" : "Unverified"}
            </dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-4">
            <dt className="text-xs font-semibold tracking-wide text-slate-600 uppercase">
              Company membership
            </dt>
            <dd className="mt-1.5 font-semibold text-slate-900">
              {user.companyId
                ? `${user.companyId} (${user.membershipStatus})`
                : user.membershipStatus}
            </dd>
          </div>
        </dl>
      </section>

      <section
        aria-labelledby="profile-settings-heading"
        className="max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <h2 id="profile-settings-heading" className="text-lg font-bold text-slate-900">
          Update Profile Details
        </h2>
        <p className="mt-1 text-xs text-slate-600">
          Only display name is user-editable. Role and company access cannot be self-modified.
        </p>

        <div className="mt-3 space-y-2">
          {saveError ? <AlertBanner tone="error" message={saveError} /> : null}
          {saveMessage ? <AlertBanner tone="success" message={saveMessage} /> : null}
        </div>

        <form onSubmit={handleProfileSave} className="mt-4 space-y-4">
          <div>
            <label htmlFor="profile-name" className="block text-sm font-semibold text-slate-800">
              Full name
            </label>
            <input
              id="profile-name"
              name="name"
              type="text"
              required
              value={effectiveDisplayName}
              onChange={(e) => setNameDraft(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:bg-white"
            />
          </div>
          <button
            type="submit"
            disabled={isSaving}
            className="rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-800 disabled:opacity-60"
          >
            {isSaving ? "Saving..." : "Save profile"}
          </button>
        </form>
      </section>
    </div>
  );
}
