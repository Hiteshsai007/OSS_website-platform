# PRODUCT REQUIREMENTS DOCUMENT (PRD)
**Official Open Source Software Club Website & Platform**
**Sai Vidya Institute of Technology (SVIT), Bengaluru**

| Document information | Details |
|---|---|
| Product | OSS Club Platform |
| Organization | Open Source Software Club |
| Institution | Sai Vidya Institute of Technology |
| Repository | `Open-Source-Software-Club/OSS_website` |
| Document type | Comprehensive Product & Engineering PRD |
| Version | 1.0 |
| Status | Discovery completed – ready for implementation planning |
| Initial deployment | Vercel |
| Backend infrastructure | Supabase |
| Initial domain | Vercel-provided subdomain |
| Delivery strategy | Phased development |
| Product ownership | Open Source Software Club |

---

## 1. Executive Summary

The OSS Club Platform is a centralized digital ecosystem designed to support the operations, development activities, community and public presence of the Open Source Software Club at Sai Vidya Institute of Technology.

The platform will connect three major systems:

1. **Public Website:** The official online presence of the club, showcasing projects, events, contributors, achievements and opportunities.
2. **Member Platform:** A workspace for registered users and approved members to manage profiles, participate in projects, collaborate and track contributions.
3. **Management Platform:** An administrative system for managing club membership, leadership, projects, events, recruitment, announcements, partnerships and platform operations.

All three systems will operate within a unified application and share a common backend infrastructure.

The platform will integrate with GitHub to display real repository information and verify contributor identities. Supabase will manage platform-specific records, authentication, permissions, database operations and file storage.

The platform will follow an open-source development model: the core team will govern architecture, quality and releases, while club members and external contributors can participate through approved GitHub issues and pull requests.

### 1.1 Product Vision

Build a developer-centric open-source ecosystem that makes it easier for students and external developers to discover projects, contribute to real software, collaborate with other developers and participate in the growth of the OSS Club.

### 1.2 Primary Objectives

- Establish a professional online identity for the OSS Club.
- Make club projects and repositories discoverable.
- Encourage contributions from students and external developers.
- Centralize club operations and membership management.
- Provide structured project collaboration.
- Simplify event creation, registration and attendance.
- Maintain transparent contributor recognition.
- Establish sustainable leadership and infrastructure handover.
- Build an extensible platform that can evolve without requiring architectural rewrites.

---

## 2. Product Scope

### 2.1 Three Platform Areas

#### A. Public Website

Accessible without authentication.

Responsibilities:
- Display official club information.
- Showcase projects and GitHub repositories.
- Display events and announcements.
- Introduce core team members.
- Explain contribution guidelines.
- Display achievements and public statistics.
- Provide contact and sponsorship information.
- Allow users to register and discover opportunities.

#### B. Member Platform

Accessible to authenticated users according to permissions.

Responsibilities:
- Manage developer profiles.
- View project opportunities.
- Submit project participation requests.
- Track contribution requests.
- Register for events.
- Participate in permitted community discussions.
- View personal contribution history.
- Access member-specific information.

#### C. Management Platform

Accessible only to authorized administrators and designated role holders.

Responsibilities:
- Manage accounts and memberships.
- Assign leadership positions and permissions.
- Manage projects and events.
- Manage recruitment.
- Moderate discussions.
- Publish announcements.
- Manage sponsor relationships.
- Access analytics and reports.
- Review audit logs.
- Configure platform settings.

### 2.2 Non-Goals

The platform will not include:

- A learning management system.
- A PDF, notes or educational video library.
- A dedicated course or learning-path system.
- Direct one-to-one messaging or group chat.
- Website-based GitHub issue creation or merging.
- Automatic GitHub issue assignment.
- QR-based event attendance.
- A replacement for GitHub repository documentation.
- Microservices architecture during initial development.

Project documentation, event galleries, certificates, recruitment resumes and administrative documents remain within scope. These are operational features, not a learning platform.

---

## 3. User Personas and Access Categories

The platform must distinguish between an account, an official club membership and a verified GitHub identity.

| User category | Description |
|---|---|
| Public Visitor | Anyone visiting the website |
| Registered User | Anyone with a verified platform account |
| SVIT Student | A user whose SVIT email has been verified |
| Club Member | A user with approved official membership |
| External Contributor | A developer contributing through public GitHub repositories |
| Core Team Member | A user assigned an official leadership designation |
| Super Admin | President of the club |
| Faculty Coordinator | Authorized faculty oversight account |
| Sponsor/Partner | External organization represented through public sponsor information; no sponsor login in the initial design |

A user may be an SVIT student, club member and GitHub contributor simultaneously.

These identities must remain independent.

### 3.1 Account Registration

Registration will be open to the public.

Authentication methods:
- Google OAuth.
- Email and password.
- GitHub OAuth.

Requirements:
- Email verification is mandatory.
- Users may create accounts without becoming official club members.
- Official membership requires invitation and approval.
- Student-only features require verified SVIT email status.
- External contributors may register using any verified email.
- Account linking must prevent duplicate GitHub identities.

The actual official SVIT email domain must be confirmed before implementation.

### 3.2 Official Membership Lifecycle

Membership is invitation-based.

Workflow:

1. Authorized administrator nominates or invites a user.
2. User receives an email invitation.
3. User accepts the invitation.
4. Membership enters the approval workflow.
5. Authorized administrator approves or rejects the request.
6. Approved membership becomes active.
7. Membership duration and renewal rules apply.
8. Expired members receive a grace period.
9. After grace-period expiry, member-only permissions are suspended.

Membership statuses:

- Pending
- Approved
- Active
- Rejected
- Withdrawn
- Expired
- Suspended
- Revoked
- Alumni

An account remains active even when membership expires or is revoked.

### 3.3 Student Verification

SVIT student verification will use official email verification.

The platform must not assign student status simply because someone enters an email with an assumed college domain.

Student-only access must be checked by the backend.

---

## 4. Role-Based Access Control

The platform will implement centralized backend-enforced RBAC.

Frontend visibility is not an authorization mechanism.

### 4.1 Official Leadership Roles

| Role | Primary responsibilities |
|---|---|
| President | Overall platform and club administration |
| Vice President | Club operations and delegated management |
| Secretary | Documentation, records and announcements |
| Joint Secretary | Administrative and event records |
| Tech Lead | Technical projects, contributors and technical reviews |
| Faculty Coordinator | Institutional oversight |

The President is the Super Admin.

### 4.2 Permission Matrix

| Capability | President | VP | Secretary | Joint Secretary | Tech Lead |
|---|---|---|---|---|---|
| Manage accounts | Full | Delegated | Limited | Limited | No |
| Manage memberships | Full | Delegated | Assigned | Assigned | No |
| Assign leadership | Full | No | No | No | No |
| Grant custom permissions | Full | No | No | No | No |
| Manage announcements | Full | Assigned | Assigned | Assigned | No |
| Manage events | Full | Assigned | Assigned | Assigned | No |
| Manage projects | Full | Assigned | No | No | Technical scope |
| Review technical PRs | Full if authorized | If authorized | No | No | Assigned scope |
| Manage recruitment | Full | Assigned | Assigned | Assigned | Technical evaluation |
| Moderate community | Full | If authorized | If authorized | If authorized | If authorized |
| View analytics | Full | Assigned | Assigned | Assigned | Technical analytics |
| Manage platform settings | Full | No | No | No | No |

