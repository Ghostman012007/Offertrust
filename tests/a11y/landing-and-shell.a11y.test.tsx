import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import axe from "axe-core";
import HomePage from "@/app/page";
import { AppShell } from "@/components/layout/AppShell";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/",
}));

vi.mock("@/components/auth/AuthProvider", () => ({
  useAuth: () => ({
    user: null,
    firebaseUser: null,
    isLoading: false,
    configError: null,
    authNotice: null,
    refreshSession: vi.fn(),
    resendVerification: vi.fn(),
    logout: vi.fn(),
  }),
}));

describe("Landing & AppShell Accessibility (WCAG 2.1 AA)", () => {
  it("renders AppShell and HomePage without axe violations", async () => {
    const { container } = render(
      <AppShell>
        <HomePage />
      </AppShell>,
    );
    expect(screen.getByRole("link", { name: /skip to main content/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });
});
