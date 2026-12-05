import {
  AlertTriangle,
  BadgeCheck,
  Clock,
  GraduationCap,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/components/ui/cn";
import type {
  PrivateMembershipStatus,
  PublicMembershipBadge,
} from "@/lib/verification-badges";

export interface VerificationBadgesProps {
  githubVerified: boolean;
  githubUsername?: string | null;
  membershipBadge?: PublicMembershipBadge;
  /**
   * Optional private membership status — ONLY rendered when `showInactiveStatus`
   * is explicitly `true` (e.g. authenticated self-view on `/dashboard`).
   * Never pass or enable this on public routes.
   */
  privateMembershipStatus?: PrivateMembershipStatus;
  showInactiveStatus?: boolean;
  size?: "sm" | "md";
  className?: string;
}

const inactiveStatusMeta: Partial<
  Record<
    PrivateMembershipStatus,
    {
      label: string;
      tooltip: string;
      toneClass: string;
      Icon: typeof AlertTriangle;
    }
  >
> = {
  expired: {
    label: "Membership Expired",
    tooltip:
      "Your OSS Club membership term has expired. Renew your membership to restore the active OSS Club Member badge.",
    toneClass: "border-warning/40 bg-warning-bg text-warning-fg",
    Icon: Clock,
  },
  suspended: {
    label: "Membership Suspended",
    tooltip:
      "Your OSS Club membership is currently suspended and the active OSS Club Member badge is inactive.",
    toneClass: "border-danger/40 bg-danger-bg text-danger-fg",
    Icon: ShieldAlert,
  },
  revoked: {
    label: "Membership Revoked",
    tooltip:
      "Your OSS Club membership has been revoked and the active OSS Club Member badge is inactive.",
    toneClass: "border-danger/40 bg-danger-bg text-danger-fg",
    Icon: ShieldAlert,
  },
  pending: {
    label: "Membership Pending",
    tooltip: "Your OSS Club membership application is awaiting approval.",
    toneClass: "border-border bg-surface-elevated text-muted",
    Icon: Clock,
  },
  approved: {
    label: "Membership Approved",
    tooltip: "Your OSS Club membership has been approved and is awaiting activation.",
    toneClass: "border-border bg-surface-elevated text-muted",
    Icon: Clock,
  },
};

export function VerificationBadges({
  githubVerified,
  githubUsername = null,
  membershipBadge = "none",
  privateMembershipStatus,
  showInactiveStatus = false,
  size = "md",
  className,
}: VerificationBadgesProps) {
  const pillSize =
    size === "sm"
      ? "gap-1 px-2 py-0.5 text-[11px] leading-4"
      : "gap-1.5 px-2.5 py-1 text-xs leading-4";
  const iconSize = size === "sm" ? "size-3" : "size-3.5";

  // Private inactive status only displays when explicitly enabled on private views
  // AND when the user is not currently an active member or alumni.
  const inactiveMeta =
    showInactiveStatus &&
    membershipBadge === "none" &&
    privateMembershipStatus
      ? inactiveStatusMeta[privateMembershipStatus]
      : undefined;

  if (!githubVerified && membershipBadge === "none" && !inactiveMeta) {
    return null;
  }

  const githubTooltip = githubUsername
    ? `GitHub Verified — confirmed OAuth ownership of @${githubUsername}`
    : "GitHub Verified — confirmed GitHub OAuth account ownership";

  return (
    <span
      aria-label="Verification status"
      className={cn("inline-flex flex-wrap items-center gap-1.5", className)}
      role="group"
    >
      {githubVerified ? (
        <span
          aria-label={githubTooltip}
          className={cn(
            "inline-flex items-center rounded-full border border-accent-fg/40 bg-accent/10 font-medium text-accent-fg",
            pillSize,
          )}
          title={githubTooltip}
        >
          <BadgeCheck aria-hidden="true" className={cn("shrink-0", iconSize)} />
          <span>GitHub Verified</span>
        </span>
      ) : null}

      {membershipBadge === "member" ? (
        <span
          aria-label="OSS Club Member — approved active official Open Source Software Club member"
          className={cn(
            "inline-flex items-center rounded-full border border-success/40 bg-success-bg font-medium text-success-fg",
            pillSize,
          )}
          title="OSS Club Member — approved active official Open Source Software Club member"
        >
          <ShieldCheck aria-hidden="true" className={cn("shrink-0", iconSize)} />
          <span>OSS Club Member</span>
        </span>
      ) : null}

      {membershipBadge === "alumni" ? (
        <span
          aria-label="OSS Club Alumni — former active Open Source Software Club member"
          className={cn(
            "inline-flex items-center rounded-full border border-border bg-surface-elevated font-medium text-foreground",
            pillSize,
          )}
          title="OSS Club Alumni — former active Open Source Software Club member"
        >
          <GraduationCap aria-hidden="true" className={cn("shrink-0", iconSize)} />
          <span>Alumni</span>
        </span>
      ) : null}

      {inactiveMeta ? (
        <span
          aria-label={inactiveMeta.tooltip}
          className={cn(
            "inline-flex items-center rounded-full border font-medium",
            inactiveMeta.toneClass,
            pillSize,
          )}
          title={inactiveMeta.tooltip}
        >
          <inactiveMeta.Icon aria-hidden="true" className={cn("shrink-0", iconSize)} />
          <span>{inactiveMeta.label}</span>
        </span>
      ) : null}
    </span>
  );
}
