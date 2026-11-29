import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { CandidateConsentPanel } from "@/components/consent/CandidateConsentPanel";
import { HrConsentPanel } from "@/components/consent/HrConsentPanel";

const mockAuthState = vi.hoisted(() => ({
  role: "CANDIDATE" as "CANDIDATE" | "HR",
  companyId: null as string | null,
}));

vi.mock("@/components/auth/AuthProvider", () => ({
  useAuth: () => ({
    user: {
      uid: "u-consent-test",
      name: "Test User",
      email: "user@example.com",
      status: "ACTIVE",
      emailVerified: true,
      role: mockAuthState.role,
      companyId: mockAuthState.companyId,
      membershipStatus: mockAuthState.companyId ? "ACTIVE" : "NONE",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    firebaseUser: null,
    isLoading: false,
    configError: null,
    authNotice: null,
    refreshSession: vi.fn(),
    resendVerification: vi.fn(),
    logout: vi.fn(),
  }),
}));

describe("Phase 4 Consent & HR Review UI Accessibility (WCAG 2.1 AA)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders CandidateConsentPanel and HrConsentPanel without axe violations", async () => {
    mockAuthState.role = "CANDIDATE";
    mockAuthState.companyId = null;
    const candFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ consentRequests: [], accessHistory: [] }),
    });
    vi.stubGlobal("fetch", candFetch);

    const { container: candContainer, unmount } = render(<CandidateConsentPanel />);
    expect(await screen.findByRole("heading", { name: /candidate consent/i })).toBeInTheDocument();
    await waitFor(() => expect(candFetch).toHaveBeenCalledTimes(2));
    const candResults = await axe.run(candContainer, { rules: { region: { enabled: false } } });
    expect(candResults.violations).toEqual([]);
    unmount();

    mockAuthState.role = "HR";
    mockAuthState.companyId = "co-a";
    const hrFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ consentRequests: [] }),
    });
    vi.stubGlobal("fetch", hrFetch);

    const { container: hrContainer } = render(<HrConsentPanel />);
    expect(
      await screen.findByRole("heading", { name: /hr controlled offer review/i }),
    ).toBeInTheDocument();
    await waitFor(() => expect(hrFetch).toHaveBeenCalledTimes(1));
    const hrResults = await axe.run(hrContainer, { rules: { region: { enabled: false } } });
    expect(hrResults.violations).toEqual([]);
  });
});
