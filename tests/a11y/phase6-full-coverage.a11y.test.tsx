import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import DashboardPage from "@/app/(dashboard)/dashboard/page";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import { CandidateOffersPanel } from "@/components/offers/CandidateOffersPanel";
import { CompanyAdminPanel } from "@/components/companies/CompanyAdminPanel";
import { PlatformAdminPanel } from "@/components/admin/PlatformAdminPanel";
import { HrConsentPanel } from "@/components/consent/HrConsentPanel";
import type { UserProfile } from "@/types/user";

let authState: {
  user: UserProfile | null;
  firebaseUser: { getIdToken: () => Promise<string>; emailVerified: boolean } | null;
  isLoading: boolean;
  configError: string | null;
  authNotice: string | null;
  refreshSession: ReturnType<typeof vi.fn>;
  resendVerification: ReturnType<typeof vi.fn>;
  logout: ReturnType<typeof vi.fn>;
} = {
  user: null,
  firebaseUser: null,
  isLoading: false,
  configError: null,
  authNotice: null,
  refreshSession: vi.fn(),
  resendVerification: vi.fn(),
  logout: vi.fn(),
};

let searchParamsMock = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/dashboard",
  useSearchParams: () => searchParamsMock,
}));

vi.mock("@/components/auth/AuthProvider", () => ({
  useAuth: () => authState,
}));

vi.mock("@/lib/adapters/firebase-client", () => ({
  verifyClientResetCode: vi.fn(async () => "alice@example.com"),
  confirmClientPasswordReset: vi.fn(async () => undefined),
  mapFirebaseAuthClientError: (err: unknown) =>
    err instanceof Error ? err.message : "Authentication request failed.",
}));

function makeUser(overrides: Partial<UserProfile>): UserProfile {
  return {
    uid: "u-1",
    name: "Alice User",
    email: "alice@example.com",
    status: "ACTIVE",
    emailVerified: true,
    role: "CANDIDATE",
    companyId: null,
    membershipStatus: "NONE",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

async function expectNoAxeViolations(container: HTMLElement): Promise<void> {
  const results = await axe.run(container, { rules: { region: { enabled: false } } });
  expect(results.violations).toEqual([]);
}

describe("Phase 6 WCAG 2.1 AA Accessibility & UI States (Loading/Empty/Error/Success)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    searchParamsMock = new URLSearchParams();
  });

  it("renders DashboardPage across loading, unauthenticated, HR warning, validation error, and success states without axe violations", async () => {
    // 1. Loading state
    authState = {
      user: null,
      firebaseUser: null,
      isLoading: true,
      configError: null,
      authNotice: null,
      refreshSession: vi.fn(),
      resendVerification: vi.fn(),
      logout: vi.fn(),
    };
    const { container, rerender, unmount } = render(<DashboardPage />);
    expect(screen.getByText(/Verifying authenticated session/i)).toBeInTheDocument();
    await expectNoAxeViolations(container);

    // 2. Unauthenticated fallback with resend verification
    authState = {
      ...authState,
      isLoading: false,
      authNotice: "Your session expired.",
      firebaseUser: { getIdToken: async () => "t", emailVerified: false },
    };
    rerender(<DashboardPage />);
    expect(screen.getByRole("heading", { name: /Authentication required/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Resend verification email/i })).toBeInTheDocument();
    await expectNoAxeViolations(container);

    // 3. Authenticated unassigned HR -> validation error & profile save success
    const refreshMock = vi.fn().mockResolvedValue(undefined);
    authState = {
      ...authState,
      user: makeUser({ uid: "hr-1", role: "HR", membershipStatus: "UNASSIGNED" }),
      firebaseUser: { getIdToken: async () => "tok-hr", emailVerified: true },
      authNotice: null,
      refreshSession: refreshMock,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ user: makeUser({ uid: "hr-1", name: "Alice Updated" }) }),
      }),
    );
    rerender(<DashboardPage />);
    expect(screen.getByText(/Restricted HR privilege status/i)).toBeInTheDocument();

    // Validation error state
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: "A" } });
    fireEvent.click(screen.getByRole("button", { name: /save profile/i }));
    expect(await screen.findByText(/Name must be at least 2 characters/i)).toBeInTheDocument();

    // Success state
    fireEvent.change(screen.getByLabelText(/full name/i), {
      target: { value: "Alice Updated" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save profile/i }));
    expect(await screen.findByText(/Profile name updated/i)).toBeInTheDocument();
    await expectNoAxeViolations(container);
    unmount();
  });

  it("renders ResetPasswordForm error & validated reset form without axe violations", async () => {
    // Missing oobCode error state
    const { container, unmount } = render(<ResetPasswordForm />);
    expect(await screen.findByText(/Missing password reset token/i)).toBeInTheDocument();
    await expectNoAxeViolations(container);
    unmount();

    // Valid oobCode -> success flow
    searchParamsMock = new URLSearchParams("oobCode=valid-reset-code-123");
    const { container: validContainer } = render(<ResetPasswordForm />);
    expect(
      await screen.findByText(/Resetting password for alice@example\.com/i),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "NewPass123!" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "NewPass123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /update password/i }));
    expect(await screen.findByText(/Your password has been updated/i)).toBeInTheDocument();
    await expectNoAxeViolations(validContainer);
  });

  it("verifies empty, error, and loading UI states on CandidateOffersPanel, CompanyAdminPanel, HrConsentPanel, and PlatformAdminPanel", async () => {
    // CandidateOffersPanel empty + upload missing file validation error
    authState = {
      user: makeUser({ role: "CANDIDATE" }),
      firebaseUser: null,
      isLoading: false,
      configError: null,
      authNotice: null,
      refreshSession: vi.fn(),
      resendVerification: vi.fn(),
      logout: vi.fn(),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ offers: [] }) }),
    );
    const { unmount: unmountOffers } = render(<CandidateOffersPanel />);
    expect(await screen.findByText(/No offer letters uploaded yet/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /upload & verify offer/i }));
    expect(await screen.findByText(/Please select a PDF offer letter/i)).toBeInTheDocument();
    unmountOffers();

    // CompanyAdminPanel empty + API error fallback
    authState = {
      ...authState,
      user: makeUser({ role: "COMPANY_ADMIN", companyId: "co-1", membershipStatus: "ACTIVE" }),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ error: { message: "Forbidden tenant check." } }),
      }),
    );
    const { unmount: unmountCoAdmin } = render(<CompanyAdminPanel />);
    expect(await screen.findByText(/Forbidden tenant check/i)).toBeInTheDocument();
    unmountCoAdmin();

    // HrConsentPanel empty state + accessibility
    authState = {
      ...authState,
      user: makeUser({ role: "HR", companyId: "co-1", membershipStatus: "ACTIVE" }),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ consentRequests: [] }) }),
    );
    const { container: hrContainer, unmount: unmountHr } = render(<HrConsentPanel />);
    expect(await screen.findByText(/No consent requests sent yet/i)).toBeInTheDocument();
    await expectNoAxeViolations(hrContainer);
    unmountHr();

    // PlatformAdminPanel error recovery state
    authState = {
      ...authState,
      user: makeUser({ role: "PLATFORM_ADMIN" }),
    };
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline")));
    render(<PlatformAdminPanel />);
    await waitFor(() => {
      expect(
        screen.getByText(/Network error while loading governance queues/i),
      ).toBeInTheDocument();
    });
  });
});
