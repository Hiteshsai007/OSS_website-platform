# Membership Status Privileges

This document is the authoritative per-status privilege matrix for club
membership, implementing PRD §15.3. Enforcement lives in PostgreSQL RPCs
(see the "Enforced by" column); the UI follows the same rules.

## Statuses

| Status | Meaning |
| --- | --- |
| `pending` | Application submitted, awaiting review. |
| `approved` | Application accepted, membership not yet activated. |
| `active` | Current club member within the paid/declared term. |
| `expired` | Term ended; a grace window (`grace_until`) may still apply. |
| `suspended` | Administratively suspended (reversible). |
| `revoked` | Administratively revoked. |
| `alumni` | Former member transitioned to alumni (terminal managed status). |
| `rejected` / `withdrawn` | Application ended before activation. |

## Privilege matrix

| Privilege | Active member | Grace period | Alumni | Suspended / Revoked |
| --- | --- | --- | --- | --- |
| Profile + contributions visible (per profile settings) | ✔ | ✔ | ✔ | Profile retained, privileges off |
| Certificates & designations earned remain attached | ✔ | ✔ | ✔ | ✔ (records are retained) |
| `members`-visibility channels & announcements | ✔ | ✔ | ✖ | ✖ |
| `alumni`-visibility channels & announcements | ✖ | ✖ | ✔ | ✖ |
| `members`-eligibility events | ✔ | ✔ | ✖ | ✖ |
| `alumni`-eligibility events | ✖ | ✖ | ✔ | ✖ |
| `public`/`registered` community features | ✔ | ✔ | ✔ | ✖ (account-level) |
| Member directory: `members`-visibility profiles | ✔ | ✔ | ✔ (alumni view) | ✖ |
| Student-only activities & resources | ✔ | ✔ | ✖ | ✖ |
| Leadership roles | By assignment | By assignment | **Never automatic** | Revoked on transition |
| Administrative permissions (`*.manage`, moderation) | By separate authorization | By separate authorization | **Never automatic** | Revoked on transition |
| Membership renewal | ✔ | ✔ (request) | ✖ (status is terminal) | ✖ |

### Fixed rules (PRD §15.3)

1. **Alumni keep** their profile, contribution history, certificates, and
   designations. Their work remains part of the club's public record subject to
   the profile visibility settings they chose.
2. **Alumni lose** student-only privileges (member-only events, member-only
   channels/announcements, active-member resources) unless a privilege is
   explicitly re-granted.
3. **"Alumni do not receive leadership or administrative permissions
   automatically."** Any leadership or administrative access after transitioning
   to alumni must be an explicit, separate authorization like any other
   non-member grant.
4. Transitioning to `alumni` (or `suspended`/`revoked`) **revokes all active
   leadership assignments and user permissions** and cancels pending renewal
   requests. See `set_managed_membership_status` in
   `supabase/migrations/20261201000005_membership_lifecycle.sql`.

## Tier semantics

- `public` — anyone, including anonymous visitors where the feature allows.
- `registered` — any signed-in user with a confirmed email.
- `members` — **active** memberships only (includes the expiry grace window).
  Alumni do not qualify.
- `alumni` — **alumni** memberships only. Active members do not qualify.
  Community moderators with MFA (`can_moderate_community_mfa()`) can always
  read/post for moderation purposes.

Combined events/channels for members *and* alumni should use `public` or
`registered` visibility/eligibility until a dedicated combined tier exists.

## Where the rules are enforced

| Rule | Enforced by |
| --- | --- |
| Active member test (session-bound) | `is_active_member` (`20261204000003`) |
| Alumni test (session-bound) | `is_alumni_member` (`20261214000008`) |
| Channel read access | `can_read_community_channel` (`20261214000008`) |
| Channel posting | `can_post_in_community_channel` (`20261214000008`) |
| Channel admin validation | `upsert_community_channel` (`20261214000008`) |
| Event registration eligibility | `register_for_event` (`20261214000008`) |
| Member directory visibility | `list_community_member_directory` (`20261204000013`) |
| Alumni directory view | `list_alumni_directory` (`20261214000008`) |
| Activity feed channel filtering | `list_community_activity_feed` (`20261214000008`) |
| Announcement audiences | `20261201000012_announcements.sql` |
| Transition side effects | `set_managed_membership_status` (`20261201000005`) |

Regression coverage lives in `supabase/tests/alumni_privileges.test.sql` and the
membership lifecycle test suites.
