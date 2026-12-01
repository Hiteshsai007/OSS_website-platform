<p align="center">
  <a href="https://github.com/Hiteshsai007/OSS_website-platform">
    <img src="https://raw.githubusercontent.com/Hiteshsai007/OSS_website-platform/main/public/assets/brand/logo.png" alt="Open Source Software Club Logo" width="140" height="140" />
  </a>
</p>

<h1 align="center">Open Source Software Club Website</h1>

<p align="center">
  <strong>The official web platform of the Open Source Software Club at Sai Vidya Institute of Technology, Bengaluru.</strong>
</p>

<p align="center">
  <a href="https://github.com/Hiteshsai007/OSS_website-platform/actions/workflows/ci.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/Hiteshsai007/OSS_website-platform/ci.yml?branch=main&style=for-the-badge&logo=github&label=Build" alt="Build Status" />
  </a>
  <a href="https://opensource.org/licenses/MIT">
    <img src="https://img.shields.io/badge/License-MIT-blue.svg?style=for-the-badge" alt="License: MIT" />
  </a>
  <a href="https://github.com/Hiteshsai007/OSS_website-platform/pulls">
    <img src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg?style=for-the-badge" alt="PRs Welcome" />
  </a>
  <a href="https://nextjs.org/">
    <img src="https://img.shields.io/badge/Next.js-14+-000000?style=for-the-badge&logo=next.js&logoColor=white" alt="Next.js" />
  </a>
  <a href="https://www.typescriptlang.org/">
    <img src="https://img.shields.io/badge/TypeScript-5+-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  </a>
  <a href="https://tailwindcss.com/">
    <img src="https://img.shields.io/badge/Tailwind_CSS-3.4+-38B2AC?style=for-the-badge&logo=tailwind-css&logoColor=white" alt="Tailwind CSS" />
  </a>
  <a href="https://supabase.com/">
    <img src="https://img.shields.io/badge/Supabase-Database-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white" alt="Supabase" />
  </a>
  <a href="https://vercel.com/">
    <img src="https://img.shields.io/badge/Deployed_on-Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white" alt="Vercel Deployment" />
  </a>
  <a href="https://github.com/Hiteshsai007/OSS_website-platform/actions/workflows/security.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/Hiteshsai007/OSS_website-platform/security.yml?branch=main&style=for-the-badge&logo=github&label=Security" alt="Security Status" />
  </a>
  <a href="https://github.com/Hiteshsai007/OSS_website-platform/blob/main/docs/CI_CD.md">
    <img src="https://img.shields.io/badge/CI%2FCD-documented-22C55E?style=for-the-badge&logo=githubactions&logoColor=white" alt="CI/CD documented" />
  </a>
</p>

---

## 📌 Table of Contents

