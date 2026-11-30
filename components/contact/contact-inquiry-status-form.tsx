"use client";

import { useActionState } from "react";
import {
  updateContactInquiryStatusAction,
  type ContactManagementActionState,
} from "@/app/admin/contact/actions";

const initialState: ContactManagementActionState = {};

export function ContactInquiryStatusForm({
  inquiryId,
  status,
}: {
  inquiryId: string;
  status: "open" | "closed";
}) {
  const nextStatus = status === "open" ? "closed" : "open";
  const action = updateContactInquiryStatusAction.bind(null, inquiryId, nextStatus);
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <div className="mt-4">
      <form action={formAction}>
        <button className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:border-[#56d364]/50 disabled:opacity-60" disabled={pending} type="submit">
          {pending ? "Saving..." : status === "open" ? "Mark closed" : "Reopen"}
        </button>
      </form>
      {state.error && <p className="mt-2 text-sm text-red-400" role="alert">{state.error}</p>}
      {state.success && <p className="mt-2 text-sm text-[#56d364]" role="status">{state.success}</p>}
    </div>
  );
}
