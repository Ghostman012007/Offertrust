"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, FileCheck2, FileSearch, ShieldAlert, UploadCloud } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { AlertBanner } from "@/components/ui/AlertBanner";
import type { OfferRecord, OfferVerdict } from "@/types/offer";

const VERDICT_BADGE_STYLES: Record<OfferVerdict, string> = {
  VERIFIED: "border-emerald-300 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-500/20",
  SUSPICIOUS: "border-amber-300 bg-amber-50 text-amber-950 ring-1 ring-amber-500/20",
  MISMATCH: "border-rose-300 bg-rose-50 text-rose-900 ring-1 ring-rose-500/20",
  UNVERIFIABLE: "border-slate-300 bg-slate-100 text-slate-800 ring-1 ring-slate-500/15",
};

export function CandidateOffersPanel() {
  const { user, firebaseUser } = useAuth();
  const [offers, setOffers] = useState<OfferRecord[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const authHeaders = useCallback(async () => {
    const headers: Record<string, string> = {};
    if (firebaseUser) {
      headers.Authorization = `Bearer ${await firebaseUser.getIdToken()}`;
    }
    return headers;
  }, [firebaseUser]);

  const loadOffers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/offers", { credentials: "include", headers });
      const data = (await res.json().catch(() => null)) as {
        offers?: OfferRecord[];
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Unable to load offer verifications.");
        return;
      }
      setOffers(data?.offers ?? []);
    } catch {
      setError("Network error while loading offer verifications.");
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
          void loadOffers();
        }
      });
    }
    return () => {
      active = false;
    };
  }, [userRole, loadOffers]);

  const handleUpload = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (uploading) {
      return;
    }
    setError(null);
    setStatusMessage(null);

    if (!selectedFile) {
      setError("Please select a PDF offer letter to upload.");
      return;
    }

    setUploading(true);
    try {
      const headers = await authHeaders();
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch("/api/offers", {
        method: "POST",
        credentials: "include",
        headers,
        body: formData,
      });
      const data = (await res.json().catch(() => null)) as {
        offer?: OfferRecord;
        error?: { message?: string };
      } | null;

      if (!res.ok) {
        setError(data?.error?.message ?? "Offer upload and verification failed.");
        return;
      }

      setSelectedFile(null);
      setStatusMessage(
        `Offer processed with verdict ${data?.offer?.verdict ?? "UNVERIFIABLE"}. Review deterministic breakdown below.`,
      );
      await loadOffers();
    } catch {
      setError("Network error while uploading PDF offer.");
    } finally {
      setUploading(false);
    }
  };

  if (!user || user.role !== "CANDIDATE") {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">Offer Verification Vault</h1>
        <p className="mt-2 text-sm text-slate-600">
          This workspace is restricted to authenticated Candidate accounts.
        </p>
      </section>
    );
  }

  const verifiedCount = offers.filter((o) => o.verdict === "VERIFIED").length;
  const flaggedCount = offers.filter(
    (o) => o.verdict === "SUSPICIOUS" || o.verdict === "MISMATCH",
  ).length;

  return (
    <div className="space-y-8">
      <header className="rounded-2xl border border-indigo-900/30 bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 p-6 text-white shadow-lg sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="max-w-2xl">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-cyan-300 uppercase">
              <FileCheck2 className="h-4 w-4" aria-hidden="true" />
              Private Cryptographic Storage
            </p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl">
              Offer Verification Vault
            </h1>
            <p className="mt-1.5 text-sm text-slate-200">
              Upload PDF offer letters for SHA-256 fingerprinting, structural forensics, AI
              extraction, and deterministic CTC verification. Confidential figures stay private
              until you approve HR access.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 backdrop-blur-xs">
              <p className="text-xl font-extrabold tabular-nums text-white">{offers.length}</p>
              <p className="text-[11px] font-medium text-slate-200">Total Offers</p>
            </div>
            <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-4 py-2.5 backdrop-blur-xs">
              <p className="text-xl font-extrabold tabular-nums text-emerald-300">
                {verifiedCount}
              </p>
              <p className="text-[11px] font-medium text-emerald-100">Verified</p>
            </div>
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/15 px-4 py-2.5 backdrop-blur-xs">
              <p className="text-xl font-extrabold tabular-nums text-amber-300">{flaggedCount}</p>
              <p className="text-[11px] font-medium text-amber-100">Flagged</p>
            </div>
          </div>
        </div>
      </header>

      {error ? <AlertBanner tone="error" message={error} /> : null}
      {statusMessage ? <AlertBanner tone="success" message={statusMessage} /> : null}

      <section
        aria-labelledby="upload-offer-heading"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center gap-2.5">
          <UploadCloud className="h-5 w-5 text-indigo-700" aria-hidden="true" />
          <h2 id="upload-offer-heading" className="text-lg font-bold text-slate-900">
            Upload Offer Letter (PDF, max 10 MB)
          </h2>
        </div>

        <form onSubmit={handleUpload} className="mt-4">
          <div className="flex flex-wrap items-end gap-4 rounded-xl border-2 border-dashed border-indigo-300 bg-indigo-50/40 p-5 transition-colors hover:border-indigo-500">
            <div className="min-w-[240px] flex-1">
              <label
                htmlFor="offer-pdf-file"
                className="block text-sm font-semibold text-slate-900"
              >
                Select PDF document
              </label>
              <input
                id="offer-pdf-file"
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="mt-2 block w-full text-sm text-slate-800 file:mr-4 file:rounded-lg file:border-0 file:bg-indigo-700 file:px-4 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-indigo-800"
              />
            </div>
            <button
              type="submit"
              disabled={uploading}
              className="rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-indigo-800 disabled:opacity-60"
            >
              {uploading ? "Analyzing PDF..." : "Upload & verify offer"}
            </button>
          </div>
        </form>
      </section>

      <section aria-labelledby="offers-list-heading" className="space-y-4">
        <div className="flex items-center gap-2">
          <FileSearch className="h-5 w-5 text-indigo-700" aria-hidden="true" />
          <h2 id="offers-list-heading" className="text-lg font-bold text-slate-900">
            Verified &amp; Pending Offer Records
          </h2>
        </div>

        {loading ? (
          <p role="status" aria-live="polite" className="text-sm text-slate-600">
            Loading your offer records...
          </p>
        ) : offers.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 shadow-xs">
            No offer letters uploaded yet. Upload your first PDF above to run deterministic and AI
            verification.
          </div>
        ) : (
          <ul className="space-y-5">
            {offers.map((offer) => (
              <li
                key={offer.id}
                className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-shadow hover:shadow-md"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">
                      {offer.extractedData?.companyName ?? offer.originalFileName}
                      {offer.extractedData?.roleTitle ? ` — ${offer.extractedData.roleTitle}` : ""}
                    </h3>
                    <p className="mt-1 font-mono text-xs text-slate-600">SHA-256: {offer.sha256}</p>
                  </div>
                  <span
                    className={`rounded-full border px-3.5 py-1 text-xs font-bold tracking-wide ${VERDICT_BADGE_STYLES[offer.verdict]}`}
                  >
                    {offer.verdict}
                  </span>
                </div>

                <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl bg-indigo-50/60 p-3.5">
                    <p className="text-xs font-semibold text-indigo-900">Stated Total CTC</p>
                    <p className="mt-1 text-base font-bold tabular-nums text-slate-900">
                      {offer.ctcVerification.statedTotalCtc !== null
                        ? `${offer.extractedData?.currency ?? ""} ${offer.ctcVerification.statedTotalCtc.toLocaleString()}`
                        : "Unavailable"}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3.5">
                    <p className="text-xs font-semibold text-slate-600">Deterministic Sum Check</p>
                    <p className="mt-1 font-bold text-slate-900">
                      {offer.ctcVerification.sumCheckStatus}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3.5">
                    <p className="text-xs font-semibold text-slate-600">Words vs. Numbers</p>
                    <p className="mt-1 font-bold text-slate-900">
                      {offer.ctcVerification.wordsVsNumbersStatus}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3.5">
                    <p className="text-xs font-semibold text-slate-600">Company Ground Truth</p>
                    <p className="mt-1 font-bold text-slate-900">
                      {offer.ctcVerification.groundTruthStatus}
                    </p>
                  </div>
                </div>

                {offer.verdictReasons.length > 0 ? (
                  <div className="rounded-xl bg-slate-50/80 p-3.5 text-xs text-slate-700">
                    <p className="font-bold text-slate-900">Verification rationale:</p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5">
                      {offer.verdictReasons.map((reason, idx) => (
                        <li key={idx}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {offer.forensicReport.signals.length > 0 ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 text-xs text-amber-950">
                    <p className="flex items-center gap-1.5 font-bold">
                      <ShieldAlert className="h-4 w-4 text-amber-700" aria-hidden="true" />
                      PDF Forensic Indicators (non-conclusive investigative signals):
                    </p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5">
                      {offer.forensicReport.signals.map((sig, idx) => (
                        <li key={idx}>
                          <span className="font-bold">[{sig.severity}]</span> {sig.explanation}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div>
                  <a
                    href={`/api/offers/${offer.id}/download`}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 shadow-xs transition-colors hover:bg-slate-100"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download private PDF
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
