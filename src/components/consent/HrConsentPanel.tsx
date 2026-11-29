"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Eye, Send, ShieldCheck } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { AlertBanner } from "@/components/ui/AlertBanner";
import {
  CONSENT_FIELDS,
  type ConsentedOfferProjection,
  type ConsentField,
  type ConsentRequestRecord,
} from "@/types/consent";

const FIELD_LABELS: Record<ConsentField, string> = {
  authenticityStatus: "Authenticity Status",
  verifiedCtc: "Verified Total CTC",
  fixedVariableBreakdown: "Fixed / Variable Breakdown",
  role: "Role Title",
  issuer: "Issuing Company",
};

export function HrConsentPanel() {
  const { user, firebaseUser } = useAuth();
  const [requests, setRequests] = useState<ConsentRequestRecord[]>([]);
  const [candidateEmail, setCandidateEmail] = useState("");
  const [offerId, setOfferId] = useState("");
  const [purpose, setPurpose] = useState("");
  const [expiresInHours, setExpiresInHours] = useState(168);
  const [requestedFields, setRequestedFields] = useState<ConsentField[]>([
    "authenticityStatus",
    "verifiedCtc",
    "role",
  ]);
  const [viewedProjection, setViewedProjection] = useState<ConsentedOfferProjection | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const authHeaders = useCallback(async () => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (firebaseUser) {
      headers.Authorization = `Bearer ${await firebaseUser.getIdToken()}`;
    }
    return headers;
  }, [firebaseUser]);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/consent/requests", { credentials: "include", headers });
      const data = (await res.json().catch(() => null)) as {
        consentRequests?: ConsentRequestRecord[];
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Unable to load company consent requests.");
        return;
      }
      setRequests(data?.consentRequests ?? []);
    } catch {
      setError("Network error while loading HR consent requests.");
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  const userRole = user?.role ?? null;
  const companyId = user?.companyId ?? null;
  useEffect(() => {
    let active = true;
    if ((userRole === "HR" || userRole === "COMPANY_ADMIN") && companyId) {
      Promise.resolve().then(() => {
        if (active) {
          void loadRequests();
        }
      });
    }
    return () => {
      active = false;
    };
  }, [userRole, companyId, loadRequests]);

  const toggleRequestedField = (field: ConsentField) => {
    setRequestedFields((prev) =>
      prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field],
    );
  };

  const handleSubmitRequest = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) {
      return;
    }
    setError(null);
    setStatusMessage(null);
    setSubmitting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/consent/requests", {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({
          candidateEmail,
          offerId,
          purpose,
          requestedFields,
          expiresInHours,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to create consent request.");
        return;
      }
      setStatusMessage("Consent request sent to candidate.");
      setCandidateEmail("");
      setOfferId("");
      setPurpose("");
      await loadRequests();
    } finally {
      setSubmitting(false);
    }
  };

  const handleViewConsentedOffer = async (req: ConsentRequestRecord) => {
    if (submitting) {
      return;
    }
    setError(null);
    setViewedProjection(null);
    setSubmitting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/hr/offers/${req.offerId}/consented?requestId=${req.id}`, {
        credentials: "include",
        headers,
      });
      const data = (await res.json().catch(() => null)) as {
        consentedOffer?: ConsentedOfferProjection;
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Access denied by consent policy.");
        return;
      }
      setViewedProjection(data?.consentedOffer ?? null);
    } catch {
      setError("Network error while loading consented offer details.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!user || (user.role !== "HR" && user.role !== "COMPANY_ADMIN")) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">HR Controlled Offer Review</h1>
        <p className="mt-2 text-sm text-slate-600">
          Access restricted to verified participating-company HR professionals.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      <header className="rounded-2xl border border-indigo-900/30 bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 p-6 text-white shadow-lg sm:p-8">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-cyan-300 uppercase">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          Consent-Gated HR Review
        </p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl">
          HR Controlled Offer Review
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-slate-200">
          Request candidate permission for specific compensation fields. Unapproved or revoked
          fields remain strictly inaccessible.
        </p>
      </header>

      {error ? <AlertBanner tone="error" message={error} /> : null}
      {statusMessage ? <AlertBanner tone="success" message={statusMessage} /> : null}

      <section
        aria-labelledby="request-consent-heading"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <Send className="h-5 w-5 text-indigo-700" aria-hidden="true" />
          <h2 id="request-consent-heading" className="text-lg font-bold text-slate-900">
            Request Candidate Offer Consent
          </h2>
        </div>

        <form onSubmit={handleSubmitRequest} className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="hr-cand-email" className="block text-sm font-semibold text-slate-800">
                Candidate email
              </label>
              <input
                id="hr-cand-email"
                type="email"
                required
                value={candidateEmail}
                onChange={(e) => setCandidateEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2 text-sm focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="hr-offer-id" className="block text-sm font-semibold text-slate-800">
                Candidate Offer Reference ID
              </label>
              <input
                id="hr-offer-id"
                type="text"
                required
                value={offerId}
                onChange={(e) => setOfferId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2 text-sm focus:bg-white"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="hr-purpose" className="block text-sm font-semibold text-slate-800">
                Verification purpose
              </label>
              <input
                id="hr-purpose"
                type="text"
                required
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="Compensation matching for final offer approval"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2 text-sm focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="hr-expiry" className="block text-sm font-semibold text-slate-800">
                Expiry (hours)
              </label>
              <input
                id="hr-expiry"
                type="number"
                min={1}
                max={720}
                value={expiresInHours}
                onChange={(e) => setExpiresInHours(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2 text-sm focus:bg-white"
              />
            </div>
          </div>

          <fieldset className="space-y-2 rounded-xl bg-slate-50 p-4">
            <legend className="text-xs font-bold tracking-wide text-slate-700 uppercase">
              Requested Fields
            </legend>
            <div className="flex flex-wrap gap-3">
              {CONSENT_FIELDS.map((field) => (
                <label
                  key={field}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={requestedFields.includes(field)}
                    onChange={() => toggleRequestedField(field)}
                    className="accent-indigo-700"
                  />
                  <span>{FIELD_LABELS[field]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-800 disabled:opacity-60"
          >
            {submitting ? "Sending request..." : "Send consent request"}
          </button>
        </form>
      </section>

      {viewedProjection ? (
        <section
          aria-labelledby="consented-projection-heading"
          className="rounded-2xl border border-emerald-300 bg-emerald-50/60 p-6 shadow-sm"
        >
          <h2 id="consented-projection-heading" className="text-lg font-bold text-emerald-950">
            Consented Offer Details (Offer {viewedProjection.offerId})
          </h2>
          <p className="mt-1 text-xs text-emerald-900">
            Approved fields:{" "}
            {viewedProjection.approvedFields.map((f) => FIELD_LABELS[f]).join(", ")}
          </p>
          <pre className="mt-3 overflow-x-auto rounded-xl bg-white p-4 text-xs text-slate-900 ring-1 ring-emerald-200">
            {JSON.stringify(viewedProjection, null, 2)}
          </pre>
        </section>
      ) : null}

      <section
        aria-labelledby="hr-requests-heading"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <h2 id="hr-requests-heading" className="text-lg font-bold text-slate-900">
          Company Consent Requests
        </h2>
        {loading ? (
          <p role="status" aria-live="polite" className="mt-3 text-sm text-slate-600">
            Loading consent requests...
          </p>
        ) : requests.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">No consent requests sent yet.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {requests.map((req) => (
              <li
                key={req.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm"
              >
                <div>
                  <p className="font-bold text-slate-900">
                    {req.candidateEmail} — Offer {req.offerId}
                  </p>
                  <p className="text-xs text-slate-600">
                    Status: <span className="font-semibold">{req.status}</span> | Approved:{" "}
                    {req.approvedFields.length > 0
                      ? req.approvedFields.map((f) => FIELD_LABELS[f]).join(", ")
                      : "Pending / None"}
                  </p>
                </div>
                {req.status === "APPROVED" || req.status === "PARTIAL" ? (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleViewConsentedOffer(req)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-60"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    View consented fields
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
