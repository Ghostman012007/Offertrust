import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { CandidateOffersPanel } from "@/components/offers/CandidateOffersPanel";

vi.mock("@/components/auth/AuthProvider", () => ({
  useAuth: () => ({
    user: {
      uid: "cand-1",
      name: "Alice Candidate",
      email: "alice@example.com",
      status: "ACTIVE",
      emailVerified: true,
      role: "CANDIDATE",
      companyId: null,
      membershipStatus: "NONE",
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

describe("Phase 3 Offer Verification UI Accessibility", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders CandidateOffersPanel without axe violations", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ offers: [] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(<CandidateOffersPanel />);
    expect(
      await screen.findByRole("heading", { name: /offer verification vault/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/select pdf document/i)).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const results = await axe.run(container, {
      rules: { region: { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });
});
