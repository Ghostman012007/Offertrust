import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  FileCheck2,
  Fingerprint,
  LockKeyhole,
  ScanSearch,
  ShieldAlert,
  UserCheck,
} from "lucide-react";

export default function HomePage() {
  return (
    <div className="space-y-14">
      <section className="relative overflow-hidden rounded-3xl border border-indigo-900/40 bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 p-8 text-white shadow-xl shadow-indigo-950/20 sm:p-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-80 w-80 rounded-full bg-cyan-500/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-indigo-500/25 blur-3xl"
        />

        <div className="relative grid gap-10 lg:grid-cols-12 lg:items-center">
          <div className="space-y-6 lg:col-span-7">
            <p className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-950/60 px-3.5 py-1 text-xs font-semibold tracking-wide text-cyan-200">
              <Fingerprint className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
              Cryptographic Verification &amp; Consent-First Trust Layer
            </p>
            <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl sm:leading-[1.12]">
              Verify recruitment offers with{" "}
              <span className="bg-gradient-to-r from-cyan-300 via-sky-200 to-indigo-300 bg-clip-text text-transparent">
                forensic precision
              </span>{" "}
              and zero blind spots.
            </h1>
            <p className="max-w-2xl text-base leading-relaxed text-slate-200 sm:text-lg">
              OfferTrust unites SHA-256 integrity hashing, PDF layout forensics, deterministic CTC
              math, participating-company ground truth, and candidate-controlled consent so both
              candidates and employers stay protected.
            </p>
            <div className="flex flex-wrap items-center gap-3.5 pt-2">
              <Link
                href="/register"
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-cyan-500/20 transition-colors hover:bg-cyan-300"
              >
                Create free account
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/login"
                className="rounded-xl border border-indigo-400/40 bg-white/10 px-5 py-3 text-sm font-semibold text-white backdrop-blur-xs transition-colors hover:bg-white/20"
              >
                Sign in
              </Link>
              <Link
                href="/dashboard"
                className="rounded-xl px-4 py-3 text-sm font-semibold text-cyan-200 transition-colors hover:bg-white/10 hover:text-white"
              >
                Open workspace
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-white/15 bg-slate-900/80 p-5 shadow-2xl backdrop-blur-md">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <span className="text-xs font-semibold tracking-wider text-cyan-300 uppercase">
                  Verification Pipeline
                </span>
                <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-400/30">
                  Server-Enforced
                </span>
              </div>
              <ol className="mt-4 space-y-3 text-sm">
                <li className="flex items-start gap-3 rounded-xl bg-white/5 p-3">
                  <Fingerprint
                    className="mt-0.5 h-5 w-5 shrink-0 text-cyan-300"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-white">
                      1. SHA-256 &amp; Duplicate Fingerprint
                    </p>
                    <p className="text-xs text-slate-300">
                      Magic-byte validation, private storage isolation, and reused-template scan.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3 rounded-xl bg-white/5 p-3">
                  <ScanSearch
                    className="mt-0.5 h-5 w-5 shrink-0 text-indigo-300"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-white">
                      2. Structural PDF Forensics &amp; OCR
                    </p>
                    <p className="text-xs text-slate-300">
                      Font, baseline, whiteout overlay, and bounded Cloud Vision fallback.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3 rounded-xl bg-white/5 p-3">
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-white">
                      3. Deterministic CTC &amp; Ground Truth
                    </p>
                    <p className="text-xs text-slate-300">
                      Independent arithmetic, words-vs-numbers, and verified employer match.
                    </p>
                  </div>
                </li>
              </ol>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="pillars-heading" className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold tracking-wider text-indigo-700 uppercase">
              Zero-Trust Architecture
            </p>
            <h2
              id="pillars-heading"
              className="mt-1 text-2xl font-bold tracking-tight text-slate-900"
            >
              Built for equal fairness to candidates and recruiters
            </h2>
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          <article className="group rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200">
              <LockKeyhole className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 text-lg font-bold text-slate-900">
              Server-Controlled Identity &amp; RBAC
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Firebase Authentication tokens and HttpOnly session cookies are verified server-side
              with live suspension checks and non-self-assignable admin roles.
            </p>
          </article>

          <article className="group rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-md">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-cyan-50 text-cyan-800 ring-1 ring-cyan-200">
              <FileCheck2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 text-lg font-bold text-slate-900">Candidate-Controlled Consent</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Confidential CTC figures stay locked behind explicit, revocable field-level candidate
              permission with fail-closed access audit trails.
            </p>
          </article>

          <article className="group rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 text-lg font-bold text-slate-900">
              Evidence-Locked Accountability
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              AI suspicion or PDF editor metadata never blacklists anyone. Sanctions require locked
              SHA-256 Evidence Bundles and candidate appeal rights.
            </p>
          </article>
        </div>
      </section>

      <section
        aria-labelledby="roles-heading"
        className="rounded-3xl border border-slate-200 bg-white p-8 shadow-sm"
      >
        <h2 id="roles-heading" className="text-xl font-bold text-slate-900">
          Dedicated Workflows by Role
        </h2>
        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          <div className="flex items-start gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-700 text-white">
              <UserCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900">Candidates</h3>
              <p className="mt-1 text-sm text-slate-600">
                Upload PDFs privately, inspect forensic &amp; CTC breakdowns, and grant or revoke
                field-level HR viewing rights at any moment.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-cyan-300">
              <Building2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900">HR &amp; Verified Employers</h3>
              <p className="mt-1 text-sm text-slate-600">
                Verify corporate domains, pass Platform Admin review, anchor ground-truth offers,
                and request candidate-approved compensation checks.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