This is a default responsibility matrix, not an unrestricted role grant.

The President may grant or revoke individual permissions without changing a person's official designation.

All permission changes must be audited.

No user may grant themselves elevated permissions.

### 4.3 Leadership Handover

Leadership changes are manual.

Requirements:
- President or authorized governance process changes leadership assignments.
- New role permissions activate only after assignment.
- Previous role permissions are revoked.
- Historical leadership records remain available.
- Permission changes are recorded in audit logs.
- No automatic date-based leadership transfer.

### 4.4 Faculty Coordinator

Faculty Coordinator access must be separately configurable.

Faculty accounts should receive only the oversight permissions explicitly granted by the President or club governance process.

---

## 5. Information Architecture and Sitemap

### 5.1 Public Website

| Route | Purpose |
|---|---|
| `/` | Homepage |
| `/about` | Club introduction and mission |
| `/projects` | Project directory |
| `/projects/[slug]` | Project details |
| `/events` | Event listings |
| `/events/[slug]` | Event details and registration |
| `/contribute` | Contribution onboarding |
| `/team` | Core team |
| `/community` | Public community discussions |
| `/achievements` | Club achievements |
| `/leaderboard` | Public contributor leaderboard |
| `/sponsors` | Sponsors and partners |
| `/contact` | Contact information and inquiry form |
| `/join` | Membership and recruitment information |
| `/login` | Authentication |
| `/register` | Account registration |

The `/resources` route must not exist.

### 5.2 Member Platform

Suggested routes:

- `/dashboard`
- `/dashboard/profile`
- `/dashboard/projects`
- `/dashboard/contributions`
- `/dashboard/events`
- `/dashboard/membership`
- `/dashboard/notifications`
- `/dashboard/settings`
- `/dashboard/privacy`

### 5.3 Administration Platform

Suggested routes:

- `/admin`
- `/admin/users`
- `/admin/memberships`
- `/admin/roles`
- `/admin/permissions`
- `/admin/projects`
- `/admin/events`
- `/admin/recruitment`
- `/admin/community`
- `/admin/announcements`
- `/admin/sponsors`
- `/admin/analytics`
- `/admin/audit-logs`
- `/admin/settings`

Every route must enforce server-side authorization.

---

## 6. Homepage Requirements

The homepage is the main public entry point.

It should prioritize:

1. Hero section.
2. Featured projects.
3. Live GitHub activity.
4. Upcoming events.
5. Announcements and activity.
6. Join and contribute calls to action.

Additional sections:
- About the club.
- Featured core team.
- Public leaderboard.
- Sponsors and partners.
- Achievements and success stories.

Homepage content should be configurable through the administration dashboard.

Authorized administrators can:
- Enable or disable sections.
- Change section ordering.
- Feature projects and events.
- Update text and images.
- Modify links.
- Preview changes.
- Publish or schedule updates.

Component structure, animations and responsive layout remain developer-managed.

---

## 7. Project Management System

The project management system is a major component of the platform.

### 7.1 Project Sources

Projects may originate from:

1. Official OSS Club GitHub organization repositories.
2. Approved external projects submitted by club members or external contributors.

External submissions must be reviewed before being recognized as official club projects.

### 7.2 Project Discovery

Project listings should support:

- Search.
- Category filtering.
- Technology stack filtering.
- Project status filtering.
- Featured project display.
- Contributor information.
- GitHub repository links.

### 7.3 GitHub Repository Integration

GitHub is the source of truth for repository metadata.

The platform should synchronize:

- Repository name.
- Repository URL.
- Description.
- Programming languages.
- Stars.
- Forks.
- Issues.
- Pull requests.
- Contributors.
- Recent repository activity.

Supabase stores website-specific project metadata:

- Project title and extended description.
- Cover image.
- Category.
- Featured status.
- Project lead.
- Visibility.
- Project lifecycle.
- Documentation links.
- Display order.

Webhook synchronization is primary, with scheduled reconciliation as a safeguard.

### 7.4 Project Lifecycle

Proposed → Planning → Active → On Hold → Completed → Archived.

Project managers can update lifecycle states.

Historical information must remain accessible according to visibility permissions.

### 7.5 Project Proposals

Any registered user or approved external contributor may submit a project proposal.

Required fields:

- Title.
- Short description.
- Problem statement.
- Proposed solution.
- Objectives.
- Expected outcomes.
- Technology stack.
- Project domain.
- Timeline.
- Milestones.
- Required skills.
- Proposed team.
- Optional GitHub repository.
- Optional supporting documentation.
- Visibility.
- Optional project lead.
- Submission rationale.

Proposal lifecycle:

Draft → Submitted → Under Review → Approved / Rejected.

Approved proposals become official projects.

Approval does not automatically grant membership or GitHub repository permissions.

### 7.6 Project Privacy

Project visibility options:

- Public.
- Registered users.
- Project members only.

Private projects must not leak through:
- Search.
- Public APIs.
- Analytics.
- Repository listings.
- Activity feeds.
- Public contributor profiles.
- Documentation.
- Storage URLs.
- Task boards.

RLS and server-side authorization must enforce privacy.

### 7.7 Project Archiving

Normal dashboard users cannot permanently delete projects.

Archiving is the standard lifecycle action.

Archived projects:
- Become read-only.
- Preserve tasks and discussions.
- Preserve contributor history.
- Preserve project documentation.
- Retain GitHub references.
- May be restored by authorized administrators.

---

## 8. Project Task Management

Each active project may have an internal task board.

### 8.1 Kanban Workflow

Backlog → To Do → In Progress → In Review → Done.

Features:
- Create and edit tasks.
- Assign members.
- Set priority.
- Set deadlines.
- Add labels.
- Add descriptions.
- Comment on tasks.
- Track status history.
- Drag and drop cards.
- Notify assigned members.

Advanced sprint management, dependency tracking and time tracking are deferred.

### 8.2 Permissions

Project leads manage project tasks.

Project members can:
- View project tasks.
- Update their assigned tasks.
- Comment on tasks.
- Participate in project discussions.

The President retains administrative access.

Other core team members require explicit permission.

### 8.3 Project Communication

Project communication will use:

- Task comments.
- Project discussion channels.
- Mentions.
- Notifications.
- Markdown formatting.
- Links and code snippets.
- Activity history.

Direct messaging is not included.

### 8.4 Documentation

GitHub remains the source of truth for README files and technical repository documentation.

The website may contain:
- Project onboarding.
- Architecture explanations.
- Roadmaps.
- Internal project documentation.
- Contribution instructions.

Project leads manage project documentation, with authorized core team review.

Documentation visibility must follow project visibility.

---

## 9. GitHub Integration

GitHub integration consists of two independent systems.

### 9.1 Organization GitHub App

The club will install a GitHub App on its GitHub organization.

Purpose:
- Read repository information.
- Synchronize repository metadata.
- Receive issue and PR lifecycle webhooks.
- Track merged contributions.
- Display repository activity.

Permissions must follow least privilege.

The integration is read-only for repository operations.

