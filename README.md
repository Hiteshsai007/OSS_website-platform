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
- **pnpm**: `v10.28.0` (matching `packageManager` in [package.json](package.json)). Check with `pnpm -v`. If not installed, enable Corepack:
  ```bash
  corepack enable
  corepack prepare pnpm@10.28.0 --activate
  ```
  If `corepack enable` fails due to system directory permissions (for example on Windows), run commands with `corepack pnpm <command>` instead of `pnpm <command>`.
- **Git**: `v2.30.0` or higher. Check with `git --version`.
- **Docker** (Recommended for full self-hosted local Supabase): **Docker Desktop** on Windows/macOS or **Docker Engine + Compose** on Linux. Verify Docker is running with `docker info`. The project invokes `supabase@3.4.0` via `pnpm dlx`, so no separate global Supabase CLI install is required.

---

## 🚀 Quick Start

Follow these steps to set up and run your own self-hosted local environment without needing maintainer credentials:

### 1. Clone the Repository

```bash
git clone https://github.com/Hiteshsai007/OSS_website-platform.git
cd OSS_website-platform
```

### 2. Install Dependencies

> [!IMPORTANT]
> Always use **pnpm** to install dependencies. Avoid using `npm` or `yarn` directly, as this will generate conflicting lockfiles and break CI checks.

```bash
pnpm install --frozen-lockfile
```

### 3. Configure Self-Hosted Supabase & Environment Variables

#### Option A: Self-Hosted Local Stack via Docker (Recommended)

Ensure Docker is running (`docker info`), then run:

```bash
pnpm setup:local
```

This single command automatically:
1. Verifies Docker availability.
2. Starts a self-hosted local Supabase stack (`supabase@3.4.0 start`) in Docker containers.
3. Applies every migration in [supabase/migrations/](supabase/migrations/) (`supabase@3.4.0 db reset`), including baseline public project rows in `public.projects`.
4. Creates `.env.local` from [.env.example](.env.example) (or fills blank/placeholder Supabase values in an existing `.env.local` without overwriting custom secrets) with your local API URL (`http://127.0.0.1:54321`), publishable key, JWKS URL, and server-side secret key.

Pass `--force` (`pnpm setup:local --force`) if you want to replace previously configured Supabase values in `.env.local` with local stack defaults (other keys such as `RESEND_API_KEY` are preserved).

You can also manage the local database individually with `pnpm db:start`, `pnpm db:reset`, `pnpm db:test`, `pnpm db:status`, and `pnpm db:stop`.

#### Option B: Your Own Hosted Supabase Project (No Docker)

If you cannot run Docker locally, create a free Supabase project under your own account, copy [.env.example](.env.example) to `.env.local`, fill in your project's URL and keys, and push the migrations:

```bash
cp .env.example .env.local
pnpm dlx supabase@3.4.0 link --project-ref <your-project-ref>
pnpm dlx supabase@3.4.0 db push
```

> [!NOTE]
> In local development (`pnpm dev`), if `.env.local` is missing, still contains `<placeholder>` values,
> or Supabase is unreachable/unmigrated, public discovery pages (`/`, `/projects`, `/events`,
> `/contribute`, `/team`, `/sponsors`) render a setup notice banner with empty states instead of
> crashing with a 500 error. Sign-in, member dashboards, and admin workflows require a running
> migrated Supabase instance.

### 4. Run the Development Server

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser. Hot reloading is enabled for edits across `app/`, `components/`, and `lib/`.

### 5. Local Services, Auth Testing & Seed Data

When the local Docker Supabase stack is running, you have full local tooling out of the box:

| Service | Local URL | Purpose |
|:---|:---|:---|
| **Next.js App** | `http://localhost:3000` | Public website, `/dashboard`, `/admin`, and `/api/*` routes |
| **Supabase API** | `http://127.0.0.1:54321` | PostgREST, GoTrue Auth, and Storage endpoints |
| **Supabase Studio** | `http://127.0.0.1:54323` | Local database table browser, SQL Editor, and Auth user manager |
| **Mailpit (Local SMTP)** | `http://127.0.0.1:54324` | Captures local Auth signup verification and password-reset emails (no Resend key needed) |

- **Testing signup & login locally:** Register an account at `http://localhost:3000/register`, open `http://127.0.0.1:54324` to view the confirmation email captured by Mailpit, click the confirmation link (which redirects back to `http://localhost:3000/auth/callback`), and sign in at `/login`.
- **Seed data behavior:** Migration [20261201000014_seed_featured_projects.sql](supabase/migrations/20261201000014_seed_featured_projects.sql) seeds baseline public project entries (`BullBridge`, `AgentForge`, `Dropout Signal`) automatically during `pnpm db:reset`. Other tables (events, announcements, sponsors) intentionally start empty so `pnpm db:test`
  (pgTAP RLS assertions) remains deterministic and unpublished club data is never fabricated.

### Local Setup Troubleshooting

