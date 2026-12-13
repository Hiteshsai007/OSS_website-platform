"use client";

import { useState, useTransition } from "react";
import type { EventFeedbackFormRecord } from "@/lib/events/feedback-gallery";
import { submitEventFeedbackAction } from "./engagement-actions";

interface EventFeedbackFormProps {
  slug: string;
  form: EventFeedbackFormRecord;
  isClosed: boolean;
  isAuthenticated: boolean;
  hasSubmitted: boolean;
}

export function EventFeedbackForm({
  slug,
  form,
  isClosed,
  isAuthenticated,
  hasSubmitted: initialHasSubmitted,
}: EventFeedbackFormProps) {
  const [overallRating, setOverallRating] = useState<number>(5);
  const [isAnonymous, setIsAnonymous] = useState<boolean>(form.allow_anonymous);
  const [answers, setAnswers] = useState<Record<string, string | number>>({});
  const [writtenFeedback, setWrittenFeedback] = useState("");
  const [hasSubmitted, setHasSubmitted] = useState(initialHasSubmitted);
  const [statusMessage, setStatusMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  if (hasSubmitted) {
    return (
      <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm text-emerald-200">
        <p className="font-medium text-emerald-100">Feedback already submitted</p>
        <p className="mt-1 text-emerald-200/90">
          {statusMessage?.text ??
            "You have already shared feedback for this event. Duplicate submissions are prevented while preserving anonymous response privacy."}
        </p>
      </div>
    );
  }

  if (isClosed) {
    return (
      <p className="text-sm text-zinc-400">
        Feedback for this event is currently closed.
      </p>
    );
  }

  if (!isAuthenticated) {
    return (
      <p className="text-sm text-zinc-300">
        Sign in with a verified account to submit feedback
        {form.allow_anonymous ? " (you can choose to submit anonymously)." : "."}
      </p>
    );
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusMessage(null);

    startTransition(async () => {
      const result = await submitEventFeedbackAction(slug, {
        eventId: form.event_id,
        isAnonymous: form.allow_anonymous ? isAnonymous : false,
        overallRating,
        answers,
        writtenFeedback,
      });

      if (result.ok) {
        setHasSubmitted(true);
        setStatusMessage({ tone: "success", text: result.message });
      } else {
        setStatusMessage({ tone: "error", text: result.message });
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {form.prompt_intro ? (
        <p className="text-sm leading-6 text-zinc-300">{form.prompt_intro}</p>
      ) : null}

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-zinc-100">
          Overall event rating <span className="text-rose-400">*</span>
        </legend>
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setOverallRating(value)}
              aria-pressed={overallRating === value}
              className={`rounded-md border px-3.5 py-2 text-sm font-medium transition ${
                overallRating === value
                  ? "border-sky-400 bg-sky-500/20 text-sky-100"
                  : "border-zinc-700 bg-zinc-900/70 text-zinc-300 hover:border-zinc-500"
              }`}
            >
              {value} / 5
            </button>
          ))}
        </div>
      </fieldset>

      {form.questions.map((question) => (
        <div key={question.id} className="space-y-2">
          <label
            htmlFor={`feedback-q-${question.id}`}
            className="block text-sm font-medium text-zinc-100"
          >
            {question.label}
            {question.required ? <span className="ml-1 text-rose-400">*</span> : null}
          </label>

          {question.type === "rating" ? (
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5].map((value) => {
                const selected = answers[question.id] === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() =>
                      setAnswers((prev) => ({ ...prev, [question.id]: value }))
                    }
                    aria-pressed={selected}
                    className={`rounded-md border px-3 py-1.5 text-sm transition ${
                      selected
                        ? "border-sky-400 bg-sky-500/20 text-sky-100"
                        : "border-zinc-700 bg-zinc-900/70 text-zinc-300 hover:border-zinc-500"
                    }`}
                  >
                    {value}
                  </button>
                );
              })}
            </div>
          ) : null}

          {question.type === "multiple_choice" ? (
            <select
              id={`feedback-q-${question.id}`}
              value={String(answers[question.id] ?? "")}
              required={question.required}
              onChange={(e) =>
                setAnswers((prev) => ({ ...prev, [question.id]: e.target.value }))
              }
              className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
            >
              <option value="">Select an option...</option>
              {(question.options ?? []).map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          ) : null}

          {question.type === "text" ? (
            <textarea
              id={`feedback-q-${question.id}`}
              rows={3}
              maxLength={2000}
              required={question.required}
              value={String(answers[question.id] ?? "")}
              onChange={(e) =>
                setAnswers((prev) => ({ ...prev, [question.id]: e.target.value }))
              }
              className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              placeholder="Write your response..."
            />
          ) : null}
        </div>
      ))}

      <div className="space-y-2">
        <label
          htmlFor="feedback-written"
          className="block text-sm font-medium text-zinc-100"
        >
          Additional written feedback
        </label>
        <textarea
          id="feedback-written"
          rows={4}
          maxLength={4000}
          value={writtenFeedback}
          onChange={(e) => setWrittenFeedback(e.target.value)}
          className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
          placeholder="What went well, and what could be improved next time?"
        />
      </div>

      {form.allow_anonymous ? (
        <label className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-sm text-zinc-200">
          <input
            type="checkbox"
            checked={isAnonymous}
            onChange={(e) => setIsAnonymous(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-zinc-600"
          />
          <span>
            <span className="font-medium text-zinc-100">Submit anonymously</span>
            <span className="mt-0.5 block text-xs text-zinc-400">
              Your account is checked only to prevent duplicate submissions. Your
              identity is never stored with an anonymous feedback response.
              Anonymous responses cannot count toward certificate eligibility when
              identified feedback is required.
            </span>
          </span>
        </label>
      ) : (
        <p className="text-xs text-zinc-400">
          Responses for this event are identified with your club profile.
          Identified responses can count toward certificate eligibility.
        </p>
      )}

      {statusMessage?.tone === "error" ? (
        <p role="alert" className="text-sm text-rose-400">
          {statusMessage.text}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={isPending}
        className="rounded-md bg-sky-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-sky-400 disabled:opacity-60"
      >
        {isPending ? "Submitting..." : "Submit feedback"}
      </button>
    </form>
  );
}
