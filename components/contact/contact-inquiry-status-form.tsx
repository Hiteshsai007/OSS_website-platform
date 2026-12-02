"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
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
        <Button disabled={pending} size="sm" type="submit" variant="outline">
          {pending ? "Saving..." : status === "open" ? "Mark closed" : "Reopen"}
        </Button>
      </form>
      {state.error && <p className="mt-2 text-sm text-[var(--danger-fg)]" role="alert">{state.error}</p>}
      {state.success && <p className="mt-2 text-sm text-[var(--success-fg)]" role="status">{state.success}</p>}
    </div>
  );
}
