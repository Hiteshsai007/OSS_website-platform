import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthForm } from "./auth-form";

const pushMock = vi.fn();
const refreshMock = vi.fn();
const signInWithOAuthMock = vi.fn();
const fetchMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    refresh: refreshMock,
  }),
}));

vi.mock("@/lib/supabase/client", () => ({
  createSupabaseBrowserClient: () => ({
    auth: {
      signInWithOAuth: signInWithOAuthMock,
    },
  }),
}));

describe("AuthForm", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    fetchMock.mockReset();
    signInWithOAuthMock.mockReset();
    pushMock.mockReset();
    refreshMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("re-enables sign-in automatically after the 15-minute failed-attempt cooldown", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({
        success: false,
        data: null,
        error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password." },
      }),
    });

    render(<AuthForm mode="login" redirectTo="/dashboard" />);

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "student@svit.edu.in" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "wrongpass1" },
    });

    const submitButton = screen.getByRole("button", { name: "Sign in" });

    for (let i = 0; i < 5; i += 1) {
      await act(async () => {
        fireEvent.submit(submitButton.closest("form")!);
      });
    }

    expect(submitButton).toBeDisabled();
    expect(screen.getByText(/temporarily paused for 15 minutes/i)).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(15 * 60 * 1000);
    });

    expect(submitButton).not.toBeDisabled();
  });

  it("links register consent checkbox to the public /privacy page and blocks OAuth without consent", () => {
    render(<AuthForm mode="register" redirectTo="/dashboard" />);

    expect(screen.getByRole("link", { name: /Privacy & DPDP Notice/i })).toHaveAttribute(
      "href",
      "/privacy",
    );

    fireEvent.click(screen.getByRole("button", { name: "GitHub" }));
    expect(signInWithOAuthMock).not.toHaveBeenCalled();
    expect(screen.getByText(/Accept the Terms and Privacy Notice/i)).toBeInTheDocument();
  });

  it("offers verification resend immediately after pending email registration", async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: async () => ({
          success: true,
          data: {
            registered: true,
            verificationRequired: true,
            message: "Account created. Check your inbox and click the verification link before signing in.",
          },
          error: null,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: { sent: true },
          error: null,
        }),
      });

    render(<AuthForm mode="register" redirectTo="/dashboard" />);

    fireEvent.change(screen.getByLabelText("Full name"), {
      target: { value: "Tarun N" },
    });
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "tarun@svit.edu.in" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "Password123" },
    });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "Password123" },
    });
    fireEvent.click(screen.getByRole("checkbox"));

    await act(async () => {
      fireEvent.submit(screen.getByRole("button", { name: "Create account" }).closest("form")!);
    });

    const resendBtn = screen.getByRole("button", { name: "Resend verification email" });
    expect(resendBtn).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(resendBtn);
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/auth/resend-verification",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining("tarun@svit.edu.in"),
      }),
    );
  });

  it("does not block sign-in when captchaMode is disabled even with Turnstile site key configured", async () => {
    const previousKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
    try {
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: { redirectTo: "/dashboard" },
          error: null,
        }),
      });

      render(<AuthForm captchaMode="disabled" mode="login" redirectTo="/dashboard" />);

      const submitButton = screen.getByRole("button", { name: "Sign in" });
      expect(submitButton).not.toBeDisabled();

      fireEvent.change(screen.getByLabelText("Email address"), {
        target: { value: "student@svit.edu.in" },
      });
      fireEvent.change(screen.getByLabelText("Password"), {
        target: { value: "Password123" },
      });

      await act(async () => {
        fireEvent.submit(submitButton.closest("form")!);
      });

      expect(fetchMock).toHaveBeenCalledWith(
        "/api/auth/login",
        expect.objectContaining({
          method: "POST",
          body: expect.stringContaining('"turnstileToken":null'),
        }),
      );
    } finally {
      if (previousKey === undefined) {
        delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
      } else {
        process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = previousKey;
      }
    }
  });

  it("only requires Turnstile in adaptive mode after server returns BOT_VERIFICATION_FAILED", async () => {
    const previousKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
    try {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({
          success: false,
          data: null,
          error: {
            code: "BOT_VERIFICATION_FAILED",
            message: "Bot verification failed.",
          },
        }),
      });

      render(<AuthForm captchaMode="adaptive" mode="login" redirectTo="/dashboard" />);

      const submitButton = screen.getByRole("button", { name: "Sign in" });
      expect(submitButton).not.toBeDisabled();

      fireEvent.change(screen.getByLabelText("Email address"), {
        target: { value: "student@svit.edu.in" },
      });
      fireEvent.change(screen.getByLabelText("Password"), {
        target: { value: "Password123" },
      });

      await act(async () => {
        fireEvent.submit(submitButton.closest("form")!);
      });

      expect(screen.getByText(/Additional security verification is required/i)).toBeInTheDocument();
      expect(submitButton).toBeDisabled();
    } finally {
      if (previousKey === undefined) {
        delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
      } else {
        process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = previousKey;
      }
    }
  });
});
