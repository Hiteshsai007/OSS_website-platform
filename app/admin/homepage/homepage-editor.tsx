"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { formatEventDate } from "@/lib/event-schema";
import { homepageSectionKeys, type HomepageContent } from "@/lib/homepage-content-schema";
import { saveHomepageContentAction, type HomepageActionState } from "./actions";

const initialState: HomepageActionState = {};

const contentFields: Array<{
  name: Exclude<keyof HomepageContent, "sections" | "featured_event_ids">;
  label: string;
  section: string;
  multiline?: boolean;
  url?: boolean;
}> = [
  { name: "hero_title", label: "Main heading", section: "Hero" },
  { name: "hero_emphasis", label: "Highlighted heading", section: "Hero" },
  { name: "hero_description", label: "Introduction", section: "Hero", multiline: true },
  { name: "hero_primary_label", label: "Primary button label", section: "Hero" },
  { name: "hero_primary_href", label: "Primary button link", section: "Hero" },
  { name: "hero_secondary_label", label: "Secondary button label", section: "Hero" },
  { name: "hero_secondary_href", label: "Secondary button link", section: "Hero" },
  { name: "hero_image_url", label: "Hero image URL (optional)", section: "Hero", url: true },
  { name: "hero_image_alt", label: "Hero image description", section: "Hero" },
  { name: "projects_heading", label: "Heading", section: "Featured projects" },
  { name: "projects_link_label", label: "Link label", section: "Featured projects" },
  { name: "projects_link_href", label: "Link destination", section: "Featured projects" },
  { name: "activity_heading", label: "Heading", section: "GitHub activity" },
  { name: "activity_description", label: "Description", section: "GitHub activity", multiline: true },
  { name: "activity_link_label", label: "Link label", section: "GitHub activity" },
  { name: "activity_link_href", label: "Link destination", section: "GitHub activity" },
  { name: "events_heading", label: "Heading", section: "Upcoming events" },
  { name: "events_link_label", label: "Link label", section: "Upcoming events" },
  { name: "events_link_href", label: "Link destination", section: "Upcoming events" },
  { name: "announcements_heading", label: "Heading", section: "Announcements" },
  { name: "announcements_description", label: "Description", section: "Announcements", multiline: true },
  { name: "pathways_heading", label: "Heading", section: "Pathways" },
  { name: "pathways_description", label: "Description", section: "Pathways", multiline: true },
  { name: "about_heading", label: "Heading", section: "About the club" },
  { name: "about_description", label: "Description", section: "About the club", multiline: true },
  { name: "team_heading", label: "Heading", section: "Core team" },
  { name: "team_description", label: "Description", section: "Core team", multiline: true },
  { name: "leaderboard_heading", label: "Heading", section: "Leaderboard" },
  { name: "leaderboard_description", label: "Description", section: "Leaderboard", multiline: true },
  { name: "sponsors_heading", label: "Heading", section: "Sponsors" },
  { name: "sponsors_description", label: "Description", section: "Sponsors", multiline: true },
  { name: "achievements_heading", label: "Heading", section: "Achievements" },
  { name: "achievements_description", label: "Description", section: "Achievements", multiline: true },
  { name: "community_heading", label: "Heading", section: "Community" },
  { name: "community_description", label: "Description", section: "Community", multiline: true },
  { name: "cta_heading", label: "Heading", section: "Call to action" },
  { name: "cta_description", label: "Description", section: "Call to action", multiline: true },
  { name: "cta_primary_label", label: "Primary button label", section: "Call to action" },
  { name: "cta_primary_href", label: "Primary button link", section: "Call to action" },
  { name: "cta_secondary_label", label: "Secondary button label", section: "Call to action" },
  { name: "cta_secondary_href", label: "Secondary button link", section: "Call to action" },
];

const sectionLabels = {
  featured_projects: "Featured projects",
  github_activity: "GitHub activity",
  upcoming_events: "Upcoming events",
  announcements: "Announcements",
  pathways: "Pathways",
  about: "About the club",
  team: "Core team",
  leaderboard: "Leaderboard",
  sponsors: "Sponsors",
  achievements: "Achievements",
  community: "Community",
  cta: "Call to action",
} as const;

const fieldClassName = "mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm";

export type HomepageEditorEventOption = {
  id: string;
  title: string;
  slug: string;
  startsAt: string;
};

