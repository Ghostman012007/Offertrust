import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { RegisterForm } from "@/components/auth/RegisterForm";
import { LoginForm } from "@/components/auth/LoginForm";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";
import { AlertBanner } from "@/components/ui/AlertBanner";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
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

async function expectNoAxeViolations(container: HTMLElement): Promise<void> {
  const results = await axe.run(container, {
    rules: {
      region: { enabled: false },
    },
  });
  expect(results.violations).toEqual([]);
}

describe("Authentication UI Accessibility (WCAG 2.1 AA)", () => {
  it("renders RegisterForm without axe violations and omits admin roles", async () => {
    const { container } = render(<RegisterForm />);
    expect(screen.getByRole("heading", { name: /create your offertrust account/i })).toBeVisible();
    expect(screen.getByLabelText(/full name/i)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /candidate/i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /hr professional/i })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /admin/i })).not.toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: /show password/i });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");

    await expectNoAxeViolations(container);
  });

  it("renders LoginForm without axe violations", async () => {
    const { container } = render(<LoginForm />);
    expect(screen.getByRole("heading", { name: /sign in to offertrust/i })).toBeVisible();
    expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it("renders ForgotPasswordForm and AlertBanner without axe violations", async () => {
    const { container } = render(
      <div>
        <AlertBanner tone="error" title="Session expired" message="Please sign in again." />
        <ForgotPasswordForm />
      </div>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/session expired/i);
    await expectNoAxeViolations(container);
  });
});
