import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { FraudReportsPanel } from "@/components/evidence/FraudReportsPanel";
import { CandidateAppealsPanel } from "@/components/evidence/CandidateAppealsPanel";

vi.mock("@/components/auth/AuthProvider", () => ({
  useAuth: () => ({
    user: {
      uid: "cand-a11y",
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

describe("Phase 5 Fraud Reports & Candidate Appeals Accessibility (WCAG 2.1 AA)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders FraudReportsPanel and CandidateAppealsPanel without axe violations", async () => {
    const frFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ fraudReports: [] }),
    });
    vi.stubGlobal("fetch", frFetch);

    const { container: frContainer, unmount } = render(<FraudReportsPanel />);
    expect(await screen.findByRole("heading", { name: /fraud reporting/i })).toBeInTheDocument();
    await waitFor(() => expect(frFetch).toHaveBeenCalledTimes(1));
    const frResults = await axe.run(frContainer, { rules: { region: { enabled: false } } });
    expect(frResults.violations).toEqual([]);
    unmount();

    const apFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ blacklistRecords: [], appeals: [], notifications: [] }),
    });
    vi.stubGlobal("fetch", apFetch);

    const { container: apContainer } = render(<CandidateAppealsPanel />);
    expect(await screen.findByRole("heading", { name: /disputes, appeals/i })).toBeInTheDocument();
    await waitFor(() => expect(apFetch).toHaveBeenCalledTimes(3));
    const apResults = await axe.run(apContainer, { rules: { region: { enabled: false } } });
    expect(apResults.violations).toEqual([]);
  });
});
