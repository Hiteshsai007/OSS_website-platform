# Storage security

This document describes the upload, scanning, and storage model implemented for
Issue #31 (PRD sections 22.1–22.2). The core guarantee: **no file becomes
accessible in its destination bucket before its security checks are complete,
and files whose scanning is unavailable or unclean stay quarantined** — never
trusted by default.

## Bucket layout

| Bucket | Visibility | Contents | Size cap | Upload permission |
|---|---|---|---|---|
| `profile-images` | public read | profile pictures | 2 MB | owner (path prefix = user id), staged pipeline only |
| `project-assets` | public read | project images/PDFs | 10 MB | active project leads/maintainers (path prefix = project id), staged pipeline only |
| `event-gallery-media` | private | consent-managed event photos | 10 MB | event managers (MFA-gated, PR #74) |
| `recruitment-resumes` | private | application resumes | 5 MB | applicant stages via pipeline; reviewers read via 300-second signed URLs |
| `issue-attachments` | private | issue files | 10 MB | issue participants |
| `admin-documents` | private | administrative documents | 25 MB | `documents.manage` (president, vice-president, secretary) |
| `upload-quarantine` | private | staged uploads awaiting scans | 25 MB | uploader (path prefix = user id) |

Every bucket enforces its MIME allowlist and size cap at the storage layer
(`storage.buckets.allowed_mime_types` / `file_size_limit`) in addition to the
application checks below.

## Upload pipeline (stage → validate → scan → promote)

Application upload paths (see `lib/storage/upload-pipeline.ts`, used by the
recruitment resume flow) run the same sequence:

1. **Validate** (`lib/storage/file-validation.ts`): non-empty, size cap,
   extension allowlist, declared-MIME agreement, and **magic-byte signature
   checks** — the file contents must match the claimed type, and filenames are
   reduced to a safe generated object path (no user-controlled path segments).
2. **Stage**: the bytes are uploaded to the private `upload-quarantine` bucket
   under the uploader's prefix and registered in `storage_object_scans`.
3. **Scan** (`lib/storage/scanner.ts`): the built-in signature scanner checks
   the EICAR test signature and any configured denylist entries. A provider
   outage or unclassifiable verdict produces `unavailable`/`unscannable`.
4. **Promote**: `promote_storage_object` authorizes the move **only** when the
   scan verdict is `clean`, and the bytes are copied to the destination bucket
   (`complete_storage_promotion` closes the ledger row). Any other verdict
   fails closed: the object stays in quarantine and the upload errors.

**Enforcement is server-side.** A `BEFORE INSERT` trigger on `storage.objects`
rejects direct uploads to `profile-images` and `project-assets` unless a clean,
promotion-authorized ledger row exists for that exact destination — bypassing
the pipeline cannot publish a file. Private buckets never serve public URLs at
all (pgTAP asserts anonymous access sees no objects in `recruitment-resumes`
or `admin-documents`).

## Scanning integration

`lib/storage/scanner.ts` is the plug point for a real antivirus provider:

- The built-in `builtin-signature-v1` scanner detects the standard EICAR test
  file and denylist signatures only. It is **not** a substitute for a full
  antivirus engine; production deployments should integrate a provider and
  record its verdicts through `record_storage_object_scan`.
- Until a scan reports `clean`, nothing is promoted. If the scanning provider
  is unavailable, files remain quarantined (PRD §22.1 fail-closed rule).

## Audit trail

`storage_audit_events` records staged uploads, scan verdicts (including
infected and failed scans), promotion authorizations/blocks, completed
promotions, rejected direct uploads, signed-URL issuance, and deletes. Reads
require the `audit.read` permission (`list_storage_audit_events`); writes are
server-side only (`log_storage_audit`).

## Tests

- `supabase/tests/storage_security.test.sql` — bucket layout, fail-closed
  promotion (unscanned and infected objects can never be promoted), audit
  coverage, permission gates, anonymous non-access to private files, and the
  direct-upload gate on public buckets.
- `lib/storage/file-validation.test.ts`, `lib/storage/scanner.test.ts`,
  `lib/storage/upload-pipeline.test.ts` — magic-byte/mismatch cases, EICAR
  detection, and the pipeline's fail-closed behaviours.

Known remaining work is tracked in Issue #31 (for example wiring the same
pipeline into the gallery and issue-attachment upload surfaces when those UIs
land, and replacing the built-in scanner with a hosted antivirus provider).