- **`Docker is required` error:** Start Docker Desktop (or the Docker service on Linux) and confirm `docker info` succeeds before running `pnpm setup:local`.
- **Port conflict errors (`3000` or `54320`–`54329`):** Stop an existing local stack with `pnpm db:stop` or inspect running containers with `pnpm db:status`.
- **`pnpm` command not found:** Run `corepack enable` or invoke scripts as `corepack pnpm setup:local` and `corepack pnpm dev`.
- **Setup banner still visible on `http://localhost:3000`:** Ensure `.env.local` contains real local Supabase keys (not `<your-local-supabase-...>` placeholders), verify `pnpm db:status` shows running services, and restart `pnpm dev` after updating `.env.local`.

---

## 🔐 Environment Variables

Copy [.env.example](.env.example) to `.env.local` or let `pnpm setup:local` populate `.env.local` for you:

| Variable Name | Description | Required? | Default / Example Value |
|:---|:---|:---:|:---|
| `NEXT_PUBLIC_SITE_URL` | Origin used for invitation links, metadata, and certificates | Required for invitations & downloads | `http://localhost:3000` |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase API URL | Required for DB & Auth | `http://127.0.0.1:54321` (local) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser-safe Supabase publishable/anon key | Required for DB & Auth | Populated by `pnpm setup:local` |
| `SUPABASE_URL` | Server-side Supabase API URL | Optional / local parity | `http://127.0.0.1:54321` (local) |
| `SUPABASE_PUBLISHABLE_KEY` | Server-side Supabase publishable key | Optional / local parity | Populated by `pnpm setup:local` |
| `SUPABASE_JWKS_URL` | Supabase Auth JWKS endpoint | Optional / local parity | `http://127.0.0.1:54321/auth/v1/.well-known/jwks.json` |
| `SUPABASE_SECRET_KEY` | Server-only Supabase secret key (used by `/api/health/sync`, `/api/webhooks/github`, and cron routes) | Required for sync/webhook routes | Populated in `.env.local` by `pnpm setup:local`; never prefix with `NEXT_PUBLIC_` |
| `RESEND_API_KEY` | Server-only API key used to deliver invitation and contact emails | Optional (only for invitations & contact form) | Leave blank locally unless testing Resend |
| `RESEND_FROM_EMAIL` | Verified sender address for Resend emails | Optional (only with `RESEND_API_KEY`) | Example: `OSS Club <members@example.org>` |
| `CONTACT_INQUIRY_RECIPIENT` | Club inbox that receives contact form submissions | Optional (only for contact form) | Leave blank locally unless testing contact form |
| `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_WEBHOOK_SECRET` | Server-side read-only GitHub repository synchronization | Optional (only for GitHub sync) | Leave blank locally; never use a PAT |
| `CRON_SECRET` | Bearer secret protecting scheduled cron endpoints | Optional | Leave blank locally unless invoking `/api/cron/*` |
| `SENTRY_DSN` | Error monitoring DSN | Optional | Leave blank locally |

Membership invitations require a verified Resend sender and the site's origin (`http://localhost:3000` locally, HTTPS in production). Local Auth signup verification and password-reset emails do **not** require Resend—they are captured locally by Mailpit (`http://127.0.0.1:54324`).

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
├── scripts/                      # Local setup and repository check scripts
├── supabase/migrations/          # Version-controlled database migrations
├── supabase/tests/               # pgTAP RLS and database workflow tests
├── .github/workflows/            # Repository CI and security workflows
├── .env.example                  # Template of required environment variables
├── package.json                  # Dependencies and scripts
└── pnpm-lock.yaml                # pnpm dependency lockfile
```

---

## 📜 Available Scripts

Run these scripts from the repository root using `pnpm <script>` (or `corepack pnpm <script>`):

| Command | Action | Purpose |
|:---|:---|:---|
| `pnpm setup:local` | `node scripts/setup-local.mjs` | Starts local Supabase in Docker, runs migrations, and configures `.env.local` |
| `pnpm dev` | `next dev` | Starts local development server at `http://localhost:3000` |
| `pnpm build` | `next build` | Creates an optimized production build |
| `pnpm start` | `next start` | Runs the compiled production build locally |
| `pnpm lint` | `eslint` | Checks code quality |
| `pnpm type-check` | `tsc --noEmit` | Validates TypeScript types |
| `pnpm test` | `vitest run` | Runs unit and integration test suites |
| `pnpm test:watch` | `vitest` | Runs Vitest in watch mode |
| `pnpm db:start` | `pnpm dlx supabase@3.4.0 start` | Starts local Supabase Docker containers |
| `pnpm db:stop` | `pnpm dlx supabase@3.4.0 stop` | Stops local Supabase Docker containers |
| `pnpm db:status` | `pnpm dlx supabase@3.4.0 status` | Prints local Supabase container status and endpoints |
| `pnpm db:reset` | `pnpm dlx supabase@3.4.0 db reset` | Replays all migrations cleanly from scratch |
| `pnpm db:test` | `pnpm dlx supabase@3.4.0 test db` | Runs pgTAP RLS and database tests |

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