The website must not:
- Create GitHub issues.
- Modify issue labels.
- Post GitHub comments.
- Assign GitHub issues.
- Merge pull requests.
- Modify repository settings.
- Grant repository permissions.

All GitHub write actions remain manual through GitHub.

### 9.2 Webhook Processing

Required webhook categories:
- Repository events.
- Issue lifecycle.
- Pull request lifecycle.
- Pull request review and merge activity.
- Contributor-related activity where supported.

Requirements:
- Verify webhook signatures.
- Use idempotency keys.
- Retry transient failures.
- Log processing results.
- Prevent duplicate records.
- Monitor failed webhook deliveries.
- Provide scheduled reconciliation.

### 9.3 Individual GitHub OAuth

Users can connect one GitHub account to one platform account.

The system must:
- Verify GitHub account ownership through OAuth.
- Store the stable GitHub account ID.
- Retrieve permitted public information.
- Associate contributions with the account.
- Allow disconnect and secure reconnection.
- Prevent duplicate account linking.
- Request minimal OAuth scopes.

### 9.4 GitHub Account Replacement

When replacing a linked account:

1. Require re-authentication.
2. Verify ownership of the new GitHub account.
3. Check for existing account conflicts.
4. Record old and new GitHub identities.
5. Preserve historical attribution to the original account.
6. Attribute future activity to the new account.
7. Recalculate relevant leaderboard data.
8. Notify the user.
9. Audit the replacement.

Historical contributions must never be silently reassigned to a different GitHub identity.

### 9.5 Verification Indicators

Two independent verification indicators are required:

**GitHub Verified**
- Confirms GitHub account ownership through OAuth.

**OSS Club Member**
- Confirms approved official club membership.

External contributors may have GitHub Verified without being official club members.

Membership badges must reflect suspended, expired or revoked status.

---

## 10. Contribution Management

The Contribute page should make participation straightforward.

Features:
- Official repository directory.
- Live GitHub issues.
- Issue filtering.
- Technology filters.
- Contribution guidelines.
- Beginner-friendly onboarding.
- Assignment requests.
- Contribution tracking.
- PR review status.
- Recognition.

### 10.1 Contribution Workflow

1. Discover a project.
2. Explore its issues.
3. Read contribution guidelines.
4. Request issue assignment.
5. Maintainer reviews the request.
6. Maintainer approves or rejects.
7. If approved, assignment is performed manually on GitHub.
8. Contributor works on the issue.
9. Contributor submits a pull request.
10. Platform tracks relevant GitHub activity.
11. Merged contribution becomes eligible for recognition.

### 10.2 Assignment Request Statuses

- Submitted.
- Under Review.
- Approved.
- Rejected.
- Withdrawn.
- Expired.

All transitions require timestamps and status history.

The website records assignment requests but does not write assignments to GitHub.

---

## 11. Event Management

The event system supports public and internal club events.

### 11.1 Event Features

- Create and edit events.
- Online registration.
- Registration capacity.
- Waitlists.
- Registration approval.
- Event history.
- Event galleries.
- Certificates.
- Feedback forms.
- Attendance tracking.
- Event analytics.
- Notifications.

### 11.2 Event Eligibility

Each event can configure one of the following:

- Public.
- SVIT students only.
- Approved club members only.
- Invitation only.

### 11.3 Registration Workflow

Event registration may use:

- Instant confirmation.
- Manual approval.

Registration statuses should include:

- Registered.
- Pending Approval.
- Waitlisted.
- Approved.
- Rejected.
- Cancelled.
- Attended.
- Absent.

Capacity and waitlist rules must be configurable.

### 11.4 Manual Attendance

Attendance will be recorded manually.

Organizer dashboard:
- View registered users.
- Search participants.
- Mark present.
- Mark absent.
- Correct attendance with authorization.
- Record timestamps.
- Preserve attendance history.

QR check-in is explicitly out of scope.

### 11.5 Certificates

Certificate eligibility is configurable per event.

Possible conditions:
- Attendance.
- Participation duration.
- Assignment completion.
- Assessment completion.
- Project submission.
- Organizer approval.
- Combination of multiple conditions.

The system should explain why a participant is or is not eligible.

### 11.6 Certificate Generation

Requirements:
- PDF certificate generation.
- Configurable certificate templates.
- Participant details.
- Unique certificate identifiers.
- Public certificate verification page.
- QR verification support on certificates.
- Download functionality.
- Issuance history.
- Revocation history.

QR certificate verification is separate from QR event attendance.

### 11.7 Event Feedback

Feedback forms may be anonymous or identified.

Supported fields:
- Ratings.
- Multiple-choice questions.
- Written feedback.

Duplicate submissions must be controlled.

Anonymous responses must not be exposed with identifying information.

### 11.8 Event Updates

Cancellation or rescheduling must trigger notifications.

The platform must:
- Update event details.
- Preserve existing registrations where applicable.
- Handle waitlists.
- Notify affected users.
- Track email delivery.
- Update member dashboards.

### 11.9 Calendar Integration

Support:
- `.ics` calendar export.
- Google Calendar add link.
- Outlook compatibility.
- Apple Calendar compatibility.

No calendar account OAuth integration is required.

### 11.10 Event Galleries

Authorized organizers can:
- Upload photographs.
- Edit gallery details.
- Add captions.
- Organize albums.
- Reorder images.
- Publish or archive galleries.
- Bulk upload photographs.

Respect file security, visibility and photo consent requirements.

---

## 12. Community Platform

The community platform supports open discussion and collaboration.

### 12.1 Features

- Public discussion channels.
- Registered-user discussions.
- Members-only channels.
- Forums.
- Q&A discussions.
- Collaboration requests.
- Topic channels.
- Member directory.
- Activity feeds.
- Mentions.
- Notifications.
- Moderation.

### 12.2 Posting Permissions

All verified registered users may post in channels where their permissions allow.

External contributors may participate in public discussions.

Private channels remain restricted.

### 12.3 Post Editing

Users may edit their own posts and comments within a configurable time window.

Requirements:
- Edited indicator.
- Edit history.
- Moderation history.
- Configurable editing window.
- Deletion request support.
- Moderator removal privileges.

The default editing window will be configured during implementation.

### 12.4 Reporting and Moderation

Users can report:
- Spam.
- Harassment.
- Inappropriate content.
- Impersonation.
- Misinformation.
- Other policy violations.

Report statuses:

Submitted → Under Review → Action Required → Resolved / Rejected / Appealed.

Moderation capabilities:
- Remove posts and comments.
- Lock discussions.
- Manage channels.
- Review reports.
- Restrict users where authorized.
- Record investigation notes.
- Notify affected users.
- Record moderation outcomes.

### 12.5 Appeals

A disputed moderation decision must be reviewed by a different moderator.

Unresolved cases may escalate to the President or designated senior authority.

The original moderator cannot be the sole reviewer of their own disputed decision.

### 12.6 Direct Messaging

Direct messaging is explicitly excluded.

There will be:
- No one-to-one chat.
- No group chat.
- No chat read receipts.
- No private chat attachments.

Project discussions and task comments remain supported.

---

## 13. Developer Profiles and Contributor Recognition

### 13.1 Developer Profiles

