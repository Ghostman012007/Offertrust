"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Building2, MailPlus, Users } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { AlertBanner } from "@/components/ui/AlertBanner";
import type { UserProfile } from "@/types/user";

interface InviteSummary {
  id: string;
  invitedEmail: string;
  targetRole: string;
  status: string;
  expiresAt: string;
}

export function CompanyAdminPanel() {
  const { user, firebaseUser } = useAuth();
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [invites, setInvites] = useState<InviteSummary[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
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

  const companyId = user?.companyId ?? null;

  const loadData = useCallback(async () => {
    if (!companyId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const headers = await authHeaders();
      const [mRes, iRes] = await Promise.all([
        fetch(`/api/companies/${companyId}/members`, { credentials: "include", headers }),
        fetch(`/api/companies/${companyId}/invites`, { credentials: "include", headers }),
      ]);
      const mData = (await mRes.json().catch(() => null)) as {
        members?: UserProfile[];
        error?: { message?: string };
      } | null;
      const iData = (await iRes.json().catch(() => null)) as {
        invitations?: InviteSummary[];
      } | null;

      if (!mRes.ok) {
        setError(mData?.error?.message ?? "Unable to load company members.");
        return;
      }
      setMembers(mData?.members ?? []);
      setInvites(iData?.invitations ?? []);
    } catch {
      setError("Network error while loading company administration data.");
    } finally {
      setLoading(false);
    }
  }, [authHeaders, companyId]);

  const userRole = user?.role ?? null;
  useEffect(() => {
    let active = true;
    if (userRole === "COMPANY_ADMIN" && companyId) {
      Promise.resolve().then(() => {
        if (active) {
          void loadData();
        }
      });
    }
    return () => {
      active = false;
    };
  }, [userRole, companyId, loadData]);

  const handleInvite = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user?.companyId || submitting) {
      return;
    }
    setError(null);
    setCreatedToken(null);
    setStatusMessage(null);
    setSubmitting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/companies/${user.companyId}/invites`, {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({ email: inviteEmail.trim() }),
      });
      const data = (await res.json().catch(() => null)) as {
        inviteToken?: string;
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to issue HR invitation.");
        return;
      }
      setCreatedToken(data?.inviteToken ?? null);
      setInviteEmail("");
      await loadData();
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeMember = async (targetUid: string) => {
    if (!user?.companyId || submitting) {
      return;
    }
    setError(null);
    setStatusMessage(null);
    setSubmitting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/companies/${user.companyId}/members/${targetUid}`, {
        method: "DELETE",
        credentials: "include",
        headers,
      });
      const data = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "Unable to revoke HR access.");
        return;
      }
      setStatusMessage("HR company membership access revoked cleanly.");
      await loadData();
    } finally {
      setSubmitting(false);
    }
  };

  if (!user || user.role !== "COMPANY_ADMIN" || !user.companyId) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">Company Administration</h1>
        <p className="mt-2 text-sm text-slate-600">
          Access restricted to active Company Administrators of a verified organization.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      <header className="rounded-2xl border border-indigo-900/30 bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 p-6 text-white shadow-lg sm:p-8">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-cyan-300 uppercase">
          <Building2 className="h-4 w-4" aria-hidden="true" />
          Tenant Isolation Control
        </p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl">
          Company Administration
        </h1>
        <p className="mt-1 text-sm text-slate-200">
          Manage corporate HR invitations and active company memberships for{" "}
          <span className="font-mono text-cyan-200">{user.companyId}</span>.
        </p>
      </header>

      {error ? <AlertBanner tone="error" message={error} /> : null}
      {statusMessage ? <AlertBanner tone="success" message={statusMessage} /> : null}
      {createdToken ? (
        <AlertBanner
          tone="success"
          title="One-time HR invite token generated"
          message={`Share securely with the invited HR user: ${createdToken}`}
        />
      ) : null}

      <section
        aria-labelledby="invite-hr-heading"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <MailPlus className="h-5 w-5 text-indigo-700" aria-hidden="true" />
          <h2 id="invite-hr-heading" className="text-lg font-bold text-slate-900">
            Invite HR Professional
          </h2>
        </div>
        <form onSubmit={handleInvite} className="mt-4 flex flex-wrap gap-3">
          <div className="min-w-[260px] flex-1">
            <label htmlFor="hr-invite-email" className="sr-only">
              Corporate HR email
            </label>
            <input
              id="hr-invite-email"
              type="email"
              required
              placeholder="hr.person@yourverifieddomain.com"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2.5 text-sm focus:bg-white"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-800 disabled:opacity-60"
          >
            Send HR invite
          </button>
        </form>
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <section
          aria-labelledby="members-heading"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-indigo-700" aria-hidden="true" />
            <h2 id="members-heading" className="text-lg font-bold text-slate-900">
              Active Company Members
            </h2>
          </div>
          {loading ? (
            <p role="status" aria-live="polite" className="mt-3 text-sm text-slate-600">
              Loading members...
            </p>
          ) : members.length === 0 ? (
            <p className="mt-3 text-sm text-slate-600">No members found.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {members.map((member) => (
                <li
                  key={member.uid}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm"
                >
                  <div>
                    <p className="font-bold text-slate-900">{member.name}</p>
                    <p className="text-xs text-slate-600">
                      {member.email} — {member.role}
                    </p>
                  </div>
                  {member.uid !== user.uid ? (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleRevokeMember(member.uid)}
                      className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                    >
                      Revoke access
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          aria-labelledby="invites-list-heading"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <h2 id="invites-list-heading" className="text-lg font-bold text-slate-900">
            Issued Invitations
          </h2>
          {invites.length === 0 ? (
            <p className="mt-3 text-sm text-slate-600">No invitations issued yet.</p>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {invites.map((inv) => (
                <li
                  key={inv.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm"
                >
                  <p className="font-bold text-slate-900">{inv.invitedEmail}</p>
                  <p className="text-xs text-slate-600">
                    Role: {inv.targetRole} | Status: {inv.status}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
