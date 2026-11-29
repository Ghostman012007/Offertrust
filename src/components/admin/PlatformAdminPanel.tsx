"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Gavel, Lock, ShieldCheck, UserCog } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { AlertBanner } from "@/components/ui/AlertBanner";
import type { CompanyRecord } from "@/types/company";
import type {
  BlacklistAppealRecord,
  EvidenceBundleRecord,
  FraudReportRecord,
} from "@/types/evidence";

export function PlatformAdminPanel() {
  const { user, firebaseUser } = useAuth();
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [fraudReports, setFraudReports] = useState<FraudReportRecord[]>([]);
  const [bundles, setBundles] = useState<EvidenceBundleRecord[]>([]);
  const [appeals, setAppeals] = useState<BlacklistAppealRecord[]>([]);
  const [adminEmail, setAdminEmail] = useState("");
  const [selectedCompanyId, setSelectedCompanyId] = useState("");
  const [blacklistReason, setBlacklistReason] = useState(
    "Verified employer ground-truth mismatch confirmed in locked Evidence Bundle.",
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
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
      const [coRes, frRes, ebRes, apRes] = await Promise.all([
        fetch("/api/companies", { credentials: "include", headers }),
        fetch("/api/fraud-reports", { credentials: "include", headers }),
        fetch("/api/evidence-bundles", { credentials: "include", headers }),
        fetch("/api/appeals", { credentials: "include", headers }),
      ]);
      const coData = (await coRes.json().catch(() => null)) as {
        companies?: CompanyRecord[];
        error?: { message?: string };
      } | null;
      if (!coRes.ok) {
        setError(coData?.error?.message ?? "Unable to load companies.");
        return;
      }
      const frData = (await frRes.json().catch(() => null)) as {
        fraudReports?: FraudReportRecord[];
      } | null;
      const ebData = (await ebRes.json().catch(() => null)) as {
        evidenceBundles?: EvidenceBundleRecord[];
      } | null;
      const apData = (await apRes.json().catch(() => null)) as {
        appeals?: BlacklistAppealRecord[];
      } | null;

      setCompanies(coData?.companies ?? []);
      setFraudReports(frData?.fraudReports ?? []);
      setBundles(ebData?.evidenceBundles ?? []);
      setAppeals(apData?.appeals ?? []);
    } catch {
      setError("Network error while loading governance queues.");
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  const userRole = user?.role ?? null;
  useEffect(() => {
    let active = true;
    if (userRole === "PLATFORM_ADMIN") {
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

  const handleReview = async (
    companyId: string,
    decision: "VERIFIED" | "REJECTED" | "SUSPENDED",
  ) => {
    if (submitting) {
      return;
    }
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/admin/companies/${companyId}/review`, {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({
          decision,
          reviewNotes: `Platform Admin set status to ${decision}.`,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Review update failed.");
        return;
      }
      setMessage(`Company ${companyId} updated to ${decision}.`);
      await loadCompanies();
    } finally {
      setSubmitting(false);
    }
  };

  const handleProvisionAdmin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedCompanyId || !adminEmail.trim() || submitting) {
      return;
    }
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/admin/companies/${selectedCompanyId}/admins`, {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({ email: adminEmail.trim(), mode: "INVITE" }),
      });
      const data = (await res.json().catch(() => null)) as {
        inviteToken?: string;
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to provision Company Admin.");
        return;
      }
      setMessage(`Company Admin invitation token: ${data?.inviteToken ?? "issued"}`);
      setAdminEmail("");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssembleBundle = async (reportId: string) => {
    if (submitting) {
      return;
    }
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/evidence-bundles", {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({ reportId }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to assemble Evidence Bundle.");
        return;
      }
      setMessage(`Evidence Bundle assembled for report ${reportId}.`);
      await loadCompanies();
    } finally {
      setSubmitting(false);
    }
  };

  const handleLockBundle = async (bundleId: string) => {
    if (submitting) {
      return;
    }
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/evidence-bundles/${bundleId}/lock`, {
        method: "POST",
        credentials: "include",
        headers,
      });
      const data = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to lock Evidence Bundle.");
        return;
      }
      setMessage(`Evidence Bundle ${bundleId} cryptographically locked.`);
      await loadCompanies();
    } finally {
      setSubmitting(false);
    }
  };

  const handleBlacklist = async (bundle: EvidenceBundleRecord) => {
    if (submitting || !bundle.subjectCandidateUid) {
      return;
    }
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/blacklist", {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({
          candidateUid: bundle.subjectCandidateUid,
          evidenceBundleId: bundle.bundleId,
          reason: blacklistReason.trim(),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Blacklist decision rejected by security gate.");
        return;
      }
      setMessage(`Blacklist decision issued against ${bundle.subjectCandidateUid}.`);
      await loadCompanies();
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolveAppeal = async (appealId: string, decision: "UPHELD" | "OVERTURNED") => {
    if (submitting) {
      return;
    }
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/appeals/${appealId}/resolve`, {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({
          decision,
          resolutionReason: `Platform Admin reviewed evidence and marked appeal ${decision}.`,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Appeal resolution failed.");
        return;
      }
      setMessage(`Appeal ${appealId} resolved as ${decision}.`);
      await loadCompanies();
    } finally {
      setSubmitting(false);
    }
  };

  if (!user || user.role !== "PLATFORM_ADMIN") {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">Platform Administration</h1>
        <p className="mt-2 text-sm text-slate-600">
          Access denied. Platform Administrator privileges are required.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      <header className="rounded-2xl border border-indigo-900/30 bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 p-6 text-white shadow-lg sm:p-8">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-cyan-300 uppercase">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          Trust Governance &amp; Evidence Enforcement
        </p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl">
          Platform Administration
        </h1>
        <p className="mt-1 text-sm text-slate-200">
          Verify organizations, provision Company Admins, lock Evidence Bundles, enforce strict
          blacklist invariants, and adjudicate candidate appeals.
        </p>
      </header>

      {error ? <AlertBanner tone="error" message={error} /> : null}
      {message ? <AlertBanner tone="success" message={message} /> : null}

      <section
        aria-labelledby="provision-admin-heading"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <UserCog className="h-5 w-5 text-indigo-700" aria-hidden="true" />
          <h2 id="provision-admin-heading" className="text-lg font-bold text-slate-900">
            Provision Company Administrator
          </h2>
        </div>
        <form onSubmit={handleProvisionAdmin} className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="prov-company" className="sr-only">
              Verified company
            </label>
            <select
              id="prov-company"
              required
              value={selectedCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3 py-2.5 text-sm focus:bg-white"
            >
              <option value="">Select VERIFIED company</option>
              {companies
                .filter((c) => c.status === "VERIFIED")
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.officialDomain})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label htmlFor="prov-email" className="sr-only">
              Company Admin email
            </label>
            <input
              id="prov-email"
              type="email"
              required
              placeholder="admin@companydomain.com"
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3 py-2.5 text-sm focus:bg-white"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-800 disabled:opacity-60"
          >
            Issue Company Admin invite
          </button>
        </form>
      </section>

      <section
        aria-labelledby="review-companies-heading"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <h2 id="review-companies-heading" className="text-lg font-bold text-slate-900">
          Organization Verification Queue
        </h2>
        {loading ? (
          <p role="status" aria-live="polite" className="mt-3 text-sm text-slate-600">
            Loading queue...
          </p>
        ) : companies.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">No company applications found.</p>
        ) : (
          <ul className="mt-4 space-y-4">
            {companies.map((c) => (
              <li
                key={c.id}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-slate-900">
                      {c.name} ({c.officialDomain})
                    </p>
                    <p className="text-xs text-slate-600">
                      Reg ID: {c.registrationId} | Domain Verified:{" "}
                      {c.domainVerified ? "Yes" : "No"}
                    </p>
                  </div>
                  <span className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-0.5 text-xs font-bold text-indigo-900">
                    {c.status}
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-700">{c.supportingDetails}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleReview(c.id, "VERIFIED")}
                    className="rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    Approve VERIFIED
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleReview(c.id, "REJECTED")}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleReview(c.id, "SUSPENDED")}
                    className="rounded-lg border border-rose-300 bg-white px-3.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                  >
                    Suspend
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <section
          aria-labelledby="fraud-triage-heading"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <h2 id="fraud-triage-heading" className="text-lg font-bold text-slate-900">
            Fraud Reports &amp; Bundle Assembly
          </h2>
          {fraudReports.length === 0 ? (
            <p className="mt-3 text-sm text-slate-600">No fraud reports queued.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {fraudReports.map((fr) => (
                <li
                  key={fr.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs"
                >
                  <p className="font-bold text-slate-900">
                    {fr.reportType} ({fr.id}) — {fr.status}
                  </p>
                  <p className="mt-1 text-slate-700">{fr.description}</p>
                  {!fr.evidenceBundleId ? (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleAssembleBundle(fr.id)}
                      className="mt-2 rounded-lg bg-indigo-700 px-3 py-1.5 font-bold text-white hover:bg-indigo-800"
                    >
                      Assemble Evidence Bundle
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          aria-labelledby="evidence-bundles-heading"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div className="flex items-center gap-2">
            <Lock className="h-5 w-5 text-indigo-700" aria-hidden="true" />
            <h2 id="evidence-bundles-heading" className="text-lg font-bold text-slate-900">
              Evidence Bundles &amp; Blacklist Gate
            </h2>
          </div>
          <div className="mt-3">
            <label htmlFor="admin-bl-reason" className="block text-xs font-semibold text-slate-700">
              Decision reason (for qualifying locked bundles)
            </label>
            <input
              id="admin-bl-reason"
              type="text"
              value={blacklistReason}
              onChange={(e) => setBlacklistReason(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3 py-2 text-xs"
            />
          </div>
          {bundles.length === 0 ? (
            <p className="mt-3 text-sm text-slate-600">No Evidence Bundles assembled yet.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {bundles.map((b) => (
                <li
                  key={b.bundleId}
                  className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs"
                >
                  <p className="font-bold text-slate-900">
                    {b.bundleId} — {b.locked ? "LOCKED" : "UNLOCKED"}
                  </p>
                  <p className="font-mono text-[11px] text-slate-600">
                    SHA-256: {b.manifestSha256 ?? "pending"}
                  </p>
                  <p className="text-slate-700">
                    Qualifying grounds:{" "}
                    {b.qualifyingGrounds.length > 0 ? b.qualifyingGrounds.join(", ") : "NONE"}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {!b.locked ? (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleLockBundle(b.bundleId)}
                        className="rounded-lg bg-indigo-700 px-3 py-1.5 font-bold text-white hover:bg-indigo-800 disabled:opacity-60"
                      >
                        Lock Bundle
                      </button>
                    ) : b.subjectCandidateUid ? (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleBlacklist(b)}
                        className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                      >
                        Enforce Blacklist Decision
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section
        aria-labelledby="appeals-queue-heading"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <Gavel className="h-5 w-5 text-indigo-700" aria-hidden="true" />
          <h2 id="appeals-queue-heading" className="text-lg font-bold text-slate-900">
            Candidate Blacklist Appeals
          </h2>
        </div>
        {appeals.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">No candidate appeals filed.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {appeals.map((ap) => (
              <li
                key={ap.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs"
              >
                <p className="font-bold text-slate-900">
                  Appeal {ap.id} (Blacklist {ap.blacklistRecordId}) — {ap.status}
                </p>
                <p className="mt-1 text-slate-700">{ap.statement}</p>
                {ap.status === "OPEN" || ap.status === "UNDER_REVIEW" ? (
                  <div className="mt-2.5 flex gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleResolveAppeal(ap.id, "OVERTURNED")}
                      className="rounded-lg bg-emerald-700 px-3 py-1.5 font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                    >
                      Overturn Blacklist
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleResolveAppeal(ap.id, "UPHELD")}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
                    >
                      Uphold Decision
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