Profile fields:
- Name.
- Profile picture.
- Bio.
- Skills.
- GitHub account.
- LinkedIn.
- Projects.
- Portfolio.
- Achievements.
- Certifications.
- Club designation.

Visibility options:
- Public.
- Members only.
- Private.

Email, phone number and attendance information must be private by default.

### 13.2 Public Contributor Profiles

A contributor portfolio must remain separate from the private member dashboard.

Public profile moderation must support:
- Reporting impersonation.
- Reporting misleading information.
- Reporting inappropriate content.
- Evidence collection.
- Temporary visibility restrictions.
- Resolution history.
- Appeals.
- Audit logs.

### 13.3 Leaderboard

The leaderboard supports:
- All-time rankings.
- Monthly rankings.
- Yearly rankings.

Participation is optional.

Users may opt out of public leaderboard visibility without losing their private contribution history.

### 13.4 Contribution Score

The score must be transparent and based on verified activity.

Potential inputs:
- Merged pull requests.
- Reviewed pull requests.
- Resolved issues.
- Project participation.
- Approved contributions.

Rules:
- No raw commit-count scoring.
- Prevent duplicate activity.
- Prevent manipulation.
- Recalculate periodically.
- Preserve historical ranking snapshots.
- Publish scoring methodology.

Exact weights will be configured after initial usage and validation.

### 13.5 Achievements

Support automatic and manual achievements.

Examples:
- First merged pull request.
- Ten merged pull requests.
- First approved project contribution.
- Event participation milestones.

Authorized administrators may create custom achievements.

Achievement records must include:
- Date.
- Description.
- Verification source.
- Visibility.
- Issuing authority, where applicable.

---

## 14. Recruitment Management

The recruitment platform manages club recruitment applications.

### 14.1 Application Fields

- Name.
- SVIT email.
- USN/student ID.
- Branch.
- Academic year.
- Semester.
- Phone number.
- GitHub.
- LinkedIn.
- Skills.
- Interests.
- Projects.
- Experience.
- Reason for joining.
- Intended contribution.
- Resume.
- Preferred team.
- Availability.

External applicants may have different required fields.

### 14.2 Recruitment Workflow

Submitted → Initial Screening → Shortlisted → Interview Scheduled → Interview Completed → Selected / Rejected.

Features:
- Reviewer assignment.
- Interview scheduling.
- Interview details.
- Evaluation records.
- Status tracking.
- Email notifications.
- Historical records.

### 14.3 Evaluation

Evaluation categories:
- Technical knowledge.
- Problem-solving.
- Communication.
- Teamwork.
- Initiative and learning.
- Availability.

Support configurable scores, weights and role-specific evaluation rubrics.

### 14.4 Decision Authority

Recruitment committee:
- Reviews applications.
- Assigns reviewers.
- Conducts interviews.
- Submits recommendations.

President or authorized recruitment lead makes the final approval decision.

Application and evaluation records must be restricted to authorized personnel.

---

## 15. Membership and Alumni Management

### 15.1 Membership Duration

Configurable membership duration:
- Academic period.
- Custom duration.
- Renewal deadlines.
- Grace periods.
- Suspension and revocation rules.

### 15.2 Expiration

The system should:
- Notify members before expiration.
- Send renewal reminders.
- Apply configured grace periods.
- Suspend member-only permissions after grace expiry.
- Preserve accounts and historical contributions.

### 15.3 Alumni

Graduated or departing members may transition to Alumni status.

Preserve:
- Profile.
- Historical contributions.
- Certificates.
- Previous club designations.
- Achievements.

Remove student-only and administrative privileges unless separately authorized.

Alumni privileges may include:
- Alumni-only channels.
- Alumni events.
- Mentoring.
- Public open-source project participation.
- Project proposal submission.
- Historical contribution records.
- Career networking.
- Alumni directory.

Alumni do not receive leadership or administrative permissions automatically.

---

## 16. Sponsor and Partner Management

### 16.1 Public Sponsor Directory

Display:
- Sponsor logos.
- Organization names.
- Sponsorship tiers.
- Approved benefits.
- Public partnership descriptions.
- Relevant links.

Only approved sponsor information may be published.

### 16.2 Internal Sponsor Dashboard

Authorized administrators can manage:
- Sponsor tiers.
- Benefits.
- Inquiries.
- Contact details.
- Partnership history.
- Sponsorship status.
- Renewals.
- Logos.
- Internal notes.

Sponsors do not receive platform accounts in the initial scope.

### 16.3 Sponsorship Pipeline

New → Under Review → Contacted → Negotiating → Accepted / Rejected / Closed.

Support:
- Assigned representatives.
- Communication history.
- Follow-up reminders.
- Conversion tracking.
- Handover history.

Sponsor contact information is private.

### 16.4 Configurable Sponsorship Tiers

Administrators can:
- Create tiers.
- Rename tiers.
- Change benefits.
- Configure optional amounts.
- Reorder tiers.
- Feature tiers.
- Enable or disable tiers.
- Create custom packages.

Only approved active tiers appear publicly.

---

## 17. Announcements and Content Management

### 17.1 Announcement Management

Authorized users can create, edit, schedule, publish and archive announcements.

Audience options:
- Public.
- Registered users.
- Club members.
- Alumni.
- Specific user groups.

Features:
- Pin announcements.
- Set expiration.
- Schedule publishing.
- Trigger notifications.
- Maintain revision history.
- Audit publishing decisions.

### 17.2 Approval Workflow

Routine announcements may be published directly by authorized users.

Important or sensitive announcements require approval from the President or designated approver.

### 17.3 Hybrid CMS

Frequently changing content is managed through the administration dashboard.

Examples:
- Homepage content.
- About information.
- FAQs.
- Club information.
- Achievements.
- Featured projects.
- Sponsor information.

The following remain developer-managed:
- Component structure.
- Layout.
- Design system.
- Responsive behavior.
- Animations.
- Navigation architecture.

CMS changes should support preview, revisions and rollback.

### 17.4 Social Integrations

Configurable external links:
- GitHub.
- LinkedIn.
- Instagram.
- X.
- YouTube.
- Discord.

Optional embeds may be used where appropriate.

Only genuine active club accounts should be displayed.

---

## 18. Search

Implement PostgreSQL full-text search through Supabase.

Search targets:
- Projects.
- GitHub repositories.
- Issues.
- Events.
- Discussions.
- Public contributor profiles.

Requirements:
- Search ranking.
- Filtering.
- Pagination.
- Visibility-aware results.
- Indexed queries.
- Search performance monitoring.

Private data must never appear in public search results.

There is no learning-resource search category.

---

## 19. Notifications and Email

### 19.1 Notification System

Support:
- In-app notifications.
- Real-time updates.
- Transactional email.

Notification center features:
- Bell icon.
- Unread count.
- Notification history.
- Contextual links.
- Read/unread state.
- User notification preferences.

Browser push notifications are not required.

### 19.2 Notification Categories

- Security.
- Membership.
- Projects.
- Contribution requests.
- GitHub pull request activity.
- Events.
- Attendance.
- Certificates.
- Community.
- Recruitment.
- Announcements.
- Sponsor and partnership updates.
- Administrative permissions.

Security notifications are mandatory and cannot be disabled through normal notification preferences.

### 19.3 Email Provider

Use Resend for transactional emails.

