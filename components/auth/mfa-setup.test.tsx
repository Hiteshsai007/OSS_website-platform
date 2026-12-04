import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MfaSetup } from "./mfa-setup";

const { listFactors, enroll, challenge, verify } = vi.hoisted(() => ({
  listFactors: vi.fn(), enroll: vi.fn(), challenge: vi.fn(), verify: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({
  createSupabaseBrowserClient: () => ({ auth: { mfa: { listFactors, enroll, challenge, verify } } }),
}));

describe("MfaSetup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listFactors.mockResolvedValue({ data: { all: [], totp: [] }, error: null });
  });

  it.each([
    ["raw SVG data URL with a trailing newline", 'data:image/svg+xml;utf-8,<svg fill="#fff"></svg>\n', 'data:image/svg+xml;utf-8,%3Csvg%20fill%3D%22%23fff%22%3E%3C%2Fsvg%3E%0A'],
    ["raw SVG", '<svg></svg>\n', 'data:image/svg+xml;utf-8,%3Csvg%3E%3C%2Fsvg%3E%0A'],
    ["encoded SVG data URL", 'data:image/svg+xml;utf-8,%3Csvg%3E%3C%2Fsvg%3E', 'data:image/svg+xml;utf-8,%3Csvg%3E%3C%2Fsvg%3E'],
    ["base64 data URL", 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='],
  ])("renders an enrollment QR code from %s", async (_description, qrCode, expected) => {
    enroll.mockResolvedValue({
      data: { id: "test-factor", totp: { qr_code: qrCode, secret: "TEST-SETUP-KEY" } },
      error: null,
    });
    render(<MfaSetup />);
    fireEvent.click(await screen.findByRole("button", { name: "Set up authenticator" }));
    const image = await screen.findByRole("img", { name: "Authenticator enrollment QR code" });
    expect(image.getAttribute("src")).toBe(expected);
    expect(screen.getByText("TEST-SETUP-KEY")).toBeInTheDocument();
    // The Stepper shows the QR step first; the verification form lives on the
    // next step, so advance before asserting on it.
    fireEvent.click(screen.getByRole("button", { name: "Continue to verify" }));
    expect(screen.getByRole("button", { name: "Verify and enable MFA" })).toBeInTheDocument();
  });
});
