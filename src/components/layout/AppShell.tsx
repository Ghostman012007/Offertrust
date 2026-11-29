"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, ShieldCheck } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, isLoading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const handleLogout = async () => {
    await logout();
    router.push("/login");
  };

  const navLinkClass = (href: string) => {
    const isActive = pathname === href;
    return isActive
      ? "rounded-lg bg-indigo-600/30 px-3 py-1.5 font-semibold text-cyan-200 ring-1 ring-cyan-400/40"
      : "rounded-lg px-3 py-1.5 font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white";
  };

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 border-b border-indigo-950/60 bg-slate-950/95 text-white backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <Link
            href="/"
            className="group flex items-center gap-2.5 rounded-lg text-lg font-bold tracking-tight text-white"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-blue-600 to-cyan-400 shadow-md shadow-indigo-950/50">
              <ShieldCheck className="h-5 w-5 text-white" aria-hidden="true" />
            </span>
            <span className="flex flex-col leading-none">
              <span>OfferTrust</span>
              <span className="mt-0.5 text-[10px] font-medium tracking-wider text-cyan-300 uppercase">
                Verified Recruitment
              </span>
            </span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="flex flex-wrap items-center gap-2 text-sm"
          >
            {isLoading ? (
              <span className="text-xs text-slate-300" aria-live="polite">
                Verifying session...
              </span>
            ) : user ? (
              <>
                <Link href="/dashboard" className={navLinkClass("/dashboard")}>
                  Dashboard
                </Link>
                {user.role === "CANDIDATE" ? (
                  <>
                    <Link href="/offers" className={navLinkClass("/offers")}>
                      My Offers
                    </Link>
                    <Link href="/consent" className={navLinkClass("/consent")}>
                      Consent &amp; Audit
                    </Link>
                    <Link href="/appeals" className={navLinkClass("/appeals")}>
                      Appeals
                    </Link>
                  </>
                ) : null}
                {user.role === "HR" || user.role === "COMPANY_ADMIN" ? (
                  <>
                    <Link
                      href="/company-verification"
                      className={navLinkClass("/company-verification")}
                    >
                      Company Setup
                    </Link>
                    <Link href="/hr-review" className={navLinkClass("/hr-review")}>
                      HR Review
                    </Link>
                  </>
                ) : null}
                {user.role === "COMPANY_ADMIN" ? (
                  <Link href="/company-admin" className={navLinkClass("/company-admin")}>
                    Company Admin
                  </Link>
                ) : null}
                {user.role === "PLATFORM_ADMIN" ? (
                  <Link href="/admin" className={navLinkClass("/admin")}>
                    Platform Admin
                  </Link>
                ) : null}
                <Link href="/fraud-reports" className={navLinkClass("/fraud-reports")}>
                  Fraud Reports
                </Link>
                <span className="ml-1 rounded-full border border-cyan-400/30 bg-cyan-950/60 px-2.5 py-0.5 text-xs font-semibold text-cyan-200">
                  {user.role}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="ml-1 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-100 transition-colors hover:border-slate-500 hover:bg-slate-800"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link href="/login" className={navLinkClass("/login")}>
                  Sign in
                </Link>
                <Link
                  href="/register"
                  className="rounded-lg bg-cyan-400 px-4 py-1.5 font-bold text-slate-950 shadow-sm transition-colors hover:bg-cyan-300"
                >
                  Create account
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10"
      >
        {children}
      </main>

      <footer className="border-t border-slate-200 bg-slate-950 text-slate-300">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-xs sm:px-6">
          <div className="flex items-center gap-2 font-medium text-white">
            <ShieldCheck className="h-4 w-4 text-cyan-400" aria-hidden="true" />
            <span>OfferTrust — Recruitment Offer Verification &amp; Fraud Detection</span>
          </div>
          <div className="flex flex-wrap gap-3 text-slate-300">
            <span>Server-Enforced RBAC</span>
            <span aria-hidden="true">•</span>
            <span>SHA-256 Document Integrity</span>
            <span aria-hidden="true">•</span>
            <span>Consent-First Architecture</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
