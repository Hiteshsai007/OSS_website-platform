// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { VerificationBadges } from "@/components/ui/verification-badges";

describe("VerificationBadges", () => {
  it("renders GitHub Verified independently for external contributors", () => {
    render(
      <VerificationBadges
        githubUsername="external-dev"
        githubVerified
        membershipBadge="none"
      />,
    );

    const ghBadge = screen.getByText("GitHub Verified");
    expect(ghBadge).toBeInTheDocument();
    expect(ghBadge.closest("span[title]")).toHaveAttribute(
      "title",
      "GitHub Verified — confirmed OAuth ownership of @external-dev",
    );
    expect(screen.queryByText("OSS Club Member")).not.toBeInTheDocument();
    expect(screen.queryByText("Alumni")).not.toBeInTheDocument();
  });

  it("renders OSS Club Member independently when GitHub is not verified", () => {
    render(
      <VerificationBadges githubVerified={false} membershipBadge="member" />,
    );

    expect(screen.getByText("OSS Club Member")).toBeInTheDocument();
    expect(screen.queryByText("GitHub Verified")).not.toBeInTheDocument();
  });

  it("renders both independent badges for GitHub-verified active members", () => {
    render(
      <VerificationBadges
        githubUsername="ada-gh"
        githubVerified
        membershipBadge="member"
      />,
    );

    expect(screen.getByText("GitHub Verified")).toBeInTheDocument();
    expect(screen.getByText("OSS Club Member")).toBeInTheDocument();
  });

  it("renders Alumni independently alongside GitHub Verified without active OSS Club Member badge", () => {
    render(
      <VerificationBadges
        githubUsername="alumni-dev"
        githubVerified
        membershipBadge="alumni"
      />,
    );

    expect(screen.getByText("GitHub Verified")).toBeInTheDocument();
    expect(screen.getByText("Alumni")).toBeInTheDocument();
    expect(screen.queryByText("OSS Club Member")).not.toBeInTheDocument();
  });

  it("never leaks private suspended/revoked/expired statuses when showInactiveStatus is false (public routes)", () => {
    render(
      <VerificationBadges
        githubVerified
        membershipBadge="none"
        privateMembershipStatus="suspended"
      />,
    );

    expect(screen.getByText("GitHub Verified")).toBeInTheDocument();
    expect(screen.queryByText(/suspended/i)).not.toBeInTheDocument();
    expect(screen.queryByText("OSS Club Member")).not.toBeInTheDocument();
  });

  it("shows clear inactive status on private/self views (expired, suspended, revoked) while preserving independent GitHub Verified", () => {
    const { rerender } = render(
      <VerificationBadges
        githubVerified
        membershipBadge="none"
        privateMembershipStatus="expired"
        showInactiveStatus
      />,
    );
    expect(screen.getByText("GitHub Verified")).toBeInTheDocument();
    expect(screen.getByText("Membership Expired")).toBeInTheDocument();
    expect(screen.queryByText("OSS Club Member")).not.toBeInTheDocument();

    rerender(
      <VerificationBadges
        githubVerified
        membershipBadge="none"
        privateMembershipStatus="suspended"
        showInactiveStatus
      />,
    );
    expect(screen.getByText("GitHub Verified")).toBeInTheDocument();
    expect(screen.getByText("Membership Suspended")).toBeInTheDocument();

    rerender(
      <VerificationBadges
        githubVerified
        membershipBadge="none"
        privateMembershipStatus="revoked"
        showInactiveStatus
      />,
    );
    expect(screen.getByText("GitHub Verified")).toBeInTheDocument();
    expect(screen.getByText("Membership Revoked")).toBeInTheDocument();
  });

  it("renders nothing when no badges apply", () => {
    const { container } = render(
      <VerificationBadges githubVerified={false} membershipBadge="none" />,
    );
    expect(container.firstChild).toBeNull();
  });
});
