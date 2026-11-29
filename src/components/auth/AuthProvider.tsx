"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { onIdTokenChanged, type User as FirebaseUser } from "firebase/auth";
import {
  ensureFirebaseClientConfig,
  getFirebaseClientAuth,
  sendClientVerificationEmail,
  signOutFirebaseClient,
} from "@/lib/adapters/firebase-client";
import type { UserProfile } from "@/types/user";

interface AuthContextValue {
  user: UserProfile | null;
  firebaseUser: FirebaseUser | null;
  isLoading: boolean;
  configError: string | null;
  authNotice: string | null;
  refreshSession: () => Promise<void>;
  resendVerification: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const fetchServerProfile = useCallback(async (fbUser: FirebaseUser | null) => {
    try {
      const headers: Record<string, string> = {};
      if (fbUser) {
        const token = await fbUser.getIdToken();
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch("/api/auth/me", {
        method: "GET",
        credentials: "include",
        headers,
      });

      if (res.ok) {
        const data = (await res.json()) as { user: UserProfile };
        setUser(data.user);
        setAuthNotice(null);
        return;
      }

      const payload = (await res.json().catch(() => null)) as {
        error?: { code?: string; message?: string };
      } | null;

      setUser(null);
      if (payload?.error?.code === "SESSION_EXPIRED") {
        setAuthNotice("Your session expired. Please sign in again.");
      } else if (payload?.error?.code === "ACCOUNT_SUSPENDED") {
        setAuthNotice("Your account is suspended. Please contact platform support.");
      } else if (payload?.error?.code === "EMAIL_NOT_VERIFIED") {
        setAuthNotice("Please verify your email address to unlock your account.");
      } else {
        setAuthNotice(null);
      }
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};

    ensureFirebaseClientConfig()
      .then((status) => {
        if (!active) {
          return;
        }
        if (status.configIssue || !status.clientConfigured || !status.serverConfigured) {
          setConfigError(
            status.configIssue ??
              "Firebase configuration (.env.local) is incomplete. Configure Client and Admin credentials.",
          );
        } else {
          setConfigError(null);
        }

        if (!status.clientConfigured) {
          setIsLoading(false);
          return;
        }

        const auth = getFirebaseClientAuth();
        unsubscribe = onIdTokenChanged(auth, async (fbUser) => {
          if (!active) {
            return;
          }
          setFirebaseUser(fbUser);
          await fetchServerProfile(fbUser);
          if (active) {
            setIsLoading(false);
          }
        });
      })
      .catch((err) => {
        if (!active) {
          return;
        }
        setConfigError(
          err instanceof Error
            ? err.message
            : "Firebase client configuration is missing. Check environment variables.",
        );
        setIsLoading(false);
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [fetchServerProfile]);

  const refreshSession = useCallback(async () => {
    if (!firebaseUser) {
      await fetchServerProfile(null);
      return;
    }
    await firebaseUser.reload();
    const freshToken = await firebaseUser.getIdToken(true);
    if (firebaseUser.emailVerified) {
      await fetch("/api/auth/session", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: freshToken }),
      });
    }
    await fetchServerProfile(firebaseUser);
  }, [fetchServerProfile, firebaseUser]);

  const resendVerification = useCallback(async () => {
    if (!firebaseUser) {
      throw new Error("Please sign in first to resend the verification email.");
    }
    await sendClientVerificationEmail(firebaseUser);
  }, [firebaseUser]);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "include",
    }).catch(() => undefined);
    await signOutFirebaseClient().catch(() => undefined);
    setUser(null);
    setFirebaseUser(null);
    setAuthNotice(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        firebaseUser,
        isLoading,
        configError,
        authNotice,
        refreshSession,
        resendVerification,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }
  return ctx;
}