export function HomepageEditor({
  content,
  availableEvents = [],
  previewHref = null,
  canManageEvents = false,
  canManageProjects = false,
}: {
  content: HomepageContent;
  availableEvents?: HomepageEditorEventOption[];
  previewHref?: string | null;
  canManageEvents?: boolean;
  canManageProjects?: boolean;
}) {
  const [state, formAction, pending] = useActionState(saveHomepageContentAction, initialState);
  const [selectedFeaturedEventIds, setSelectedFeaturedEventIds] = useState<string[]>(() =>
    (content.featured_event_ids ?? []).slice(0, 6),
  );
  const featuredEventIdSet = new Set(
    selectedFeaturedEventIds.map((id) => id.toLowerCase()),
  );
  const eventById = new Map(
    availableEvents.map((event) => [event.id.toLowerCase(), event]),
  );

  function toggleFeaturedEvent(eventId: string) {
    const normalized = eventId.toLowerCase();
    setSelectedFeaturedEventIds((prev) => {
      const existingIndex = prev.findIndex((id) => id.toLowerCase() === normalized);
      if (existingIndex >= 0) {
        return prev.filter((_, idx) => idx !== existingIndex);
      }
      if (prev.length >= 6) {
        return prev;
      }
      return [...prev, eventId];
    });
  }

  function moveFeaturedEvent(index: number, direction: -1 | 1) {
    setSelectedFeaturedEventIds((prev) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      if (!moved) return prev;
      next.splice(targetIndex, 0, moved);
      return next;
    });
  }

  return (
    <form action={formAction} className="mt-8 space-y-8">
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">Section visibility and order</h2>
            <p className="mt-2 text-sm text-[var(--muted)]">Disabled sections are hidden from visitors. Set a unique position from 1 to {homepageSectionKeys.length}.</p>
          </div>
          {previewHref ? (
            <Link
              className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[#56d364] hover:border-[#56d364]/60"
              href={previewHref}
            >
              Preview loaded revision
            </Link>
          ) : null}
        </div>
        <div className="mt-5 grid gap-3 md:grid-cols-2">
          {[...content.sections].sort((a, b) => a.order - b.order).map((section) => (
            <div className="flex items-center gap-4 rounded-lg border border-[var(--border)] p-3" key={section.key}>
              <label className="flex min-w-0 flex-1 items-center gap-3 text-sm font-medium">
                <input
                  className="size-4 accent-[#56d364]"
                  defaultChecked={section.enabled}
                  name={`section.${section.key}.enabled`}
                  type="checkbox"
                />
                <span>{sectionLabels[section.key]}</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
                Order
                <input
                  aria-label={`${sectionLabels[section.key]} order`}
                  className="w-16 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-sm text-[var(--foreground)]"
                  defaultValue={section.order}
                  max={homepageSectionKeys.length}
                  min={1}
                  name={`section.${section.key}.order`}
                  required
                  type="number"
                />
              </label>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">Featured upcoming events</h2>
            <p className="mt-2 text-sm text-[var(--muted)]">
              Select up to 6 published upcoming events to highlight first in the homepage Upcoming Events section.
              {canManageProjects && <> Projects can be featured from{" "}
                <Link className="font-medium text-[#56d364] hover:underline" href="/admin/projects">Project administration</Link>.
              </>}
            </p>
          </div>
          {canManageEvents && <Link
            className="text-xs font-semibold text-[#56d364] hover:underline"
            href="/admin/events"
          >
            Manage events
          </Link>}
        </div>
        {selectedFeaturedEventIds.map((id) => (
          <input key={`featured-hidden-${id}`} name="featured_event_ids" type="hidden" value={id} />
        ))}
        {selectedFeaturedEventIds.length > 0 ? (
          <div className="mt-4 rounded-lg border border-[var(--border)] bg-[var(--background)] p-3.5">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">
              Featured priority order ({selectedFeaturedEventIds.length}/6)
            </p>
            <ol className="mt-2.5 space-y-2">
              {selectedFeaturedEventIds.map((id, index) => {
                const matched = eventById.get(id.toLowerCase());
                return (
                  <li
                    className="flex items-center justify-between gap-3 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
                    key={`selected-featured-${id}`}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      <span className="mr-2 font-mono text-xs text-[#56d364]">#{index + 1}</span>
                      <span className="font-medium text-[var(--foreground)]">
                        {matched ? matched.title : `Saved event (${id.slice(0, 8)}…)`}
                      </span>
                      {!matched ? (
                        <span className="ml-2 font-mono text-[11px] text-[var(--muted)]">
                          (not currently upcoming)
                        </span>
                      ) : null}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <button
                        aria-label={`Move ${matched ? matched.title : id} up`}
                        className="rounded border border-[var(--border)] px-2 py-0.5 text-xs hover:border-[#56d364]/60 disabled:opacity-40"
                        disabled={index === 0}
                        onClick={() => moveFeaturedEvent(index, -1)}
                        type="button"
                      >
                        Up
                      </button>
                      <button
                        aria-label={`Move ${matched ? matched.title : id} down`}
                        className="rounded border border-[var(--border)] px-2 py-0.5 text-xs hover:border-[#56d364]/60 disabled:opacity-40"
                        disabled={index === selectedFeaturedEventIds.length - 1}
                        onClick={() => moveFeaturedEvent(index, 1)}
                        type="button"
                      >
                        Down
                      </button>
                      <button
                        aria-label={`Remove ${matched ? matched.title : id} from featured events`}
                        className="rounded border border-[var(--border)] px-2 py-0.5 text-xs text-red-400 hover:border-red-400/60"
                        onClick={() => toggleFeaturedEvent(id)}
                        type="button"
                      >
                        Remove
                      </button>
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        ) : null}
        {availableEvents.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-[var(--border)] px-4 py-5 text-sm text-[var(--muted)]">
            No published upcoming events are available to feature yet. Once an event is published, you can pin it here.
          </p>
        ) : (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {availableEvents.map((event) => {
              const isSelected = featuredEventIdSet.has(event.id.toLowerCase());
              const isMaxReached = !isSelected && selectedFeaturedEventIds.length >= 6;
              return (
                <label
                  className="flex items-start gap-3 rounded-lg border border-[var(--border)] p-3 text-sm"
                  key={event.id}
                >
                  <input
                    checked={isSelected}
                    className="mt-0.5 size-4 accent-[#56d364]"
                    disabled={isMaxReached}
                    onChange={() => toggleFeaturedEvent(event.id)}
                    type="checkbox"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-[var(--foreground)]">
                      {event.title}
                    </span>
                    <span className="mt-0.5 block font-mono text-xs text-[var(--muted)]">
                      {formatEventDate(event.startsAt)} · /events/{event.slug}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </section>

      {Array.from(new Set(contentFields.map(({ section }) => section))).map((section) => (
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6" key={section}>
          <h2 className="text-xl font-semibold">{section}</h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {contentFields.filter((field) => field.section === section).map((field) => (
              <label className="block text-sm font-medium" key={field.name}>
                {field.label}
                {field.multiline ? (
                  <textarea
                    className={fieldClassName}
                    defaultValue={content[field.name] ?? ""}
                    maxLength={field.name === "hero_description" ? 500 : 300}
                    name={field.name}
                    required
                    rows={3}
                  />
                ) : (
                  <input
                    className={fieldClassName}
                    defaultValue={content[field.name] ?? ""}
                    maxLength={field.name.includes("label") ? 50 : field.name.includes("alt") ? 120 : 2048}
                    name={field.name}
                    placeholder={field.name.endsWith("_href") ? "/path or https://example.com" : undefined}
                    required={field.name !== "hero_image_url" && field.name !== "hero_image_alt"}
                    type={field.url ? "url" : "text"}
                  />
                )}
              </label>
            ))}
          </div>
        </section>
      ))}

      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Save and publish</h2>
        <label className="mt-4 block max-w-sm text-sm font-medium">
          Schedule time (IST)
          <input className={fieldClassName} name="scheduled_at" type="datetime-local" />
        </label>
        <p className="mt-2 text-xs text-[var(--muted)]">Scheduling publishes this version at the selected future time. Scheduled times must be within one year.</p>
        {state.error ? <p aria-live="polite" className="mt-4 text-sm text-red-400">{state.error}</p> : null}
        <div className="mt-5 flex flex-wrap gap-3">
          <button className="rounded-md border border-[var(--border)] px-4 py-2 text-sm font-semibold hover:border-[#56d364]/60 disabled:opacity-50" disabled={pending} name="mode" type="submit" value="draft">
            Save draft
          </button>
          <button className="rounded-md bg-[#1f6f3a] px-4 py-2 text-sm font-semibold text-white hover:bg-[#238636] disabled:opacity-50" disabled={pending} name="mode" type="submit" value="publish">
            Publish now
          </button>
          <button className="rounded-md border border-[#56d364]/50 px-4 py-2 text-sm font-semibold hover:bg-[#56d364]/10 disabled:opacity-50" disabled={pending} name="mode" type="submit" value="schedule">
            Schedule publish
          </button>
        </div>
      </section>
    </form>
  );
}