Email categories:
- Verification.
- Password recovery.
- Invitations.
- Membership approvals.
- Event registration.
- Event reminders.
- Recruitment.
- Contribution requests.
- Certificates.
- Community notifications.
- Administrative alerts.

Requirements:
- Templates.
- Delivery tracking.
- Failure handling.
- Retry support.
- Verified club email domain.
- Supabase Auth SMTP configuration.

---

## 20. Technical Architecture

### 20.1 Architecture Style

Use a **modular monolithic architecture**.

One Next.js application will contain three primary areas:

- Public.
- Member.
- Administration.

Each area has independent layouts, navigation and feature modules.

Shared infrastructure:
- Authentication.
- Database.
- Authorization.
- Notifications.
- GitHub integration.
- Storage.
- Audit logging.

Microservices are not required for the initial platform.

### 20.2 Technology Stack

| Layer | Technology |
|---|---|
| Framework | Next.js App Router |
| UI | React |
| Language | TypeScript |
| Styling | Tailwind CSS |
| Components | shadcn/ui |
| Backend | Next.js server modules and Supabase Edge Functions |
| Database | PostgreSQL |
| Authentication | Supabase Auth |
| Realtime | Supabase Realtime |
| Storage | Supabase Storage |
| Background jobs | Supabase Edge Functions and Cron |
| Hosting | Vercel |
| Source control | GitHub |
| CI/CD | GitHub Actions |
| Email | Resend |
| Error monitoring | Sentry |
| Website analytics | Plausible or Umami, provider to be selected |

### 20.3 Application Boundaries

Feature modules should be separated logically.

Suggested modules:

- Auth
- Users
- Profiles
- Membership
- RBAC
- GitHub
- Projects
- Contributions
- Tasks
- Events
- Certificates
- Community
- Recruitment
- Sponsors
- Announcements
- Notifications
- Analytics
- Audit
- CMS
- Storage

### 20.4 Frontend Organization

Suggested structure:

```text
src/
├── app/
│   ├── (public)/
│   ├── (auth)/
│   ├── dashboard/
│   └── admin/
│
├── components/
│   ├── ui/
│   ├── layout/
│   ├── public/
│   ├── dashboard/
│   └── admin/
│
├── modules/
│   ├── auth/
│   ├── users/
│   ├── membership/
│   ├── github/
│   ├── projects/
│   ├── contributions/
│   ├── events/
│   ├── community/
│   ├── recruitment/
│   ├── sponsors/
│   └── notifications/
│
├── lib/
│   ├── supabase/
│   ├── github/
│   ├── email/
│   ├── permissions/
│   └── validation/
│
├── server/
├── hooks/
├── types/
└── config/
```

Use React Server Components where appropriate.

Client components should be reserved for interactive functionality.

---

## 21. Database Architecture

Use Supabase PostgreSQL with a modular relational schema.

All database schema changes must be version-controlled through Supabase CLI migrations.

### 21.1 Core Entities

| Domain | Main tables |
|---|---|
| Identity | `profiles`, `user_settings`, `linked_accounts` |
| Membership | `memberships`, `membership_invitations`, `membership_history` |
| RBAC | `roles`, `permissions`, `role_permissions`, `user_permissions` |
| Leadership | `leadership_assignments` |
| GitHub | `github_accounts`, `github_repositories`, `github_webhook_events` |
| Projects | `projects`, `project_members`, `project_proposals`, `project_documents` |
| Contributions | `issues_cache`, `contribution_requests`, `contribution_history` |
| Tasks | `project_tasks`, `task_comments`, `task_history` |
| Events | `events`, `event_registrations`, `event_attendance`, `event_feedback` |
| Certificates | `certificate_templates`, `certificates`, `certificate_verification` |
| Community | `channels`, `posts`, `comments`, `reports`, `moderation_actions`, `appeals` |
| Recruitment | `recruitment_applications`, `interviews`, `evaluations`, `recruitment_history` |
| Sponsors | `sponsors`, `sponsor_tiers`, `sponsor_inquiries`, `partnership_history` |
| Announcements | `announcements`, `announcement_revisions` |
| Notifications | `notifications`, `notification_preferences`, `email_delivery_logs` |
| Analytics | `contribution_scores`, `leaderboard_snapshots`, `business_metrics` |
| Audit | `audit_logs` |
| CMS | `site_content`, `homepage_sections`, `content_revisions` |
| Operations | `background_jobs`, `job_attempts`, `system_settings` |

These are logical entities. Exact table names and normalization should be validated during database design.

### 21.2 Database Requirements

- Foreign key integrity.
- Appropriate indexes.
- Unique constraints.
- Check constraints.
- Transactional workflows.
- Audit history.
- Timestamp tracking.
- Soft deletion where appropriate.
- RLS policies.
- Migration rollback strategy.

### 21.3 Row Level Security

RLS must be enabled for all exposed tables containing protected information.

Rules:
- Users may update permitted fields in their own profiles.
- Members can access permitted member information.
- Project members can access their authorized project data.
- Administrators require explicit permissions.
- Recruitment records are restricted.
- Sponsor contacts are restricted.
- Private documents require signed access.
- Moderation investigations are restricted.
- Public endpoints must never bypass visibility rules.

Service-role credentials must only be used in trusted server environments.

---

## 22. File Storage

Use Supabase Storage.

File categories:
- Profile images.
- Project covers.
- Project screenshots.
- Event photographs.
- Certificates.
- Recruitment resumes.
- Administrative documents.

### 22.1 Storage Security

Implement:
- Separate public and private buckets.
- File signature validation.
- MIME type validation.
- Extension validation.
- Configurable size limits.
- Malware scanning.
- Quarantine for suspicious or unscanned files.
- Signed URLs for private files.
- Role-based upload permissions.
- Secure file paths.
- Audit logging.

Files must not become publicly accessible before required security checks are complete.

If the malware scanning provider is unavailable, files should remain quarantined rather than being automatically trusted.

### 22.2 Privacy and Consent

Event gallery uploads must respect participant consent and image removal requests.

Private recruitment and administrative documents must never use public storage URLs.

---

## 23. Background Jobs and Integrations

Use Supabase Edge Functions, durable queue patterns and Supabase Cron.

Supported workloads:

- GitHub webhook processing.
- Email delivery.
- Certificate generation.
- Event reminders.
- Membership expiration.
- Analytics aggregation.
- Leaderboard recalculation.
- Scheduled content publishing.
- Data retention jobs.

Requirements:
- Idempotent execution.
- Retry policies.
- Dead-letter handling.
- Execution history.
- Failure monitoring.
- Secure secrets.
- Scheduled reconciliation.

Long-running operations should not block user-facing requests.

---

## 24. Infrastructure and Environments

### 24.1 Ownership

Production infrastructure belongs to the OSS Club.

It must not depend on one individual's personal account.

Authorized administrators receive individual access.

The President governs administrative access and handover.

### 24.2 Environments

Maintain three separate environments:

| Environment | Purpose |
|---|---|
| Development | Local engineering and feature development |
| Staging | Integration testing and release validation |
| Production | Live public platform |

Each environment must use separate Supabase projects or appropriately isolated resources and credentials.

Never use production secrets in development.

Staging should use synthetic or sanitized data.

### 24.3 Deployment

