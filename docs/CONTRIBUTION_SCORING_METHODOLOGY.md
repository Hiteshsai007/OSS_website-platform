# Contribution Scoring Methodology (`v1`)

This document defines the transparent, versioned methodology used by the OSS Club platform to calculate verified contributor scores, publish historical leaderboard snapshots, and issue automated achievements.

## Guiding Principles

1. **Verified work only — never raw commit counts.** Commit counts are easy to game and fail to reflect meaningful collaboration. Raw commits are never ingested or scored.
2. **Idempotent deduplication.** Every scorable activity produces a single immutable event keyed by `(source_type, source_ref)` in `public.contribution_score_events`. Re-running scoring jobs never double-counts prior work.
3. **Identity-change safety.** GitHub activity is matched against a contributor's verified `github_accounts` record only while that account link was active (never after `disconnected_at`). Once an event `(source_type, source_ref)` is attributed to a user, it is never re-attributed or double-counted if a GitHub username or linked account later changes.
4. **Opt-out and privacy first.** Contributors control `profiles.leaderboard_visible` and `profiles.profile_visibility` at any time. Opting out immediately hides the contributor from public leaderboards (including historical snapshots) via row-level security without erasing their private contribution history or project credit.

## Verified Activity Weights (`v1`)

| Activity Source | `source_type` | Base Points | Daily UTC Cap | Verification Rule |
|---|---|---:|---:|---|
| Merged Pull Request | `merged_pr` | 30 | 3 / day (90 pts) | Merged PR in a synced, non-private, non-deleted OSS Club repository (`github_work_items`). |
| Substantive Code Review | `pr_review` | 12 | 5 / day (60 pts) | Pull request review (`approved`, `changes_requested`, or `commented`) where `lower(reviewer_login) <> lower(author_login)`. |
| Approved Issue Contribution | `approved_contribution_request` | 15 | 3 / day (45 pts) | Maintainer-approved contribution request (`contribution_requests.status = 'approved'`). |
| Completed Project Task | `completed_project_task` | 10 | 4 / day (40 pts) | Assigned project board task moved to `done` (`project_tasks`). |
| Verified Event Attendance | `event_attendance` | 8 | 2 / day (16 pts) | Organizer-marked attendance (`event_registrations.status = 'attended'`) on a non-cancelled event. |
| Verified Event Certificate | `event_certificate` | 10 | 2 / day (20 pts) | Issued, non-revoked event certificate (`certificates.status = 'issued'`). |

Events exceeding a daily UTC category cap are still recorded for transparency with `points_awarded = 0` and `cap_reason = 'daily_category_cap'`.

## Historical Snapshots

Recalculation runs on a scheduled basis via `/api/cron/recalculate-scores` (`.github/workflows/recalculate-scores.yml`) and can also be triggered by MFA-verified leadership (`leaderboard.manage`):

- **All-time (`all_time` / `all-time`)**: Cumulative verified score across all recorded events.
- **Monthly (`monthly` / `YYYY-MM`)**: Verified events occurring within the UTC calendar month.
- **Yearly (`yearly` / `YYYY`)**: Verified events occurring within the UTC calendar year.

Prior published snapshots for the same period are retained with `status = 'superseded'` for auditability, while the latest snapshot for each period has `status = 'published'`.

## Achievements

- **Automated achievements** are evaluated deterministically during recalculation from verified `contribution_score_events` thresholds (e.g., first merged PR, five merged PRs, three peer reviews, three attended events, 100 verified points) and issued by `OSS Club Verification Engine`.
- **Manual achievements** can be created and awarded only by MFA-verified leadership holding `achievements.manage`, with explicit issuer attribution, description, optional HTTPS evidence URL, and auditable revocation history.
- Recipients can adjust individual achievement visibility (`public`, `members`, or `private`) from `/dashboard/contributions`, and visibility never exceeds the recipient's overall `profile_visibility`.