- [About the Project](#-about-the-project)
- [Mission & Vision](#-mission--vision)
- [Key Features](#-key-features)
- [Screenshots](#-screenshots)
- [Tech Stack](#-tech-stack)
- [Prerequisites](#-prerequisites)
- [Quick Start](#-quick-start)
- [Environment Variables](#-environment-variables)
- [Project Structure](#-project-structure)
- [Available Scripts](#-available-scripts)
- [Continuous Integration & Deployment](#-continuous-integration--deployment)
- [Contributing](#-contributing)
- [Maintainers](#-maintainers)
- [License](#-license)
- [Acknowledgments](#-acknowledgments)

---

## 📖 About the Project

The **OSS Club Platform** is the public website and planned member and administration platform for the **Open Source Software Club** at **Sai Vidya Institute of Technology (SVIT)**, Bengaluru. Its authoritative scope is the [Product Requirements Document](docs/PRD.md).

The repository represents our commitment to modern web development standards, inclusive open-source practices, and peer-to-peer technical mentorship.

### 🎯 Mission & Vision

- **Open-source participation:** Make projects and contribution opportunities discoverable to students and external contributors.
- **Ship Real Software:** Transition from toy academic projects to production-grade software that solves community and institutional challenges.
- **Foster Community:** Create a welcoming, harassment-free environment where curious beginners and experienced hackers build together.
- **Connect with Global Open Source:** Bridge campus talent with major global initiatives like Google Summer of Code (GSoC), Hacktoberfest, LFX Mentorship, and Outreachy.

---

## Current Implementation

This repository is being delivered in phases against the
[Product Requirements Document](docs/PRD.md). Core public routes, authentication
and MFA, membership lifecycle, RBAC foundation, project workflows, read-only
GitHub synchronization, contribution requests, event registration/attendance/
certificates, recruitment workflows, homepage CMS, contact inquiries, and
CI/pgTAP gates are implemented; see
[implementation status](docs/IMPLEMENTATION_STATUS.md) for verified coverage.

The PRD explicitly excludes learning-resource pages, direct messaging, QR attendance, website-driven GitHub write operations and microservices. Do not treat older planning documents in `docs/` as current requirements; the supplied [PRD](docs/PRD.md) is authoritative.

---

## 📸 Screenshots

Screenshots and public statistics will be added only after the corresponding platform features and verified data are available.

---

## 🛠️ Tech Stack

### Current implementation
- Next.js App Router, React, TypeScript, Tailwind CSS and Lucide.
- Supabase PostgreSQL and Auth integration are being established.
- pnpm, ESLint, Vitest and GitHub Actions provide the current toolchain.

Supabase Storage, Realtime, Edge Functions, Resend, Sentry and shadcn/ui are in the target PRD stack but have not yet been integrated.

---

## 📋 Prerequisites

Before running the project locally, verify that your development environment meets the following requirements:

- **Node.js**: `v22` LTS recommended (`v18.17.0` or higher). Check with `node -v`.
- **pnpm**: `v10.28.0` (matching `packageManager` in `package.json`). Check with `pnpm -v`. If not installed, run:
  ```bash
  corepack enable
  corepack prepare pnpm@10.28.0 --activate
  ```
- **Git**: `v2.30.0` or higher. Check with `git --version`.
- **Docker + Supabase CLI** (Recommended for full local database, auth, storage, and pgTAP tests via `pnpm setup:local`).

---

## 🚀 Quick Start

Follow these steps to set up the project locally on your machine:

### 1. Clone the Repository

```bash
git clone https://github.com/Hiteshsai007/OSS_website-platform.git
cd OSS_website-platform
```

### 2. Install Dependencies

> [!IMPORTANT]
> Always use **pnpm** to install dependencies. Avoid using `npm` or `yarn` directly, as this will generate conflicting lockfiles and break CI checks.

```bash
pnpm install
```

### 3. Configure Supabase & Environment Variables

#### Option A: Full Local Stack (Recommended, requires Docker)

Run the one-command local bootstrap to start Supabase, apply all migrations in `supabase/migrations/`, and generate `.env.local` if it does not exist:

```bash
pnpm setup:local
```

You can also manage the local database individually with `pnpm db:start`, `pnpm db:reset`, `pnpm db:test`, `pnpm db:status`, and `pnpm db:stop`.

#### Option B: Hosted Supabase Project

Copy `.env.example` to `.env.local`, configure your hosted project URL and publishable key, and push the migrations:

```bash
cp .env.example .env.local
pnpm dlx supabase@3.4.0 link --project-ref <your-project-ref>
pnpm dlx supabase@3.4.0 db push
```

> [!NOTE]
> In local development (`pnpm dev`), if `.env.local` is missing or the database migrations have not been applied yet, public discovery pages (`/`, `/projects`, `/events`, `/contribute`, `/team`) will show a setup banner with empty states instead of crashing with a 500 error. Sign-in, member dashboards, and admin workflows require a migrated Supabase instance.

### 4. Run the Development Server

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to view the application. Hot reloading is enabled; edits in `app/` will reflect immediately.

---

## 🔐 Environment Variables

The following environment variables are required or optional depending on your local development scope. Add them to your `.env.local` file:

| Variable Name | Description | Required? | Default / Example Value |
|:---|:---|:---:|:---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | Required for authentication | Set locally in `.env.local` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser-safe Supabase publishable key | Required for authentication | Set locally in `.env.local` |
| `NEXT_PUBLIC_SITE_URL` | HTTPS site origin used to construct membership invitation links | Required for membership invitations | For local development, use `http://localhost:3000` |
| `RESEND_API_KEY` | Server-only API key used to deliver membership invitation and contact emails | Required for membership invitations and contact inquiries | Configure a verified Resend account |
| `RESEND_FROM_EMAIL` | Verified sender address for membership and contact emails | Required for membership invitations and contact inquiries | Example: `OSS Club <members@example.org>` |
| `CONTACT_INQUIRY_RECIPIENT` | Club inbox that receives public contact form submissions | Required for contact inquiries | Configure an authorized club mailbox |
| `SUPABASE_SECRET_KEY` | Server-only Supabase secret, if a later trusted server feature requires it | Not currently used | Never expose with `NEXT_PUBLIC_` |
| GitHub App credentials | Server-side read-only repository synchronization | Not configured | Do not use a personal access token |

Membership invitations require a verified Resend sender and the site's HTTPS origin. Configure the Supabase Auth site URL and allow the site's `/auth/callback` URL so account verification can return invitees to their invitation.

The public contact form requires the Resend settings above plus `CONTACT_INQUIRY_RECIPIENT`. Contact submissions are private, rate-limited to three per email address per hour, and visible in the administration inbox only to users with contact-management permission.

> [!CAUTION]
> Never commit `.env.local`, production secrets, or private API keys to GitHub. GitHub integration is read-only; the website must not write to repositories or use a personal access token.

---

## 📁 Project Structure

The project currently uses this layout:

```text
OSS_website/
├── app/                          # Public, auth, dashboard and admin routes
├── components/                   # Shared layout and authentication UI
├── docs/                         # PRD, roadmap and implementation status
├── lib/                          # Supabase clients and shared helpers
├── supabase/migrations/          # Version-controlled database migrations
├── .github/workflows/            # Repository CI and security workflows
├── .env.example                  # Template of required environment variables
├── package.json                  # Dependencies and scripts
└── pnpm-lock.yaml                # pnpm dependency lockfile
```

---

## 📜 Available Scripts

Run these scripts from the repository root using `pnpm <script>`:

| Command | Action | Purpose |
|:---|:---|:---|
| `pnpm dev` | `next dev` | Starts local development server at `http://localhost:3000` |
| `pnpm build` | `next build` | Creates an optimized production build |
| `pnpm start` | `next start` | Runs the compiled production build locally |
| `pnpm lint` | `eslint` | Checks code quality |
| `pnpm type-check` | `tsc --noEmit` | Validates TypeScript types |
| `pnpm test` | `vitest run` | Runs unit and integration test suites |

---

## 🚦 Continuous Integration & Deployment

Every pull request passes through a quality gate before it can reach `main`.
The full design is documented in **[docs/CI_CD.md](docs/CI_CD.md)**; this is the
summary.

### Required checks

| Check | Guarantees |
|:---|:---|
| **Repository Hygiene** | no forbidden files, no oversized files, valid YAML, valid `CODEOWNERS` |
| **PR Conventions** | Conventional Commit title, valid branch name, reviewable size, linear history (re-runs when you edit the title) |
| **Verify** | ESLint · TypeScript · Prettier · Vitest · `next build` |
| **Secret Scan** | no credential material in any tracked file, no private keys |
| **Dependency Review** | no new moderate-or-higher vulnerability, no disallowed licence |

### What is blocked, mechanically

| Never commit | Enforced by |
|:---|:---|
| `.env`, `*.pem`, `*.key`, private keys | `check-forbidden-files.sh`, `check-secrets.sh` |
| `package-lock.json`, `yarn.lock`, `.npmrc` | `check-lockfiles.sh` |
| `node_modules/`, `.next/`, `dist/`, `coverage/` | `check-forbidden-files.sh` |
| `.DS_Store`, `Thumbs.db`, `*.swp`, `.idea/` | `check-forbidden-files.sh` |
| Files larger than 1 MiB | `check-large-files.sh` |
| Trailing whitespace, tabs, CRLF, missing final newline | `check-text-hygiene.sh` |
| Non-Conventional-Commit messages | `check-commit-msg.sh`, `check-pr-meta.sh` |
| Merge commits, force-pushes and direct pushes to `main` | `Protect main` ruleset |
| Changes to `release/**`, `hotfix/**`, `support/**` without review | `Protect release branches` ruleset |
| Deleting or moving a `v*` release tag, non-semver tag names | `Protect release tags` ruleset |
| Branch names that do not follow `<type>/<description>` | `Branch naming` ruleset |
| Unreviewed changes to `supabase/migrations`, `lib/github`, `lib/rbac` | `.github/CODEOWNERS` |

The rulesets live in `.github/branch-protection/rulesets/` and are applied with
`bash .github/branch-protection/apply.sh`. They are validated in CI by
`check-rulesets.sh`, so a required status check that names a job no workflow
emits fails the build instead of silently making a branch unmergeable.

### Run the same gate locally

```bash
git config core.hooksPath .githooks   # once per clone (or: ./scripts/install-hooks.sh)
./scripts/checks/run-all.sh           # run everything, on demand
```

The hooks call the **same scripts** as CI, so what is blocked locally is exactly
what is blocked in the cloud.

### Deployment

**Vercel** handles deployment natively — a Preview per pull request, Production
on `main`. GitHub Actions is the quality gate, not the deployer. Production
database migrations are the one exception: they run through
`.github/workflows/db-migrate.yml` behind manual approval, never automatically
from a pull request.

---

## 🤝 Contributing

We warmly welcome contributions from students, faculty, alumni, and external open-source enthusiasts! Whether you're fixing a typo in documentation, improving UI accessibility, or adding a new feature:

1. Read our **[Contributing Guide](CONTRIBUTING.md)** for our step-by-step workflow, Git branch naming standards, and coding conventions.
2. Review our **[Code of Conduct](CODE_OF_CONDUCT.md)** to understand our community standards and pledge.
3. Check the **[Issues Tab](https://github.com/Hiteshsai007/OSS_website-platform/issues)** for issues marked `good first issue` or `help wanted`.

---

## 🛡️ Security

If you discover a security vulnerability within this project, please **do not open a public issue**. Refer to our **[Security Policy](SECURITY.md)** for responsible disclosure procedures and private reporting channels.

---

## 👨‍💻 Maintainers & Core Team

This project is actively maintained by the student leads and faculty coordinator of the Open Source Software Club at Sai Vidya Institute of Technology:

| Role | Name | GitHub |
|:---|:---|:---|
| **Faculty Coordinator** | [PLACEHOLDER: Faculty Coordinator Name] | — |
| **Club President** | B V Hitesh Sai | [@Hiteshsai007](https://github.com/Hiteshsai007) |
| **Vice President** | Tarun N | [@Tarun4201](https://github.com/Tarun4201) |
| **Vice President** | Harsha B | [@harshab054](https://github.com/harshab054) |
| **Technical Lead** | Siddharth C | [@NizzyStark](https://github.com/NizzyStark) |
| **Technical Lead** | Yashwanth Gowda H | [@Yashwanth-202011](https://github.com/Yashwanth-202011) |
| **Secretary** | Rakshita J K | [@Rakshitha-JK7](https://github.com/Rakshitha-JK7) |
| **Joint Secretary** | Shreekara Bhatt | [@Shreekar-cloud](https://github.com/Shreekar-cloud) |

Want to become a maintainer? Demonstrate active contributions, thoughtful PR reviews, and community support in accordance with our club charter.

---

## 📄 License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for complete terms and copyright notices.

*(Pending formal organizational approval by the SVIT OSS Club governing body).*

---

## 🙏 Acknowledgments

- **[Sai Vidya Institute of Technology (SVIT), Bengaluru](https://saividya.ac.in/)** — For providing institutional patronage, computing infrastructure, and support for open-source initiatives.
- **[shadcn/ui](https://ui.shadcn.com/)** by [@shadcn](https://twitter.com/shadcn) — For the exceptional UI component architecture.
- **[Vercel](https://vercel.com/)** — For powering our continuous deployments and edge hosting.
- **[Supabase](https://supabase.com/)** — For the open-source backend and database infrastructure.
- **All Student Contributors** — Whose lines of code, feedback, and passion turn this project into a vibrant reality.

<p align="center">
  Built with ❤️ by the <strong>Open Source Software Club</strong> @ SVIT Bengaluru
</p>
