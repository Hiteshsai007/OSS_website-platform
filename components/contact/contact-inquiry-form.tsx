"use client";

import { useActionState } from "react";
import { submitContactInquiryAction, type ContactInquiryActionState } from "@/app/contact/actions";

const initialState: ContactInquiryActionState = {};

export function ContactInquiryForm() {
  const [state, formAction, pending] = useActionState(submitContactInquiryAction, initialState);

  return (
    <form action={formAction} className="mt-6 space-y-4">
      <label className="block">
        <span className="text-sm font-medium">Name</span>
        <input
          autoComplete="name"
          className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
          maxLength={100}
          name="name"
          required
        />
      </label>

      <label className="block">
        <span className="text-sm font-medium">Email</span>
        <input
          autoComplete="email"
          className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
          maxLength={320}
          name="email"
          required
          type="email"
        />
      </label>

      <label className="block">
        <span className="text-sm font-medium">Subject</span>
        <input
          className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
          maxLength={150}
          minLength={3}
          name="subject"
          required
        />
      </label>

      <label className="block">
        <span className="text-sm font-medium">Message</span>
        <textarea
          className="mt-2 min-h-36 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
          maxLength={5000}
          minLength={10}
          name="message"
          required
        />
      </label>

      <div aria-hidden="true" className="absolute left-[-10000px] top-auto size-px overflow-hidden">
        <label htmlFor="contact-website">Leave this field empty</label>
        <input autoComplete="off" id="contact-website" name="website" tabIndex={-1} />
      </div>

      {state.error && <p className="text-sm text-red-400" role="alert">{state.error}</p>}
      {state.success && <p className="text-sm text-[#56d364]" role="status">{state.success}</p>}

      <button
        className="rounded-md bg-[#1f6f3a] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#238636] disabled:cursor-not-allowed disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Sending..." : "Send inquiry"}
      </button>
      <p className="text-xs leading-5 text-[var(--muted)]">
        We use your details only to respond to this inquiry. Please do not include passwords or sensitive personal information.
      </p>
    </form>
  );
}
