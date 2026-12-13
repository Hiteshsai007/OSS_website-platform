"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import {
  issueEventCertificateAction,
  revokeEventCertificateAction,
  saveCertificateTemplateAction,
  type EventActionState,
} from "@/app/admin/events/actions";
import {
  APPROVED_CERTIFICATE_SIGNATORIES,
  DEFAULT_CERTIFICATE_SIGNATORY,
  OFFICIAL_CERTIFICATE_ACCENT_COLOR,
  OFFICIAL_CERTIFICATE_ISSUER,
  type Certificate,
  type CertificateHistoryEntry,
  type CertificateTemplate,
} from "@/lib/certificate-schema";
import { registrationStatuses } from "@/lib/event-schema";

const initialState: EventActionState = {};
const CUSTOM_SIGNATORY_OPTION = "custom";

type CertificateRegistration = {
  id: string;
  displayName: string | null;
  status: (typeof registrationStatuses)[number];
  eligibilityReasons: string[];
};

export function CertificateManager({
  eventId,
  registrations,
  template,
  certificates,
  history,
}: {
  eventId: string;
  registrations: CertificateRegistration[];
  template: CertificateTemplate | null;
  certificates: Certificate[];
  history: CertificateHistoryEntry[];
}) {
  const templateSaveAction = saveCertificateTemplateAction.bind(null, eventId);
  const [templateState, templateFormAction, templatePending] = useActionState(
    templateSaveAction,
    initialState,
  );

  const certificateByRegistration = new Map<string, Certificate[]>();
  const certificateById = new Map(certificates.map((certificate) => [certificate.id, certificate]));

  for (const certificate of certificates) {
    const previous = certificateByRegistration.get(certificate.registration_id) ?? [];
    previous.push(certificate);
    certificateByRegistration.set(certificate.registration_id, previous);
  }

  return (
    <section aria-labelledby="event-certificates-heading" className="mt-10">
      <h2 className="text-xl font-semibold" id="event-certificates-heading">Certificates</h2>
      <p className="mt-2 text-sm text-[var(--muted)]">
        Configure the official club certificate branding, authorized signatory details, and eligibility rules before issuing certificates.
        All selected rules must be met; every unmet rule is listed per participant.
      </p>

      <CertificateTemplateForm
        formAction={templateFormAction}
        key={template?.updated_at ?? "new-template"}
        pending={templatePending}
        state={templateState}
        template={template}
      />

      <h3 className="mt-8 text-lg font-semibold">Participant eligibility and issuance</h3>
      {registrations.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-[var(--border)] p-6 text-sm text-[var(--muted)]">
          There are no registrations to evaluate.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
          {registrations.map((registration) => (
            <RegistrationCertificate
              certificates={certificateByRegistration.get(registration.id) ?? []}
              eventId={eventId}
              key={registration.id}
              registration={registration}
            />
          ))}
        </ul>
      )}

      {history.length > 0 && (
        <div className="mt-8">
          <h3 className="text-lg font-semibold">Issuance and revocation history</h3>
          <ol className="mt-3 space-y-2 text-sm">
            {history.map((entry) => {
              const certificate = certificateById.get(entry.certificate_id);
              const participantName = registrations.find(
                (registration) => registration.id === certificate?.registration_id,
              )?.displayName || certificate?.participant_name || "Participant";

              return (
                <li className="rounded-lg border border-[var(--border)] p-3" key={entry.id}>
                  <span className="font-medium capitalize">{entry.action}</span>
                  {" "}certificate for {participantName}
                  <span className="text-[var(--muted)]">
                    {" "}· {formatDate(entry.created_at)}
                    {entry.reason ? ` · ${entry.reason}` : ""}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}

function resolvePresetId(signatoryName: string, signatoryTitle: string): string {
  const match = APPROVED_CERTIFICATE_SIGNATORIES.find(
    (entry) =>
      entry.name === signatoryName.trim() && entry.title === signatoryTitle.trim(),
  );
  return match ? match.id : CUSTOM_SIGNATORY_OPTION;
}

function CertificateTemplateForm({
  template,
  state,
  formAction,
  pending,
}: {
  template: CertificateTemplate | null;
  state: EventActionState;
  formAction: (payload: FormData) => void;
  pending: boolean;
}) {
  const conditions = template?.eligibility_conditions ?? ["attendance"];

  const initialSignatoryName = template
    ? template.signatory_name
    : DEFAULT_CERTIFICATE_SIGNATORY.name;
  const initialSignatoryTitle = template
    ? template.signatory_title
    : DEFAULT_CERTIFICATE_SIGNATORY.title;

  const [signatoryName, setSignatoryName] = useState(initialSignatoryName);
  const [signatoryTitle, setSignatoryTitle] = useState(initialSignatoryTitle);
  const [isCustomSignatory, setIsCustomSignatory] = useState(
    () => resolvePresetId(initialSignatoryName, initialSignatoryTitle) === CUSTOM_SIGNATORY_OPTION,
  );
  const selectedPreset = isCustomSignatory
    ? CUSTOM_SIGNATORY_OPTION
    : resolvePresetId(signatoryName, signatoryTitle);

  function handlePresetChange(presetId: string) {
    if (presetId === CUSTOM_SIGNATORY_OPTION) {
      setIsCustomSignatory(true);
      return;
    }
    const preset = APPROVED_CERTIFICATE_SIGNATORIES.find(
      (entry) => entry.id === presetId,
    );
    if (!preset) return;
    setIsCustomSignatory(false);
    setSignatoryName(preset.name);
    setSignatoryTitle(preset.title);
  }

  return (
    <form action={formAction} className="mt-5 grid gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <h3 className="text-lg font-semibold">Certificate template &amp; signatory</h3>
        <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
          Generated PDFs embed the official OSS Club emblem, institutional SVIT header, unique{" "}
          <span className="font-mono">OSS-YYYY</span> certificate identifier, and QR verification link.
          Select an approved Core Team signatory below or enter an authorized event co-signatory.
        </p>
      </div>
      <Field
        defaultValue={template?.title ?? "Certificate of Participation"}
        label="Certificate title"
        maxLength={120}
        name="title"
        required
      />
      <Field
        defaultValue={template?.issuer_name ?? OFFICIAL_CERTIFICATE_ISSUER}
        label="Issuing organization"
        maxLength={120}
        name="issuer_name"
        required
      />
      <label className="block sm:col-span-2">
        <span className="text-sm font-medium">Official club signatory preset</span>
        <select
          className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
          onChange={(event) => handlePresetChange(event.target.value)}
          value={selectedPreset}
        >
          {APPROVED_CERTIFICATE_SIGNATORIES.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name} — {entry.title}
            </option>
          ))}
          <option value={CUSTOM_SIGNATORY_OPTION}>
            Custom authorized signatory
          </option>
        </select>
        <span className="mt-1 block text-xs text-[var(--muted)]">
          Faculty Coordinator co-signatory presets remain withheld until official institutional appointment.
        </span>
      </label>
      <label className="block">
        <span className="text-sm font-medium">Signatory name</span>
        <input
          className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
          maxLength={120}
          name="signatory_name"
          onChange={(event) => setSignatoryName(event.target.value)}
          required
          value={signatoryName}
        />
      </label>
      <label className="block">
        <span className="text-sm font-medium">Signatory title</span>
        <input
          className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
          maxLength={120}
          name="signatory_title"
          onChange={(event) => setSignatoryTitle(event.target.value)}
          required
          value={signatoryTitle}
        />
      </label>
      <label className="block">
        <span className="text-sm font-medium">Accent color</span>
        <input
          className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2"
          defaultValue={template?.accent_color ?? OFFICIAL_CERTIFICATE_ACCENT_COLOR}
          name="accent_color"
          type="color"
        />
      </label>
      <fieldset className="space-y-2 sm:col-span-2">
        <legend className="text-sm font-medium">Eligibility requirements</legend>
        <label className="flex items-center gap-2 text-sm">
          <input defaultChecked={conditions.includes("attendance")} name="eligibility_conditions" type="checkbox" value="attendance" />
          Marked attended
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input defaultChecked={conditions.includes("registration_approval")} name="eligibility_conditions" type="checkbox" value="registration_approval" />
          Registration approved by an organizer
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input defaultChecked={conditions.includes("feedback_submission")} name="eligibility_conditions" type="checkbox" value="feedback_submission" />
          Event feedback submitted
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input defaultChecked={conditions.includes("participation_duration")} name="eligibility_conditions" type="checkbox" value="participation_duration" />
          Participation duration recorded (check-in/check-out)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input defaultChecked={conditions.includes("assessment_completion")} name="eligibility_conditions" type="checkbox" value="assessment_completion" />
          Required work verified by an organizer
        </label>
        <label className="block max-w-xs">
          <span className="text-sm font-medium">Minimum attended minutes</span>
          <input
            className="mt-2 h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
            defaultValue={template?.eligibility_parameters.min_attended_minutes ?? ""}
            max={10080}
            min={0}
            name="min_attended_minutes"
            type="number"
          />
          <span className="mt-1 block text-xs text-[var(--muted)]">
            Used by the participation duration condition; leave empty to accept any recorded session.
          </span>
        </label>
      </fieldset>
      {state.error && <p className="text-sm text-red-500 sm:col-span-2" role="alert">{state.error}</p>}
      {state.success && <p className="text-sm text-[#2da44e] sm:col-span-2" role="status">{state.success}</p>}
      <div className="sm:col-span-2">
        <button className="rounded-md bg-[#1f6f3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#238636] disabled:opacity-60" disabled={pending} type="submit">
          {pending ? "Saving..." : "Save template"}
        </button>
      </div>
    </form>
  );
}

function RegistrationCertificate({
  eventId,
  registration,
  certificates,
}: {
  eventId: string;
  registration: CertificateRegistration;
  certificates: Certificate[];
}) {
  const activeCertificate = certificates.find((certificate) => certificate.status === "issued");
  const latestCertificate = certificates[0];
  const participantName = registration.displayName || "Attendee";

  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <p className="font-medium">{participantName}</p>
        <p className="mt-1 text-xs capitalize text-[var(--muted)]">
          Registration: {registration.status.replaceAll("_", " ")}
        </p>
        {registration.eligibilityReasons.length > 0 && (
          <div className="mt-2 text-xs text-[var(--muted)]">
            <p>Not eligible until every requirement is met:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {registration.eligibilityReasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        )}
        {latestCertificate?.status === "revoked" && (
          <p className="mt-2 text-xs text-amber-500">
            Previous certificate revoked: {latestCertificate.revocation_reason}
          </p>
        )}
      </div>

      {activeCertificate ? (
        <div className="flex flex-wrap items-start gap-3">
          <Link
            className="rounded-md border border-[var(--border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--surface)]"
            href={`/api/certificates/${activeCertificate.id}/download`}
          >
            Download PDF
          </Link>
          <RevokeCertificate eventId={eventId} certificate={activeCertificate} />
        </div>
      ) : registration.eligibilityReasons.length > 0 ? null : (
        <IssueCertificate eventId={eventId} registration={registration} />
      )}
    </li>
  );
}

function IssueCertificate({
  eventId,
  registration,
}: {
  eventId: string;
  registration: CertificateRegistration;
}) {
  const action = issueEventCertificateAction.bind(null, eventId, registration.id);
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <div className="flex flex-col items-end gap-2">
      <form action={formAction}>
        <button className="rounded-md bg-[#1f6f3a] px-3 py-2 text-xs font-semibold text-white hover:bg-[#238636] disabled:opacity-60" disabled={pending} type="submit">
          {pending ? "Issuing..." : "Issue certificate"}
        </button>
      </form>
      {state.error && <p className="max-w-xs text-right text-xs text-red-500" role="alert">{state.error}</p>}
      {state.success && <p className="text-right text-xs text-[#2da44e]" role="status">{state.success}</p>}
    </div>
  );
}

function RevokeCertificate({
  eventId,
  certificate,
}: {
  eventId: string;
  certificate: Certificate;
}) {
  const action = revokeEventCertificateAction.bind(null, eventId, certificate.id);
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <form action={formAction} className="flex flex-col items-end gap-2">
      <input
        aria-label={`Reason for revoking ${certificate.certificate_number}`}
        className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-xs sm:w-64"
        maxLength={1000}
        name="reason"
        placeholder="Revocation reason"
        required
      />
      <button className="rounded-md border border-red-500/50 px-3 py-2 text-xs font-semibold text-red-400 hover:bg-red-950/30 disabled:opacity-60" disabled={pending} type="submit">
        {pending ? "Revoking..." : "Revoke"}
      </button>
      {state.error && <p className="max-w-xs text-right text-xs text-red-500" role="alert">{state.error}</p>}
      {state.success && <p className="text-right text-xs text-[#2da44e]" role="status">{state.success}</p>}
    </form>
  );
}

function Field({
  label,
  name,
  ...attributes
}: {
  label: string;
  name: string;
  defaultValue?: string;
  maxLength?: number;
  required?: boolean;
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium">{label}</span>
      <input
        className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
        name={name}
        {...attributes}
      />
    </label>
  );
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
}
