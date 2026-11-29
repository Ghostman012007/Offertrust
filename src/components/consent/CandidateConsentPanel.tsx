"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Eye, History, LockKeyhole, ShieldCheck } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { AlertBanner } from "@/components/ui/AlertBanner";
import type {
  ConsentAccessLog,
  ConsentField,
  ConsentRequestRecord,
  ConsentStatus,
} from "@/types/consent";

const FIELD_LABELS: Record<ConsentField, string> = {
  authenticityStatus: "Authenticity Status",
  verifiedCtc: "Verified Total CTC",
  fixedVariableBreakdown: "Fixed / Variable Breakdown",
  role: "Role Title",
  issuer: "Issuing Company",
};

const STATUS_BADGE_CLASSES: Record<ConsentStatus, string> = {
  PENDING: "border-indigo-300 bg-indigo-50 text-indigo-900",
  APPROVED: "border-emerald-300 bg-emerald-50 text-emerald-900",
  PARTIAL: "border-cyan-300 bg-cyan-50 text-cyan-950",
  DENIED: "border-rose-300 bg-rose-50 text-rose-900",
  REVOKED: "border-amber-300 bg-amber-50 text-amber-950",
  EXPIRED: "border-slate-300 bg-slate-100 text-slate-800",
};

export function CandidateConsentPanel() {
  const { user, firebaseUser } = useAuth();
  const [requests, setRequests] = useState<ConsentRequestRecord[]>([]);
  const [accessHistory, setAccessHistory] = useState<ConsentAccessLog[]>([]);
  const [selectedByRequest, setSelectedByRequest] = useState<Record<string, ConsentField[]>>({});
  const [loading, setLoading] = useState(false);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const authHeaders = useCallback(async () => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (firebaseUser) {
      headers.Authorization = `Bearer ${await firebaseUser.getIdToken()}`;
    }
    return headers;
  }, [firebaseUser]);

  const loadConsentData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await authHeaders();
      const [reqRes, histRes] = await Promise.all([
        fetch("/api/consent/requests", { credentials: "include", headers }),
        fetch("/api/consent/access-history", { credentials: "include", headers }),
      ]);
      const reqData = (await reqRes.json().catch(() => null)) as {
        consentRequests?: ConsentRequestRecord[];
        error?: { message?: string };
      } | null;
      const histData = (await histRes.json().catch(() => null)) as {
        accessHistory?: ConsentAccessLog[];
      } | null;

      if (!reqRes.ok) {
        setError(reqData?.error?.message ?? "Unable to load consent requests.");
        return;
      }
      const incoming = reqData?.consentRequests ?? [];
      setRequests(incoming);
      setAccessHistory(histData?.accessHistory ?? []);
      setSelectedByRequest((prev) => {
        const next: Record<string, ConsentField[]> = { ...prev };
        for (const item of incoming) {
          if (!next[item.id]) {
            next[item.id] = [...item.requestedFields];
          }
        }
        return next;
      });
    } catch {
      setError("Network error while loading consent records.");
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  const userRole = user?.role ?? null;
  useEffect(() => {
    let active = true;
    if (userRole === "CANDIDATE") {
      Promise.resolve().then(() => {
        if (active) {
          void loadConsentData();
        }
      });
    }
    return () => {
      active = false;
    };
  }, [userRole, loadConsentData]);

  const toggleField = (requestId: string, field: ConsentField) => {
    setSelectedByRequest((prev) => {
      const current = prev[requestId] ?? [];
      const exists = current.includes(field);
      return {
        ...prev,
        [requestId]: exists ? current.filter((f) => f !== field) : [...current, field],
      };
    });
  };

  const handleRespond = async (
    requestId: string,
    decision: "APPROVE_ALL" | "APPROVE_SELECTED" | "DENY",
  ) => {
    if (submittingId) {
      return;
    }
    setError(null);
    setStatusMessage(null);
    setSubmittingId(requestId);
    try {
      const headers = await authHeaders();
      const body =
        decision === "APPROVE_SELECTED"
          ? { decision, approvedFields: selectedByRequest[requestId] ?? [] }
          : { decision };

      const res = await fetch(`/api/consent/requests/${requestId}/respond`, {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Unable to save consent decision.");
        return;
      }
      setStatusMessage("Consent decision updated and recorded.");
      await loadConsentData();
    } finally {
      setSubmittingId(null);
    }
  };

  const handleRevoke = async (requestId: string) => {
    if (submittingId) {
      return;
    }
    setError(null);
    setStatusMessage(null);
    setSubmittingId(requestId);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/consent/requests/${requestId}/revoke`, {
        method: "POST",
        credentials: "include",
        headers,
      });
      const data = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Unable to revoke consent.");
        return;
      }
      setStatusMessage("Consent revoked immediately. Subsequent HR access is blocked.");
      await loadConsentData();
    } finally {
      setSubmittingId(null);
    }
  };

  if (!user || user.role !== "CANDIDATE") {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">Candidate Consent Controls</h1>
        <p className="mt-2 text-sm text-slate-600">
          This workspace is restricted to authenticated Candidate accounts.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      <header className="rounded-2xl border border-indigo-900/30 bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 p-6 text-white shadow-lg sm:p-8">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-cyan-300 uppercase">
          <LockKeyhole className="h-4 w-4" aria-hidden="true" />
          Field-Level Privacy Control
        </p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl">
          Candidate Consent &amp; Access Audit
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-slate-200">
          Approve all fields, choose specific fields only, deny requests, or revoke active grants at
          any time. Every HR view is logged atomically.
        </p>
      </header>

      {error ? <AlertBanner tone="error" message={error} /> : null}
      {statusMessage ? <AlertBanner tone="success" message={statusMessage} /> : null}

      <section aria-labelledby="incoming-consent-heading" className="space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-indigo-700" aria-hidden="true" />
          <h2 id="incoming-consent-heading" className="text-lg font-bold text-slate-900">
            Permission Requests from Verified Employers
          </h2>
        </div>

        {loading ? (
          <p role="status" aria-live="polite" className="text-sm text-slate-600">
            Loading permission requests...
          </p>
        ) : requests.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-xs">
            No HR permission requests received yet.
          </div>
        ) : (
          <ul className="space-y-4">
            {requests.map((req) => {
              const selected = selectedByRequest[req.id] ?? req.requestedFields;
              const canRespond = req.status === "PENDING";
              const canRevoke = req.status === "APPROVED" || req.status === "PARTIAL";

              return (
                <li
                  key={req.id}
                  className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        {req.companyName} — {req.requesterName} ({req.requesterEmail})
                      </h3>
                      <p className="mt-1 text-xs text-slate-600">
                        Offer ID: <span className="font-mono">{req.offerId}</span> | Expires:{" "}
                        {new Date(req.expiresAt).toLocaleString()}
                      </p>
                    </div>
                    <span
                      className={`rounded-full border px-3 py-0.5 text-xs font-bold ${STATUS_BADGE_CLASSES[req.status]}`}
                    >
                      {req.status}
                    </span>
                  </div>

                  <p className="text-sm text-slate-700">
                    <span className="font-semibold text-slate-900">Stated Purpose:</span>{" "}
                    {req.purpose}
                  </p>

                  {canRespond ? (
                    <fieldset className="space-y-2 rounded-xl bg-slate-50 p-4">
                      <legend className="text-xs font-bold tracking-wide text-slate-700 uppercase">
                        Select fields to share
                      </legend>
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {req.requestedFields.map((field) => (
                          <label
                            key={field}
                            className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                          >
                            <input
                              type="checkbox"
                              checked={selected.includes(field)}
                              onChange={() => toggleField(req.id, field)}
                              className="accent-indigo-700"
                            />
                            <span>{FIELD_LABELS[field]}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  ) : (
                    <p className="text-xs text-slate-600">
                      Approved fields:{" "}
                      {req.approvedFields.length > 0
                        ? req.approvedFields.map((f) => FIELD_LABELS[f]).join(", ")
                        : "None"}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2.5">
                    {canRespond ? (
                      <>
                        <button
                          type="button"
                          disabled={submittingId === req.id}
                          onClick={() => handleRespond(req.id, "APPROVE_ALL")}
                          className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                        >
                          Approve all requested
                        </button>
                        <button
                          type="button"
                          disabled={submittingId === req.id}
                          onClick={() => handleRespond(req.id, "APPROVE_SELECTED")}
                          className="rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-60"
                        >
                          Approve selected fields
                        </button>
                        <button
                          type="button"
                          disabled={submittingId === req.id}
                          onClick={() => handleRespond(req.id, "DENY")}
                          className="rounded-xl border border-rose-300 bg-white px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                        >
                          Deny request
                        </button>
                      </>
                    ) : null}

                    {canRevoke ? (
                      <button
                        type="button"
                        disabled={submittingId === req.id}
                        onClick={() => handleRevoke(req.id)}
                        className="rounded-xl border border-amber-400 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-950 hover:bg-amber-100 disabled:opacity-60"
                      >
                        Revoke access immediately
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section
        aria-labelledby="access-history-heading"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <History className="h-5 w-5 text-indigo-700" aria-hidden="true" />
          <h2 id="access-history-heading" className="text-lg font-bold text-slate-900">
            Sensitive Access Audit History
          </h2>
        </div>

        {accessHistory.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">No HR access events recorded yet.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {accessHistory.map((log) => (
              <li
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs"
              >
                <div className="space-y-1">
                  <p className="font-bold text-slate-900">
                    <Eye className="mr-1 inline h-3.5 w-3.5 text-indigo-700" aria-hidden="true" />
                    {log.companyName} ({log.requesterEmail}) — {log.outcome}
                  </p>
                  <p className="text-slate-600">
                    Fields viewed:{" "}
                    {log.fieldsViewed.length > 0
                      ? log.fieldsViewed.map((f) => FIELD_LABELS[f]).join(", ")
                      : "None"}{" "}
                    | Purpose: {log.accessPurpose}
                  </p>
                </div>
                <span className="font-mono text-slate-600">
                  {new Date(log.timestamp).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
