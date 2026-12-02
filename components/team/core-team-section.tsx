import { GraduationCap } from "lucide-react";
import { TeamAvatar } from "@/components/team/team-avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { CORE_TEAM_ROSTER, type CoreTeamEntry } from "@/lib/core-team-roster";

function LinkedInIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="currentColor" viewBox="0 0 24 24">
      <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
    </svg>
  );
}

function GitHubIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="currentColor" viewBox="0 0 24 24">
      <path d="M12 .5C5.37.5 0 5.87 0 12.5c0 5.31 3.44 9.81 8.21 11.4.6.11.82-.26.82-.58v-2.04c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.09-.75.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.49.99.11-.78.42-1.3.76-1.6-2.66-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.12-.3-.54-1.52.12-3.17 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.29-1.55 3.3-1.23 3.3-1.23.66 1.65.24 2.87.12 3.17.77.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.63-5.48 5.92.43.37.81 1.1.81 2.22v3.29c0 .32.22.7.83.58C20.57 22.31 24 17.81 24 12.5 24 5.87 18.63.5 12 .5z" />
    </svg>
  );
}

function TeamMemberCard({ entry }: { entry: CoreTeamEntry }) {
  if (!entry.name) {
    return (
      <Card className="flex h-full flex-col justify-between border-dashed bg-surface/60">
        <div>
          <div className="flex items-start justify-between gap-3">
            <span className="grid size-14 shrink-0 place-items-center rounded-full border border-dashed border-control-border bg-surface-elevated text-muted">
              <GraduationCap aria-hidden="true" className="size-6" />
            </span>
            <Badge tone="neutral">{entry.role}</Badge>
          </div>
          <h3 className="mt-4 text-base font-semibold tracking-tight text-muted">
            To be updated
          </h3>
          <p className="mt-2 text-xs leading-5 text-muted">{entry.description}</p>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 border-t border-border/70 pt-3">
          <span className="inline-flex h-8 items-center justify-center rounded-md border border-dashed border-border text-[11px] font-mono text-muted">
            LinkedIn
          </span>
          <span className="inline-flex h-8 items-center justify-center rounded-md border border-dashed border-border text-[11px] font-mono text-muted">
            GitHub
          </span>
        </div>
      </Card>
    );
  }

  return (
    <Card className="flex h-full flex-col justify-between transition hover:border-control-border">
      <div>
        <div className="flex items-start justify-between gap-3">
          <TeamAvatar
            avatarUrl={entry.avatarUrl}
            initials={entry.initials}
            name={entry.name}
          />
          <Badge tone={entry.role === "President" ? "accent" : "neutral"}>{entry.role}</Badge>
        </div>

        <h3 className="mt-4 text-base font-semibold tracking-tight text-foreground">
          {entry.name}
        </h3>

        <div className="mt-3 grid grid-cols-2 gap-2">
          {entry.linkedinUrl ? (
            <a
              aria-label={`${entry.name} LinkedIn profile`}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-border bg-surface-elevated px-2.5 text-xs font-medium text-foreground transition hover:border-[#0A66C2]/60 hover:text-[#0A66C2]"
              href={entry.linkedinUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              <LinkedInIcon className="size-3.5 shrink-0 text-[#0A66C2]" />
              <span>LinkedIn</span>
            </a>
          ) : null}
          {entry.githubUrl ? (
            <a
              aria-label={`${entry.name} GitHub profile`}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-border bg-surface-elevated px-2.5 text-xs font-medium text-foreground transition hover:border-control-border hover:text-accent-fg"
              href={entry.githubUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              <GitHubIcon className="size-3.5 shrink-0" />
              <span>GitHub</span>
            </a>
          ) : null}
        </div>
      </div>

      <p className="mt-4 border-t border-border/70 pt-3 text-xs leading-5 text-muted">
        {entry.description}
      </p>
    </Card>
  );
}

export function CoreTeamSection() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {CORE_TEAM_ROSTER.map((entry) => (
        <TeamMemberCard entry={entry} key={entry.id} />
      ))}
    </div>
  );
}
