"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Building2, CheckCircle2, TicketCheck } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { AlertBanner } from "@/components/ui/AlertBanner";
import type { CompanyRecord } from "@/types/company";

export function CompanyVerificationPanel() {
  const { user, firebaseUser, refreshSession } = useAuth();
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [officialWebsite, setOfficialWebsite] = useState("");
  const [officialDomain, setOfficialDomain] = useState("");
  const [registrationId, setRegistrationId] = useState("");
  const [supportingDetails, setSupportingDetails] = useState("");
  const [inviteToken, setInviteToken] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const authHeaders = useCallback(async () => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (firebaseUser) {
      headers.Authorization = `Bearer ${await firebaseUser.getIdToken()}`;
    }
    return headers;
  }, [firebaseUser]);

  const loadCompanies = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/companies", { credentials: "include", headers });
      const data = (await res.json().catch(() => null)) as {
        companies?: CompanyRecord[];
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Unable to load company records.");
        return;
      }
      setCompanies(data?.companies ?? []);
    } catch {
      setError("Network error while loading company applications.");
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  const userRole = user?.role ?? null;
  useEffect(() => {
    let active = true;
    if (userRole === "HR" || userRole === "COMPANY_ADMIN") {
      Promise.resolve().then(() => {
        if (active) {
          void loadCompanies();
        }
      });
    }
    return () => {
      active = false;
    };
  }, [userRole, loadCompanies]);

  const handleApply = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) {
      return;
    }
    setError(null);
    setStatusMessage(null);
    setSubmitting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/companies", {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({
          name,
          officialWebsite,
          officialDomain,
          registrationId,
          supportingDetails,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Company application failed.");
        return;
      }
      setStatusMessage(
        "Application submitted. Publish the DNS TXT record below and verify domain ownership.",
      );
      setName("");
      setOfficialWebsite("");
      setOfficialDomain("");
      setRegistrationId("");
      setSupportingDetails("");
      await loadCompanies();
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyDomain = async (companyId: string) => {
    if (submitting) {
      return;
    }
    setError(null);
    setStatusMessage(null);
    setSubmitting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/companies/${companyId}/verify-domain`, {
        method: "POST",
        credentials: "include",
        headers,
      });
      const data = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Domain TXT verification failed.");
        return;
      }
      setStatusMessage(
        "Domain ownership verified. Status advanced to UNDER_REVIEW for Platform Admin verification.",
      );
      await loadCompanies();
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptInvite = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !inviteToken.trim()) {
      return;
    }
    setError(null);
    setStatusMessage(null);
    setSubmitting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/invites/accept", {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({ token: inviteToken.trim() }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to accept invitation.");
        return;
      }
      setInviteToken("");
      await refreshSession();
      setStatusMessage("Invitation accepted! Your company membership is now ACTIVE.");
      await loadCompanies();
    } finally {
      setSubmitting(false);
    }
  };

  if (!user || (user.role !== "HR" && user.role !== "COMPANY_ADMIN")) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">Company Verification</h1>
        <p className="mt-2 text-sm text-slate-600">
          This workspace is restricted to HR Professionals and Company Administrators.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      <header className="rounded-2xl border border-indigo-900/30 bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 p-6 text-white shadow-lg sm:p-8">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-cyan-300 uppercase">
          <Building2 className="h-4 w-4" aria-hidden="true" />
          Organization Trust Onboarding
        </p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl">
          Company Verification &amp; Invitations
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-slate-200">
          Domain ownership alone never establishes corporate authenticity. Platform Admin approval
          is required before an organization becomes VERIFIED.
        </p>
      </header>

      {error ? <AlertBanner tone="error" message={error} /> : null}
      {statusMessage ? <AlertBanner tone="success" message={statusMessage} /> : null}

      <section
        aria-labelledby="accept-invite-heading"
        className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-6 shadow-xs"
      >
        <div className="flex items-center gap-2">
          <TicketCheck className="h-5 w-5 text-indigo-700" aria-hidden="true" />
          <h2 id="accept-invite-heading" className="text-lg font-bold text-slate-900">
            Accept Company Invitation
          </h2>
        </div>
        <form onSubmit={handleAcceptInvite} className="mt-4 flex flex-wrap gap-3">
          <div className="min-w-[260px] flex-1">
            <label htmlFor="invite-token-input" className="sr-only">
              Invitation token
            </label>
            <input
              id="invite-token-input"
              type="text"
              placeholder="Paste your one-time invitation token"
              value={inviteToken}
              onChange={(e) => setInviteToken(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-800 disabled:opacity-60"
          >
            Accept invitation
          </button>
        </form>
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <section
          aria-labelledby="apply-company-heading"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <h2 id="apply-company-heading" className="text-lg font-bold text-slate-900">
            Register Organization for Verification
          </h2>
          <form onSubmit={handleApply} className="mt-4 space-y-4">
            <div>
              <label htmlFor="co-name" className="block text-sm font-semibold text-slate-800">
                Legal company name
              </label>
              <input
                id="co-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2 text-sm focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="co-domain" className="block text-sm font-semibold text-slate-800">
                Official email domain (e.g. acme.com)
              </label>
              <input
                id="co-domain"
                required
                value={officialDomain}
                onChange={(e) => setOfficialDomain(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2 text-sm focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="co-website" className="block text-sm font-semibold text-slate-800">
                Official HTTPS website
              </label>
              <input
                id="co-website"
                type="url"
                required
                value={officialWebsite}
                onChange={(e) => setOfficialWebsite(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2 text-sm focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="co-reg" className="block text-sm font-semibold text-slate-800">
                Registration ID (CIN / EIN / Tax ID)
              </label>
              <input
                id="co-reg"
                required
                value={registrationId}
                onChange={(e) => setRegistrationId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2 text-sm focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="co-details" className="block text-sm font-semibold text-slate-800">
                Supporting verification details
              </label>
              <textarea
                id="co-details"
                rows={3}
                required
                value={supportingDetails}
                onChange={(e) => setSupportingDetails(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2 text-sm focus:bg-white"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-800 disabled:opacity-60"
            >
              Submit company application
            </button>
          </form>
        </section>

        <section
          aria-labelledby="company-apps-heading"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-indigo-700" aria-hidden="true" />
            <h2 id="company-apps-heading" className="text-lg font-bold text-slate-900">
              Your Company Applications
            </h2>
          </div>
          {loading ? (
            <p role="status" aria-live="polite" className="mt-4 text-sm text-slate-600">
              Loading applications...
            </p>
          ) : companies.length === 0 ? (
            <p className="mt-4 text-sm text-slate-600">No company applications submitted yet.</p>
          ) : (
            <ul className="mt-4 space-y-4">
              {companies.map((company) => (
                <li
                  key={company.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-slate-900">{company.name}</p>
                    <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-900">
                      {company.status}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600">Domain: {company.officialDomain}</p>
                  <p className="mt-1.5 text-xs text-slate-700">
                    DNS TXT Token:{" "}
                    <code className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-indigo-950 ring-1 ring-slate-200">
                      {company.domainVerificationToken}
                    </code>
                  </p>
                  <p className="mt-1.5 text-xs text-slate-600">
                    Domain verified: {company.domainVerified ? "Yes" : "Pending DNS check"}
                  </p>
                  {!company.domainVerified &&
                  (company.status === "PENDING" || company.status === "UNDER_REVIEW") ? (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleVerifyDomain(company.id)}
                      className="mt-3 rounded-lg border border-indigo-700 bg-white px-3.5 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-50 disabled:opacity-60"
                    >
                      Verify DNS TXT Record
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
