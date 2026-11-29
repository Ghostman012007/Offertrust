"use client";

import React, { useCallback, useEffect, useState } from "react";
import { FileWarning, MailWarning, ShieldAlert } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { AlertBanner } from "@/components/ui/AlertBanner";
import { FRAUD_REPORT_TYPES, type FraudReportRecord, type FraudReportType } from "@/types/evidence";

const REPORT_TYPE_LABELS: Record<FraudReportType, string> = {
  FORGED_CANDIDATE_OFFER: "Forged Candidate Offer Document",
  ALTERED_COMPENSATION: "Altered Compensation Figures",
  NON_ISSUED_OFFER: "Non-Issued Offer Letter",
  FAKE_RECRUITER_IDENTITY: "Fake Recruiter Identity",
  IMPERSONATOR_HR: "Impersonator HR Professional",
  SUSPICIOUS_COMPANY_DOMAIN: "Suspicious / Lookalike Company Domain",
  FAKE_RECRUITER_EMAIL: "Fake Recruiter Email (.eml Evidence)",
};

export function FraudReportsPanel() {
  const { user, firebaseUser } = useAuth();
  const [reports, setReports] = useState<FraudReportRecord[]>([]);
  const [reportType, setReportType] = useState<FraudReportType>("FAKE_RECRUITER_EMAIL");
  const [subjectCandidateEmail, setSubjectCandidateEmail] = useState("");
  const [offerId, setOfferId] = useState("");
  const [suspiciousDomain, setSuspiciousDomain] = useState("");
  const [suspiciousRecruiterEmail, setSuspiciousRecruiterEmail] = useState("");
  const [description, setDescription] = useState("");
  const [emlFile, setEmlFile] = useState<File | null>(null);
  const [includeAttestation, setIncludeAttestation] = useState(false);
  const [attestationType, setAttestationType] = useState<
    "NON_ISSUED_OFFER" | "ALTERED_COMPENSATION" | "FORGED_DOCUMENT"
  >("NON_ISSUED_OFFER");
  const [expectedOfferCode, setExpectedOfferCode] = useState("");
  const [expectedTotalCtc, setExpectedTotalCtc] = useState("");
  const [attestationNotes, setAttestationNotes] = useState("");

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const authHeaders = useCallback(
    async (isJson = false) => {
      const headers: Record<string, string> = {};
      if (isJson) {
        headers["Content-Type"] = "application/json";
      }
      if (firebaseUser) {
        headers.Authorization = `Bearer ${await firebaseUser.getIdToken()}`;
      }
      return headers;
    },
    [firebaseUser],
  );

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await authHeaders(false);
      const res = await fetch("/api/fraud-reports", { credentials: "include", headers });
      const data = (await res.json().catch(() => null)) as {
        fraudReports?: FraudReportRecord[];
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Unable to load fraud reports.");
        return;
      }
      setReports(data?.fraudReports ?? []);
    } catch {
      setError("Network error while loading fraud reports.");
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  const userUid = user?.uid ?? null;
  useEffect(() => {
    let active = true;
    if (userUid) {
      Promise.resolve().then(() => {
        if (active) {
          void loadReports();
        }
      });
    }
    return () => {
      active = false;
    };
  }, [userUid, loadReports]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) {
      return;
    }
    setError(null);
    setStatusMessage(null);
    setSubmitting(true);

    try {
      const payload: Record<string, unknown> = {
        reportType,
        description: description.trim(),
      };
      if (subjectCandidateEmail.trim()) {
        payload.subjectCandidateEmail = subjectCandidateEmail.trim();
      }
      if (offerId.trim()) {
        payload.offerId = offerId.trim();
      }
      if (suspiciousDomain.trim()) {
        payload.suspiciousDomain = suspiciousDomain.trim();
      }
      if (suspiciousRecruiterEmail.trim()) {
        payload.suspiciousRecruiterEmail = suspiciousRecruiterEmail.trim();
      }
      if (includeAttestation) {
        payload.attestation = {
          attestationType,
          ...(expectedOfferCode.trim() ? { expectedOfferCode: expectedOfferCode.trim() } : {}),
          ...(expectedTotalCtc.trim() ? { expectedTotalCtc: Number(expectedTotalCtc) } : {}),
          notes: attestationNotes.trim() || "Verified employer ground-truth attestation.",
        };
      }

      let res: Response;
      if (emlFile) {
        const headers = await authHeaders(false);
        const formData = new FormData();
        formData.append("payload", JSON.stringify(payload));
        formData.append("emlFile", emlFile);
        res = await fetch("/api/fraud-reports", {
          method: "POST",
          credentials: "include",
          headers,
          body: formData,
        });
      } else {
        const headers = await authHeaders(true);
        res = await fetch("/api/fraud-reports", {
          method: "POST",
          credentials: "include",
          headers,
          body: JSON.stringify(payload),
        });
      }

      const data = (await res.json().catch(() => null)) as {
        fraudReport?: FraudReportRecord;
        error?: { message?: string };
      } | null;

      if (!res.ok) {
        setError(data?.error?.message ?? "Fraud report submission failed.");
        return;
      }

      setStatusMessage(
        `Fraud report ${data?.fraudReport?.id ?? ""} filed for Evidence Bundle review.`,
      );
      setDescription("");
      setEmlFile(null);
      setOfferId("");
      setSubjectCandidateEmail("");
      setSuspiciousDomain("");
      setSuspiciousRecruiterEmail("");
      await loadReports();
    } finally {
      setSubmitting(false);
    }
  };

  if (!user) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">Fraud Reporting Center</h1>
        <p className="mt-2 text-sm text-slate-600">
          Please sign in with a verified account to submit or inspect fraud reports.
        </p>
      </section>
    );
  }

  const canAttest =
    (user.role === "HR" || user.role === "COMPANY_ADMIN") &&
    user.membershipStatus === "ACTIVE" &&
    Boolean(user.companyId);

  return (
    <div className="space-y-8">
      <header className="rounded-2xl border border-indigo-900/30 bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 p-6 text-white shadow-lg sm:p-8">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-cyan-300 uppercase">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          Evidence-Backed Accountability
        </p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl">
          Fraud Reporting &amp; .eml Forensics
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-slate-200">
          Report suspicious recruiter emails, spoofed domains, impersonator HR accounts, or
          altered/non-issued offer documents. Sanctions strictly require locked Evidence Bundles.
        </p>
      </header>

      {error ? <AlertBanner tone="error" message={error} /> : null}
      {statusMessage ? <AlertBanner tone="success" message={statusMessage} /> : null}

      <section
        aria-labelledby="submit-report-heading"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <FileWarning className="h-5 w-5 text-indigo-700" aria-hidden="true" />
          <h2 id="submit-report-heading" className="text-lg font-bold text-slate-900">
            Submit Fraud Report
          </h2>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fr-type" className="block text-sm font-semibold text-slate-800">
                Incident category
              </label>
              <select
                id="fr-type"
                value={reportType}
                onChange={(e) => setReportType(e.target.value as FraudReportType)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2 text-sm focus:bg-white"
              >
                {FRAUD_REPORT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {REPORT_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="fr-offer-id" className="block text-sm font-semibold text-slate-800">
                Offer ID (if applicable)
              </label>
              <input
                id="fr-offer-id"
                type="text"
                value={offerId}
                onChange={(e) => setOfferId(e.target.value)}
                placeholder="off_..."
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2 text-sm focus:bg-white"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="fr-cand-email" className="block text-sm font-semibold text-slate-800">
                Candidate email (optional)
              </label>
              <input
                id="fr-cand-email"
                type="email"
                value={subjectCandidateEmail}
                onChange={(e) => setSubjectCandidateEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2 text-sm focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="fr-rec-email" className="block text-sm font-semibold text-slate-800">
                Suspicious recruiter email
              </label>
              <input
                id="fr-rec-email"
                type="email"
                value={suspiciousRecruiterEmail}
                onChange={(e) => setSuspiciousRecruiterEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2 text-sm focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="fr-domain" className="block text-sm font-semibold text-slate-800">
                Suspicious domain
              </label>
              <input
                id="fr-domain"
                type="text"
                value={suspiciousDomain}
                onChange={(e) => setSuspiciousDomain(e.target.value)}
                placeholder="careers-lookalike.com"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2 text-sm focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label htmlFor="fr-eml" className="block text-sm font-semibold text-slate-800">
              Raw .eml email evidence (optional, max 2 MB)
            </label>
            <input
              id="fr-eml"
              type="file"
              accept=".eml,message/rfc822"
              onChange={(e) => setEmlFile(e.target.files?.[0] ?? null)}
              className="mt-1.5 block w-full text-sm text-slate-800 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-700 file:px-3.5 file:py-1.5 file:text-xs file:font-bold file:text-white"
            />
          </div>

          {canAttest ? (
            <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-900">
                <input
                  type="checkbox"
                  checked={includeAttestation}
                  onChange={(e) => setIncludeAttestation(e.target.checked)}
                  className="accent-indigo-700"
                />
                <span>Attach Verified Company Ground-Truth Attestation</span>
              </label>

              {includeAttestation ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="fr-att-type"
                      className="block text-xs font-semibold text-slate-800"
                    >
                      Attestation basis
                    </label>
                    <select
                      id="fr-att-type"
                      value={attestationType}
                      onChange={(e) =>
                        setAttestationType(
                          e.target.value as
                            "NON_ISSUED_OFFER" | "ALTERED_COMPENSATION" | "FORGED_DOCUMENT",
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="NON_ISSUED_OFFER">Non-Issued Offer</option>
                      <option value="ALTERED_COMPENSATION">Altered Compensation</option>
                      <option value="FORGED_DOCUMENT">Forged Document</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="fr-att-code"
                      className="block text-xs font-semibold text-slate-800"
                    >
                      Expected offer code
                    </label>
                    <input
                      id="fr-att-code"
                      type="text"
                      value={expectedOfferCode}
                      onChange={(e) => setExpectedOfferCode(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="fr-att-ctc"
                      className="block text-xs font-semibold text-slate-800"
                    >
                      Expected total CTC
                    </label>
                    <input
                      id="fr-att-ctc"
                      type="number"
                      value={expectedTotalCtc}
                      onChange={(e) => setExpectedTotalCtc(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="fr-att-notes"
                      className="block text-xs font-semibold text-slate-800"
                    >
                      Attestation summary
                    </label>
                    <input
                      id="fr-att-notes"
                      type="text"
                      value={attestationNotes}
                      onChange={(e) => setAttestationNotes(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <div>
            <label htmlFor="fr-desc" className="block text-sm font-semibold text-slate-800">
              Evidence description &amp; factual summary
            </label>
            <textarea
              id="fr-desc"
              rows={3}
              required
              minLength={10}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2 text-sm focus:bg-white"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-800 disabled:opacity-60"
          >
            {submitting ? "Submitting report..." : "Submit fraud report"}
          </button>
        </form>
      </section>

      <section
        aria-labelledby="filed-reports-heading"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <MailWarning className="h-5 w-5 text-indigo-700" aria-hidden="true" />
          <h2 id="filed-reports-heading" className="text-lg font-bold text-slate-900">
            Submitted Fraud Reports
          </h2>
        </div>

        {loading ? (
          <p role="status" aria-live="polite" className="mt-3 text-sm text-slate-600">
            Loading fraud reports...
          </p>
        ) : reports.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">No fraud reports submitted yet.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {reports.map((report) => (
              <li
                key={report.id}
                className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-slate-900">
                    {REPORT_TYPE_LABELS[report.reportType]} ({report.id})
                  </p>
                  <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-900">
                    {report.status}
                  </span>
                </div>
                <p className="text-xs text-slate-700">{report.description}</p>
                {report.emlAnalysis ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-950">
                    <p className="font-semibold">
                      .eml Analysis — From: {report.emlAnalysis.fromAddress ?? "unknown"} | SPF:{" "}
                      {report.emlAnalysis.spfResult} | DKIM: {report.emlAnalysis.dkimResult} |
                      DMARC: {report.emlAnalysis.dmarcResult}
                    </p>
                    {report.emlAnalysis.anomalies.length > 0 ? (
                      <ul className="mt-1 list-disc pl-4">
                        {report.emlAnalysis.anomalies.map((a, idx) => (
                          <li key={idx}>{a}</li>
                        ))}
                      </ul>
                    ) : null}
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
