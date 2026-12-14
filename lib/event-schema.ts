import { z } from "zod";

export const eventFormats = ["in_person", "online", "hybrid"] as const;
export const eventEligibilities = ["public", "members", "alumni"] as const;
export const eventStatuses = ["draft", "published", "cancelled", "completed"] as const;
export const registrationStatuses = [
  "registered",
  "pending_approval",
  "waitlisted",
  "approved",
  "rejected",
  "cancelled",
  "attended",
  "absent",
] as const;

export const registrationStatusFilterValues = [
  "all",
  ...registrationStatuses,
] as const;

export type RegistrationStatus = (typeof registrationStatuses)[number];
export type RegistrationStatusFilter = (typeof registrationStatusFilterValues)[number];

export const registrationStatusLabels: Record<RegistrationStatus, string> = {
  registered: "Registered",
  pending_approval: "Pending approval",
  waitlisted: "Waitlisted",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
  attended: "Attended",
  absent: "Absent",
};

export const eventRegistrationStatusHistorySchema = z.object({
  id: z.union([z.number().int().positive(), z.string().regex(/^[1-9]\d*$/)]),
  registration_id: z.string().uuid(),
  event_id: z.string().uuid(),
  from_status: z.enum(registrationStatuses).nullable(),
  to_status: z.enum(registrationStatuses),
  actor_id: z.string().uuid().nullable(),
  actor_display_name: z.string().nullable(),
  created_at: z.string().datetime({ offset: true }),
});

export type EventRegistrationStatusHistoryEntry = z.infer<
  typeof eventRegistrationStatusHistorySchema
>;

export type FilterableEventParticipant = {
  id: string;
  displayName: string | null;
  status: RegistrationStatus;
};

export function formatParticipantDisplayName(displayName: string | null): string {
  return displayName?.trim() || "Attendee";
}

export function filterEventParticipants<T extends FilterableEventParticipant>(
  participants: readonly T[],
  {
    query = "",
    status = "all",
  }: {
    query?: string;
    status?: RegistrationStatusFilter;
  },
): T[] {
  const normalizedQuery = query.trim().toLowerCase();
  return participants.filter((participant) => {
    if (status !== "all" && participant.status !== status) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }
    return formatParticipantDisplayName(participant.displayName)
      .toLowerCase()
      .includes(normalizedQuery);
  });
}

function isValidIstDateTime(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }

  const [, yearText, monthText, dayText, hourText, minuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);

  if (year < 1900 || month < 1 || month > 12 || hour > 23 || minute > 59) {
    return false;
  }

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day >= 1 && day <= daysInMonth && Number.isFinite(Date.parse(`${value}:00+05:30`));
}

const istDateTime = z
  .string()
  .refine(
    isValidIstDateTime,
    "Enter a valid date and time.",
  )
  .transform((value) => new Date(`${value}:00+05:30`).toISOString());

const optionalIstDateTime = z.union([
  z.literal("").transform(() => null),
  istDateTime,
]);

export const eventEditorSchema = z.object({
  slug: z.string().trim().min(1).max(100).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens."),
  title: z.string().trim().min(1, "Enter an event title.").max(160),
  summary: z.string().trim().min(1, "Enter a short summary.").max(400),
  description: z.string().trim().max(10000),
  starts_at: istDateTime,
  ends_at: istDateTime,
  location: z.string().trim().max(250),
  format: z.enum(eventFormats),
  eligibility: z.enum(eventEligibilities),
  status: z.enum(eventStatuses),
  capacity: z.union([
    z.literal("").transform(() => null),
    z.coerce.number().int().min(1).max(100000),
  ]),
  waitlist_enabled: z.boolean(),
  approval_required: z.boolean().default(false),
  registration_opens_at: istDateTime,
  registration_closes_at: optionalIstDateTime,
}).superRefine((event, context) => {
  if (Date.parse(event.ends_at) <= Date.parse(event.starts_at)) {
    context.addIssue({
      code: "custom",
      message: "The end time must be after the start time.",
      path: ["ends_at"],
    });
  }
  if (
    event.registration_closes_at
    && Date.parse(event.registration_closes_at) > Date.parse(event.starts_at)
  ) {
    context.addIssue({
      code: "custom",
      message: "Registration must close before the event starts.",
      path: ["registration_closes_at"],
    });
  }
  if (Date.parse(event.registration_opens_at) >= Date.parse(event.starts_at)) {
    context.addIssue({
      code: "custom",
      message: "Registration must open before the event starts.",
      path: ["registration_opens_at"],
    });
  }
  if (
    event.registration_closes_at
    && Date.parse(event.registration_closes_at) <= Date.parse(event.registration_opens_at)
  ) {
    context.addIssue({
      code: "custom",
      message: "Registration must close after it opens.",
      path: ["registration_closes_at"],
    });
  }
});

export const eventRowSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  summary: z.string(),
  description: z.string(),
  starts_at: z.string().datetime({ offset: true }),
  ends_at: z.string().datetime({ offset: true }),
  location: z.string(),
  format: z.enum(eventFormats),
  eligibility: z.enum(eventEligibilities),
  status: z.enum(eventStatuses),
  capacity: z.number().int().positive().nullable(),
  waitlist_enabled: z.boolean(),
  approval_required: z.boolean(),
  registration_opens_at: z.string().datetime({ offset: true }),
  registration_closes_at: z.string().datetime({ offset: true }).nullable(),
  created_at: z.string().datetime({ offset: true }),
  updated_at: z.string().datetime({ offset: true }),
});

export const eventColumns = [
  "id",
  "slug",
  "title",
  "summary",
  "description",
  "starts_at",
  "ends_at",
  "location",
  "format",
  "eligibility",
  "status",
  "capacity",
  "waitlist_enabled",
  "approval_required",
  "registration_opens_at",
  "registration_closes_at",
  "created_at",
  "updated_at",
].join(",");

export type Event = z.infer<typeof eventRowSchema>;
export type EventEditorInput = z.input<typeof eventEditorSchema>;

export function formatEventDate(value: string): string {
  return `${new Intl.DateTimeFormat("en", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value))} IST`;
}

export function toEventDateTimeInput(value: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${fields.year}-${fields.month}-${fields.day}T${fields.hour}:${fields.minute}`;
}
