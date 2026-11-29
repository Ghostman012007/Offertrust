"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Bell, Gavel, ShieldAlert } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { AlertBanner } from "@/components/ui/AlertBanner";
import type {
  BlacklistAppealRecord,
  BlacklistRecord,
  CandidateNotification,
} from "@/types/evidence";

export function CandidateAppealsPanel() {
  const { user, firebaseUser } = useAuth();
  const [records, setRecords] = useState<BlacklistRecord[]>([]);
  const [appeals, setAppeals] = useState<BlacklistAppealRecord[]>([]);
  const [notifications, setNotifications] = useState<CandidateNotification[]>([]);
  const [selectedBlacklistId, setSelectedBlacklistId] = useState("");
  const [statement, setStatement] = useState("");
  const [supportingDetails, setSupportingDetails] = useState("");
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

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await authHeaders();
      const [blRes, apRes, nRes] = await Promise.all([
        fetch("/api/blacklist", { credentials: "include", headers }),
        fetch("/api/appeals", { credentials: "include", headers }),
        fetch("/api/notifications", { credentials: "include", headers }),
      ]);
      const blData = (await blRes.json().catch(() => null)) as {
        blacklistRecords?: BlacklistRecord[];
        error?: { message?: string };
      } | null;
      const apData = (await apRes.json().catch(() => null)) as {
        appeals?: BlacklistAppealRecord[];
      } | null;
      const nData = (await nRes.json().catch(() => null)) as {
        notifications?: CandidateNotification[];
      } | null;
      if (!blRes.ok) {
        setError(blData?.error?.message ?? "Unable to load blacklist & appeal status.");
        return;
      }
      setRecords(blData?.blacklistRecords ?? []);
      setAppeals(apData?.appeals ?? []);
      setNotifications(nData?.notifications ?? []);
    } catch {
      setError("Network error while loading appeals and notifications.");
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
          void loadData();
        }
      });
    }
    return () => {
      active = false;
    };
  }, [userRole, loadData]);

  const handleSubmitAppeal = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !selectedBlacklistId) {
      return;
    }
    setError(null);
    setStatusMessage(null);
    setSubmitting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/appeals", {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({
          blacklistRecordId: selectedBlacklistId,
          statement: statement.trim(),
          ...(supportingDetails.trim() ? { supportingDetails: supportingDetails.trim() } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to submit appeal.");
        return;
      }
      setStatusMessage("Dispute appeal submitted for Platform Admin review.");
      setStatement("");
      setSupportingDetails("");
      await loadData();
    } finally {
      setSubmitting(false);
    }
  };

  if (!user || user.role !== "CANDIDATE") {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">Dispute &amp; Appeal Center</h1>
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
          <Gavel className="h-4 w-4" aria-hidden="true" />
          Due Process &amp; Accountability
        </p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl">
          Disputes, Appeals &amp; Notifications
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-slate-200">
          Inspect any evidence-locked blacklist record on your account, view immutable bundle
          hashes, and file a formal appeal for independent Platform Admin review.
        </p>
      </header>

      {error ? <AlertBanner tone="error" message={error} /> : null}
      {statusMessage ? <AlertBanner tone="success" message={statusMessage} /> : null}

      <section
        aria-labelledby="notifications-heading"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <Bell className="h-5 w-5 text-indigo-700" aria-hidden="true" />
          <h2 id="notifications-heading" className="text-lg font-bold text-slate-900">
            Account Notifications
          </h2>
        </div>
        {loading ? (
          <p className="mt-3 text-sm text-slate-600">Loading notifications...</p>
        ) : notifications.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">No security or blacklist notifications.</p>
        ) : (
          <ul className="mt-4 space-y-2.5">
            {notifications.map((n) => (
              <li
                key={n.id}
                className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 text-sm"
              >
                <p className="font-bold text-slate-900">{n.title}</p>
                <p className="mt-1 text-xs text-slate-700">{n.message}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-labelledby="blacklist-records-heading"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-indigo-700" aria-hidden="true" />
          <h2 id="blacklist-records-heading" className="text-lg font-bold text-slate-900">
            Blacklist Status &amp; Appeal Filing
          </h2>
        </div>

        {records.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">
            No blacklist decisions exist on your account.
          </p>
        ) : (
          <div className="mt-4 space-y-6">
            <ul className="space-y-3">
              {records.map((rec) => (
                <li
                  key={rec.id}
                  className="rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-slate-900">Record {rec.id}</p>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-rose-800 ring-1 ring-rose-300">
                      {rec.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-800">Reason: {rec.reason}</p>
                  <p className="mt-1 font-mono text-[11px] text-slate-600">
                    Evidence Bundle: {rec.evidenceBundleId} | SHA-256: {rec.bundleSha256Snapshot}
                  </p>
                </li>
              ))}
            </ul>

            <form onSubmit={handleSubmitAppeal} className="space-y-4 rounded-xl bg-slate-50 p-4">
              <h3 className="text-sm font-bold text-slate-900">Submit Formal Appeal</h3>
              <div>
                <label
                  htmlFor="appeal-record-select"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Select blacklist record
                </label>
                <select
                  id="appeal-record-select"
                  required
                  value={selectedBlacklistId}
                  onChange={(e) => setSelectedBlacklistId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Choose record...</option>
                  {records
                    .filter((r) => r.status === "ACTIVE" || r.status === "UPHELD")
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.id} — {r.reason}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="appeal-statement"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Appeal statement (min 15 chars)
                </label>
                <textarea
                  id="appeal-statement"
                  rows={3}
                  required
                  minLength={15}
                  value={statement}
                  onChange={(e) => setStatement(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="appeal-details"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Supporting context (optional)
                </label>
                <input
                  id="appeal-details"
                  type="text"
                  value={supportingDetails}
                  onChange={(e) => setSupportingDetails(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-60"
              >
                {submitting ? "Submitting appeal..." : "Submit appeal"}
              </button>
            </form>
          </div>
        )}

        {appeals.length > 0 ? (
          <div className="mt-6 space-y-2">
            <h3 className="text-sm font-bold text-slate-900">Your Appeals</h3>
            <ul className="space-y-2">
              {appeals.map((a) => (
                <li
                  key={a.id}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                >
                  <p className="font-bold text-slate-900">
                    Appeal {a.id} — Status: {a.status}
                  </p>
                  <p className="mt-1 text-slate-700">{a.statement}</p>
                  {a.resolutionReason ? (
                    <p className="mt-1 font-semibold text-indigo-900">
                      Resolution: {a.resolutionReason}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </div>
  );
}
