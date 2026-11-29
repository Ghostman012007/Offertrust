import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { CompanyVerificationPanel } from "@/components/companies/CompanyVerificationPanel";
import { CompanyAdminPanel } from "@/components/companies/CompanyAdminPanel";
import { PlatformAdminPanel } from "@/components/admin/PlatformAdminPanel";

const mockAuthState = vi.hoisted(() => ({
  role: "HR" as "HR" | "COMPANY_ADMIN" | "PLATFORM_ADMIN",
  companyId: null as string | null,
}));

vi.mock("@/components/auth/AuthProvider", () => ({
  useAuth: () => ({
    user: {
      uid: "u-test",
      name: "Test Actor",
      email: "actor@acme.com",
      status: "ACTIVE",
      emailVerified: true,
      role: mockAuthState.role,
      companyId: mockAuthState.companyId,
      membershipStatus: mockAuthState.companyId ? "ACTIVE" : "UNASSIGNED",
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

async function expectNoAxeViolations(container: HTMLElement): Promise<void> {
  const results = await axe.run(container, {
    rules: { region: { enabled: false } },
  });
  expect(results.violations).toEqual([]);
}

describe("Phase 2 Company & Admin UI Accessibility", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders CompanyVerificationPanel without axe violations", async () => {
    mockAuthState.role = "HR";
    mockAuthState.companyId = null;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ companies: [] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(<CompanyVerificationPanel />);
    expect(
      await screen.findByRole("heading", { name: /company verification/i }),
    ).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await expectNoAxeViolations(container);
  });

  it("renders CompanyAdminPanel and PlatformAdminPanel without axe violations", async () => {
    mockAuthState.role = "COMPANY_ADMIN";
    mockAuthState.companyId = "co_1";
    const adminFetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ members: [], invitations: [] }),
    });
    vi.stubGlobal("fetch", adminFetchMock);

    const { container: caContainer, unmount } = render(<CompanyAdminPanel />);
    expect(
      await screen.findByRole("heading", { name: /company administration/i }),
    ).toBeInTheDocument();
    await waitFor(() => expect(adminFetchMock).toHaveBeenCalledTimes(2));
    await expectNoAxeViolations(caContainer);
    unmount();

    mockAuthState.role = "PLATFORM_ADMIN";
    mockAuthState.companyId = null;
    const paFetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        companies: [],
        fraudReports: [],
        evidenceBundles: [],
        appeals: [],
      }),
    });
    vi.stubGlobal("fetch", paFetchMock);

    const { container: paContainer } = render(<PlatformAdminPanel />);
    expect(
      await screen.findByRole("heading", { name: /platform administration/i }),
    ).toBeInTheDocument();
    await waitFor(() => expect(paFetchMock).toHaveBeenCalledTimes(4));
    await expectNoAxeViolations(paContainer);
  });
});