- Next.js hosted on Vercel.
- Supabase provides backend infrastructure.
- Resend provides transactional email.
- GitHub Actions manages CI/CD.
- Environment-specific secrets are configured securely.
- Production releases require approval.

### 24.4 Initial Domain

Use the Vercel-provided subdomain initially.

The architecture must support future migration to an official club-owned or institution-approved domain.

Domain migration requirements:
- Canonical URLs.
- Redirects.
- Sitemap updates.
- SEO metadata.
- Open Graph URLs.
- Environment-based domain configuration.

---

## 25. CI/CD and Code Governance

### 25.1 GitHub Actions

Required checks:
- Linting.
- Formatting.
- Type checking.
- Unit tests.
- Integration tests.
- Build validation.
- Security scans.
- Dependency scanning.
- Secret detection.

### 25.2 Branching and Review

- Feature branches.
- Pull-request-only production changes.
- Protected production branch.
- Required CI checks.
- Core team review.
- No self-approval.
- Designated maintainers only for merging.

At least one authorized core team approval is required.

Technical changes should be reviewed by relevant Tech Leads where appropriate.

### 25.3 Release Process

1. Developer creates feature branch.
2. Developer implements changes.
3. Pull request is opened.
4. CI checks execute.
5. Authorized reviewer reviews.
6. Feedback is resolved.
7. Approval is granted.
8. Authorized maintainer merges.
9. Staging deployment is validated.
10. Production approval is obtained.
11. Production deployment occurs.
12. Health checks and monitoring validate release.

Release tags and changelog entries should be maintained.

Rollback procedures must be documented.

---

## 26. Design System and User Experience

### 26.1 Visual Direction

The website should be developer-centric and GitHub-inspired.

Design characteristics:
- Clean typography.
- Strong information hierarchy.
- Minimal visual clutter.
- Developer-oriented components.
- Repository cards.
- Contribution statistics.
- Project dashboards.
- Subtle animations.
- Professional administrative interfaces.

Avoid generic college festival website styling.

### 26.2 Theme

- Dark mode by default.
- Light mode supported.
- User preference persisted.
- GitHub green accent: `#2DA44E`.

### 26.3 Typography

- Inter or Geist for primary text.
- JetBrains Mono for technical metadata and code-related information.

### 26.4 Responsive Design

Support desktop, tablet and mobile equally.

All navigation and interactive features must work on supported screen sizes.

### 26.5 Accessibility

Target WCAG 2.2 AA.

Requirements:
- Keyboard navigation.
- Visible focus indicators.
- Screen-reader labels.
- Accessible forms.
- Color contrast.
- Semantic HTML.
- Reduced-motion support.
- Accessible error messages.
- Accessible dialogs and menus.

### 26.6 Browser Compatibility

Officially support the latest two stable versions of:
- Chrome.
- Edge.
- Firefox.
- Safari.

Internet Explorer is not supported.

Major releases must undergo cross-browser validation.

---

## 27. Security Requirements

Security is a platform-wide requirement.

### 27.1 Authentication

- Email verification.
- Secure password recovery.
- Google and GitHub OAuth.
- Session management.
- Remote logout.
- Login rate limiting.
- Secure account linking.

### 27.2 MFA

MFA should be supported.

It is mandatory for administrators and privileged accounts.

### 27.3 Authorization

- Backend-enforced RBAC.
- RLS.
- Server-side permission checks.
- No frontend-only security.
- No self-granting permissions.
- Audit sensitive actions.

### 27.4 Bot Protection

Use adaptive CAPTCHA.

Cloudflare Turnstile is the preferred initial provider.

Trigger CAPTCHA based on suspicious activity and risk thresholds.

Apply protection to:
- Registration.
- Recruitment.
- Contact forms.
- Other sensitive endpoints.

Combine CAPTCHA with email verification and rate limiting.

### 27.5 Application Security

Implement:
- Server-side validation.
- Input sanitization.
- Secure session handling.
- CSRF protection where applicable.
- XSS protection.
- Secure headers.
- Dependency scanning.
- Secret detection.
- SAST.
- API rate limiting.
- Abuse monitoring.

### 27.6 Vulnerability Management

Severity categories:
- Critical.
- High.
- Medium.
- Low.

Maintain vulnerability tracking, remediation ownership and deadlines.

Conduct an independent penetration test before major public launch.

### 27.7 Security Incident Management

Incident severity:
- Critical.
- High.
- Medium.
- Low.

Each incident must have:
- Assigned owner.
- Affected systems.
- Timeline.
- Resolution status.
- Corrective actions.
- Audit history.

Major incidents require a postmortem.

---

## 28. Privacy and Data Governance

### 28.1 User Rights

Users should be able to:
- Download their profile data.
- Export GitHub contribution history.
- Download certificates.
- View achievements.
- View membership history.
- View privacy settings.
- Request data correction.
- Request account deletion.
- Request profile removal.

Deletion requests must be verified.

The system should preserve legitimate institutional records and other users' historical activity where required.

### 28.2 Retention

Use configurable category-based retention policies.

Examples:
- Recruitment applications.
- Membership history.
- Audit records.
- Event registrations.
- Community reports.
- Email delivery logs.
- Uploaded files.

The President or authorized administrator may configure retention policies subject to applicable law and institutional requirements.

Automated deletion or anonymization jobs must be audited.

Legal or institutional retention exceptions must be documented.

### 28.3 Privacy-Focused Website Analytics

Use Plausible or Umami, provider to be selected.

Measure:
- Page views.
- Referral sources.
- Popular pages.
- Conversion events.
- Public project discovery.

Avoid invasive tracking.

Website analytics must remain separate from Supabase business analytics.

---

## 29. Analytics and Reporting

### 29.1 Platform Analytics

Track:
- Total registered users.
- Active users.
- Membership statistics.
- GitHub contributions.
- Project activity.
- Event participation.
- Community activity.
- Recruitment applications.
- Leaderboard activity.
- Operational metrics.

Learning analytics are excluded.

### 29.2 Access

- President: full analytics.
- Authorized core members: relevant assigned analytics.
- Public: approved aggregated statistics.
- Sensitive records: restricted access.

### 29.3 Reports

Support:
- Date-range filtering.
- Category filtering.
- Historical comparisons.
- Scheduled reports.
- CSV export.
- Permission-checked data access.

All sensitive exports must be audited.

---

## 30. Monitoring and Observability

### 30.1 Monitoring Stack

Use:
- Sentry for frontend/backend errors and performance.
- Supabase monitoring for database and infrastructure health.
- Vercel monitoring for deployment and runtime health.
- GitHub webhook delivery monitoring.
- Resend delivery monitoring.
- Independent uptime monitoring.

### 30.2 Monitoring Requirements

Track:
- Application errors.
- API latency.
- Database performance.
- Storage health.
- Webhook failures.
- Email delivery failures.
- Deployment health.
- Uptime.
- Background job failures.
- Critical business workflow failures.

Secrets and unnecessary personal information must be scrubbed from logs.

### 30.3 Uptime Target

Production availability target: **99.9% monthly uptime**.

This is an operational target, not a guaranteed contractual SLA.

Use:
- Health checks.
- Independent uptime monitoring.
- Interruption alerts.
- Incident tracking.
- Root-cause analysis.
- Recovery procedures.

