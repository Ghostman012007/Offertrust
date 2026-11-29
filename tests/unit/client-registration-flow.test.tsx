import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { GET as getClientConfig } from "@/app/api/auth/client-config/route";
import { RegisterForm } from "@/components/auth/RegisterForm";

const mockSignUp = vi.fn();
const mockRollback = vi.fn();
let mockConfigError: string | null = null;

vi.mock("@/components/auth/AuthProvider", () => ({
  useAuth: () => ({
    user: null,
    firebaseUser: null,
    isLoading: false,
    configError: mockConfigError,
    authNotice: null,
    refreshSession: vi.fn(),
    resendVerification: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("@/lib/adapters/firebase-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/adapters/firebase-client")>();
  return {
    ...actual,
    signUpWithFirebaseEmail: (...args: Parameters<typeof actual.signUpWithFirebaseEmail>) =>
      mockSignUp(...args),
    rollbackFirebaseSignupUser: (...args: Parameters<typeof actual.rollbackFirebaseSignupUser>) =>
      mockRollback(...args),
  };
});

describe("RegisterForm Resilience & Rollback", () => {
  afterEach(() => {
    mockSignUp.mockReset();
    mockRollback.mockReset();
    mockConfigError = null;
    vi.unstubAllGlobals();
  });

  it("displays Firebase environment setup warning and surfaces configuration errors cleanly", async () => {
    mockConfigError =
      "Firebase is not fully configured in .env.local. Missing Client and Admin keys.";
    const { container } = render(<RegisterForm />);
    expect(screen.getByText(/Firebase environment setup required/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Firebase is not fully configured in \.env\.local/i),
    ).toBeInTheDocument();
    const results = await axe.run(container, { rules: { region: { enabled: false } } });
    expect(results.violations).toEqual([]);
  });

  it("rolls back newly created Firebase Auth user when POST /api/auth/register fails", async () => {
    const createdUser = { uid: "orphan-uid-1" };
    mockSignUp.mockResolvedValue({
      user: createdUser,
      idToken: "mock-id-token",
      verificationEmailSent: true,
    });
    mockRollback.mockResolvedValue(undefined);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({
          error: {
            code: "INTERNAL_ERROR",
            message: "Server registration failed.",
          },
        }),
      }),
    );

    render(<RegisterForm />);
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: "Alice Tester" } });
    fireEvent.change(screen.getByLabelText(/work or personal email/i), {
      target: { value: "alice@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "StrongPass123!" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "StrongPass123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /create account/i }));

    await waitFor(() => {
      expect(mockRollback).toHaveBeenCalledWith(createdUser);
    });
    expect(await screen.findByText(/Server registration failed/i)).toBeInTheDocument();
  });

  it("returns public client config only from GET /api/auth/client-config without leaking server secrets", async () => {
    const prev = { ...process.env };
    try {
      process.env.NEXT_PUBLIC_FIREBASE_API_KEY = "AIzaSyRuntimePublicKey";
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN = "offertrust.firebaseapp.com";
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "offertrust";
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = "offertrust.firebasestorage.app";
      process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID = "999888777";
      process.env.NEXT_PUBLIC_FIREBASE_APP_ID = "1:999888777:web:abc";
      process.env.FIREBASE_PROJECT_ID = "offertrust";
      process.env.FIREBASE_CLIENT_EMAIL = "admin@offertrust.iam.gserviceaccount.com";
      process.env.FIREBASE_PRIVATE_KEY = "-----BEGIN PRIVATE KEY-----\\nSECRET_KEY_VALUE";
      process.env.GEMINI_API_KEY = "GEMINI_TOP_SECRET_VALUE";

      const res = await getClientConfig();
      expect(res.status).toBe(200);
      const raw = await res.text();
      expect(raw).not.toContain("SECRET_KEY_VALUE");
      expect(raw).not.toContain("GEMINI_TOP_SECRET_VALUE");
      expect(raw).not.toContain("admin@offertrust.iam.gserviceaccount.com");
      const data = JSON.parse(raw) as {
        clientConfigured: boolean;
        serverConfigured: boolean;
        clientConfig: Record<string, string>;
      };
      expect(data.clientConfigured).toBe(true);
      expect(data.serverConfigured).toBe(true);
      expect(data.clientConfig.NEXT_PUBLIC_FIREBASE_API_KEY).toBe("AIzaSyRuntimePublicKey");
    } finally {
      process.env = prev;
    }
  });
});
