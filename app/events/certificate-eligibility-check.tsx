export type CertificateEligibilityCheckRow = {
  condition_code: string;
  satisfied: boolean;
  message: string;
};

/**
 * Participant-facing certificate pre-check: lists every eligibility
 * requirement with its current state, so participants see all unmet
 * conditions at once (same wording the issuance guard raises).
 */
export function CertificateEligibilityCheck({ rows }: { rows: CertificateEligibilityCheckRow[] }) {
  if (rows.length === 0) return null;

  return (
    <section
      aria-labelledby="certificate-eligibility-heading"
      className="rounded-xl border border-border bg-background p-4"
    >
      <h2 className="text-sm font-semibold" id="certificate-eligibility-heading">
        Certificate eligibility
      </h2>
      <p className="mt-1 text-xs text-muted">
        Every requirement for this event&apos;s certificate, with its current state.
      </p>
      <ul className="mt-3 space-y-1.5">
        {rows.map((row) => (
          <li className="flex items-start gap-2 text-xs" key={row.condition_code}>
            <span aria-hidden="true" className={row.satisfied ? "text-[#2da44e]" : "text-amber-500"}>
              {row.satisfied ? "✓" : "✗"}
            </span>
            <span className="sr-only">{row.satisfied ? "Met: " : "Unmet: "}</span>
            <span className={row.satisfied ? "text-foreground" : "text-muted"}>{row.message}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