Planned maintenance should be documented.

---

## 31. Performance and Scalability

### 31.1 Performance Targets

| Metric | Target |
|---|---|
| Largest Contentful Paint | ≤ 2.5 seconds |
| Interaction to Next Paint | ≤ 200 ms |
| Cumulative Layout Shift | ≤ 0.1 |
| Lighthouse | 90+ on key public pages |

Measure on representative desktop and mobile configurations.

### 31.2 Optimization

- Server-side rendering.
- Appropriate caching.
- Image optimization.
- Font optimization.
- Lazy loading.
- Database indexes.
- Query optimization.
- Pagination.
- Background processing.

### 31.3 Initial Scale Target

Design for:
- 5,000 registered users.
- Approximately 500 concurrent users.

Use load testing to validate actual capacity.

Avoid premature distributed infrastructure.

---

## 32. Disaster Recovery

### 32.1 Backup Strategy

- Automated daily database backups.
- Point-in-time recovery where supported by the selected Supabase plan.
- Separate Storage backup strategy.
- Backup integrity checks.
- Periodic restoration tests.
- Documented recovery procedures.

The selected Supabase plan must be verified against the required recovery targets.

### 32.2 Recovery Objectives

| Metric | Target |
|---|---|
| Recovery Point Objective | 1 hour |
| Recovery Time Objective | 4 hours |

RPO represents the maximum target data loss.

RTO represents the target time to restore critical platform functionality.

### 32.3 Recovery Process

1. Detect and declare the incident.
2. Assign recovery responsibility.
3. Identify affected services.
4. Restore database and storage.
5. Validate data integrity.
6. Restore critical platform functions.
7. Reopen affected services.
8. Monitor for recurrence.
9. Document the incident and postmortem.

Recovery targets must be validated through periodic disaster recovery exercises.

---

## 33. Contact and Public Inquiries

The Contact page should contain:
- Club contact information.
- Official email.
- Social media links.
- Relevant institutional contact information.
- Contact inquiry form.

Contact form fields:
- Name.
- Email.
- Subject.
- Message.

Requirements:
- Resend email notifications.
- Spam protection.
- Restricted inquiry records.
- Submission confirmation.
- Rate limiting.

A full support-ticket system is not required.

---

## 34. Functional Acceptance Criteria

The following criteria establish baseline release expectations.

### Authentication
- Users can register and verify email.
- Google and GitHub sign-in work.
- Unverified accounts cannot access protected features.
- Users cannot assign themselves membership or administrative roles.
- MFA is enforced for privileged accounts.

### Membership
- Authorized administrators can invite users.
- Users can accept invitations.
- Approval and rejection workflows work.
- Expired memberships lose member-only permissions.
- Historical membership records remain available.

### GitHub
- Repository metadata synchronizes correctly.
- Webhook signatures are verified.
- Duplicate webhook events do not create duplicate records.
- GitHub account ownership is verified.
- One GitHub identity cannot be linked to multiple platform accounts.
- No website operation can modify GitHub repositories.

### Projects
- Authorized users can create and update projects.
- Project proposals follow approval workflows.
- Private projects remain inaccessible to unauthorized users.
- Project task permissions are enforced.
- Archiving preserves historical data.

### Events
- Authorized organizers can create events.
- Eligibility rules are enforced.
- Registration capacity is respected.
- Waitlists work.
- Attendance can be recorded manually.
- Event changes notify affected participants.
- Certificates are generated only for eligible users.

### Community
- Channel permissions are enforced.
- Users can report inappropriate content.
- Moderators can review reports.
- Appeals follow the escalation hierarchy.
- Direct messaging is not available.

### Recruitment
- Applicants can submit applications.
- Authorized reviewers can evaluate applications.
- Interview and decision history is retained.
- Unauthorized users cannot access sensitive applications.

### Storage
- File type and signature validation work.
- Malware scanning and quarantine work.
- Private files require authorized access.
- Unauthorized users cannot retrieve private files.

### Administration
- Administrative routes require appropriate permissions.
- Sensitive actions create audit records.
- Permission overrides are recorded.
- CMS changes support preview and publication.
- Unauthorized exports are blocked.

---

## 35. Testing Strategy

Testing must be integrated into development rather than postponed until the end.

### 35.1 Unit Testing

Test:
- Business logic.
- Permission evaluation.
- Validation.
- Membership transitions.
- Contribution scoring.
- Event eligibility.
- Certificate eligibility.

### 35.2 Integration Testing

Test:
- Supabase database operations.
- Authentication.
- RLS.
- GitHub integration.
- Webhook processing.
- Resend email delivery.
- Background jobs.
- File storage.

### 35.3 End-to-End Testing

Test critical journeys:
- Registration.
- GitHub linking.
- Membership invitation.
- Project proposal.
- Contribution request.
- Event registration.
- Attendance.
- Certificate verification.
- Recruitment application.
- Administrative publishing.

### 35.4 Security Testing

Test:
- Unauthorized route access.
- RLS bypass attempts.
- Privilege escalation.
- Private file access.
- Webhook spoofing.
- Rate limiting.
- Account linking conflicts.
- Sensitive data exposure.

### 35.5 Performance Testing

Validate:
- Homepage performance.
- Search performance.
- Project directory.
- Dashboard queries.
- Concurrent registrations.
- GitHub synchronization.
- Background job throughput.

### 35.6 Accessibility Testing

Validate:
- Keyboard navigation.
- Screen-reader compatibility.
- Contrast.
- Form errors.
- Reduced motion.
- Responsive behavior.

All required tests must pass before production deployment.

---

## 36. MVP and Phased Roadmap

The complete platform vision is the long-term product scope.

The MVP is deliberately smaller.

Delivery is flexible and based on acceptance criteria, not a fixed deadline.

### Phase 1 – Foundation-First MVP

**Objective:** Establish the official public platform and core infrastructure.

#### Public Website
- Homepage.
- About.
- Projects.
- Events.
- Contribute.
- Core Team.
- Sponsors.
- Contact.
- Join.

#### Authentication
- Email/password.
- Google OAuth.
- GitHub OAuth.
- Email verification.
- Basic profiles.
- Secure sessions.

#### GitHub
- Organization GitHub App.
- Repository synchronization.
- Repository directory.
- GitHub identity verification.
- Basic contribution visibility.

#### Projects
- Project listing.
- Project details.
- Basic project creation and administration.
- External project proposal workflow.
- Project visibility.

#### Events
- Event listings.
- Event details.
- Registration.
- Capacity management.
- Basic organizer administration.
- Manual attendance.

#### Membership
- Membership invitations.
- Acceptance.
- Approval.
- Basic membership management.

#### Administration
- Basic dashboard.
- User management.
- Project management.
- Event management.
- Membership management.
- Basic CMS.

#### Infrastructure
- Supabase environments.
- Database migrations.
- RLS.
- Vercel deployment.
- GitHub Actions.
- Error monitoring.
- Basic audit logging.
- Backup configuration.

**Phase 1 release gate:** Core journeys work end to end, security tests pass, critical RLS policies are validated, public pages meet performance and accessibility targets, and production recovery procedures are documented.

### Phase 2 – Collaboration and Club Operations

**Objective:** Expand the platform into a full member and contributor workspace.

Features:
- Advanced member dashboard.
- Project task boards.
- Project discussions.
- Contribution assignment requests.
- Advanced event workflows.
- Event galleries.
- Certificate generation.
- Recruitment management.
- Community forums.
- Moderation and appeals.
- Notification center.
- Transactional email.
- Alumni management.
- Advanced membership lifecycle.
- Project documentation management.

### Phase 3 – Advanced Ecosystem

**Objective:** Improve recognition, reporting, governance and sustainability.

Features:
- Advanced contribution scoring.
- Public leaderboard.
- Achievement system.
- Advanced analytics.
- Sponsor relationship management.
- Advanced CMS workflows.
- Scheduled reports.
- Advanced privacy controls.
- Advanced audit and operational reporting.
- Full disaster recovery exercises.
- Platform optimization and scaling.

Feature dependencies may require some supporting infrastructure from later phases to be implemented earlier.

---

## 37. MVP Success Metrics

Measure the initial release across five dimensions.

| Dimension | Metrics |
|---|---|
| Public Reach | Visitors, page views, project discovery |
| Engagement | Registrations, active users, profile completion, event participation |
| Open-source Impact | External contributors, merged PRs, active projects, retention |
| Reliability | Uptime, performance, errors, security incidents |
| Operational Efficiency | Membership processing, event administration, project coordination |

Numerical success targets should be established after the initial baseline data is collected.

Analytics must distinguish between:
- Registered users.
- Official club members.
- External contributors.
- Verified GitHub identities.

---

## 38. Engineering Governance and Ownership

### 38.1 Development Model

Use a hybrid open-source model.

Core team:
- Owns architecture.
- Defines technical direction.
- Reviews contributions.
- Manages releases.
- Maintains platform quality.

Tech Leads:
- Coordinate implementation.
- Review technical changes.
- Manage assigned technical areas.

Club members:
- Work on approved issues.
- Participate in development.
- Submit pull requests.

External contributors:
- Discover public repositories.
- Request issue assignment.
- Follow contribution guidelines.
- Submit pull requests.

### 38.2 Code Review Rules

- Pull requests are mandatory.
- Authors cannot approve their own PRs.
- At least one authorized core team approval is required.
- CI checks must pass.
- Feedback must be resolved.
- Only designated maintainers may merge.
- Technical changes should receive appropriate Tech Lead review.

### 38.3 Infrastructure Handover

All infrastructure must remain club-controlled.

Maintain documentation for:
- Vercel.
- Supabase.
- GitHub organization.
- GitHub App.
- Resend.
- Monitoring services.
- Domain configuration.
- Secrets management.
- Deployment procedures.
- Backup and restoration.

Leadership transitions must include an infrastructure access review.

---

## 39. Risks and Mitigation

| Risk | Mitigation |
|---|---|
| Overly large scope | Phased implementation and strict MVP boundaries |
| Leadership turnover | Club-controlled infrastructure and documented handover |
| Unauthorized access | Backend RBAC, RLS and audit logs |
| GitHub webhook failures | Retries, idempotency and scheduled reconciliation |
| GitHub API limitations | Caching, rate-limit handling and monitoring |
| Private data leakage | RLS, signed URLs and visibility tests |
| Malware uploads | Signature validation, scanning and quarantine |
| Spam and bot activity | Adaptive CAPTCHA and rate limiting |
| Email delivery failures | Resend tracking and retry handling |
| Database failure | Backups and tested restoration |
| Contributor inactivity | Clear issues, onboarding and recognition |
| Poor performance | Monitoring, indexing, caching and load testing |
| Account ownership dependency | Club-controlled production accounts |

---

## 40. Open Decisions and Implementation Dependencies

The product vision and major architecture decisions are established.

The following configuration details must be confirmed during implementation:

| Item | Required decision |
|---|---|
| Official club email | Confirm sender address and domain |
| SVIT email domain | Confirm the official student email domain |
| Official website assets | Obtain approved logo, icons and branding |
| Social links | Confirm official GitHub, LinkedIn, Instagram, X, YouTube and Discord URLs |
| Supabase | Confirm plan and recovery capabilities |
| Vercel | Confirm club-controlled project and billing ownership |
| GitHub App | Register app and finalize exact permissions and webhooks |
| Resend | Verify sending domain and DNS records |
| Malware scanning | Select scanning provider and quarantine workflow |
| CAPTCHA | Configure Cloudflare Turnstile |
| Analytics | Select Plausible or Umami |
| Sentry | Configure production monitoring |
| Data retention | Confirm institutional and legal retention requirements |
| Membership rules | Define actual academic membership periods |
| Certificate templates | Obtain approved branding and signatory information |
| Privacy policy | Approve privacy and data-processing terms |
| MVP acceptance | Approve final Phase 1 feature checklist |

The existing `OSS_website` repository should be audited before implementation decisions are finalized. Current discovery treats it as greenfield because it is understood to be mostly empty, but this is not a substitute for an actual code and configuration audit.

---

## 41. Final Product Principles

All product and engineering decisions must follow these principles:

1. **Open by default:** Public projects and contribution opportunities should be accessible wherever appropriate.
2. **Secure by design:** Authorization must be enforced on the backend.
3. **GitHub-first development:** GitHub remains the source of truth for code and repository activity.
4. **Club ownership:** Infrastructure and critical accounts must survive leadership transitions.
5. **Transparent recognition:** Contributor recognition must use verified and understandable metrics.
6. **Privacy by default:** Sensitive information must not be exposed without authorization.
7. **Modular architecture:** Features must remain logically separated within the monolithic application.
8. **Phased delivery:** Build a reliable foundation before expanding the ecosystem.
9. **Contributor-friendly development:** External contributors must have a clear and documented contribution workflow.
10. **Maintainability:** Future club leaders must be able to understand, operate and extend the platform.

---

## 42. Definition of Product Completion

The platform's long-term vision is considered implemented when:

- Public, member and administrative areas operate within the unified platform.
- Authentication and membership workflows function correctly.
- RBAC and RLS enforce all access restrictions.
- GitHub integration reliably synchronizes repository information.
- Projects and contributions can be discovered and managed.
- Events and registrations operate correctly.
- Community and project collaboration features are available.
- Recruitment and sponsor workflows operate.
- Certificates and achievements can be verified.
- Analytics and reporting are permission-controlled.
- Security, privacy and audit requirements are implemented.
- Monitoring, backup and disaster recovery procedures are tested.
- The platform can be maintained and handed over between club leadership teams.

The MVP is complete independently when its Phase 1 release gates are satisfied.

---

## Conclusion

The OSS Club Platform is intended to become the central digital infrastructure of the Open Source Software Club at Sai Vidya Institute of Technology.

It is not simply an informational website. It is a long-term open-source ecosystem connecting public discovery, developer collaboration, project management, club governance and community participation.

The architecture, governance and delivery strategy are designed to ensure that the platform remains maintainable across multiple generations of club leadership.

**The immediate engineering priority is to audit the existing GitHub repository, establish the development/staging/production environments, finalize the database and RBAC foundations, and begin implementation of Phase 1.**

**Document status:** Discovery complete. Ready for technical architecture review, repository audit and MVP implementation planning.
