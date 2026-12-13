"use client";

import { useState, useActionState } from "react";
import { submitContactInquiryAction, type ContactInquiryActionState } from "@/app/contact/actions";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form-controls";

const initialState: ContactInquiryActionState = {};

export function ContactInquiryForm() {
  const [state, formAction, pending] = useActionState(submitContactInquiryAction, initialState);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  // Each submission consumes the Turnstile token server-side. The action has
  // already captured the token from the form data at dispatch time, so issue a
  // fresh challenge immediately for the next attempt (mirrors auth-form.tsx).
  const handleFormAction = (formData: FormData) => {
    formAction(formData);
    setTurnstileToken(null);
    setTurnstileResetKey((key) => key + 1);
  };

  return (
    <form action={handleFormAction} className="mt-6 space-y-4">
      <Field htmlFor="contact-name" label="Name" required>
        <Input autoComplete="name" id="contact-name" maxLength={100} name="name" required />
      </Field>

      <Field htmlFor="contact-email" label="Email" required>
        <Input autoComplete="email" id="contact-email" maxLength={320} name="email" required type="email" />
      </Field>

      <Field htmlFor="contact-subject" label="Subject" required>
        <Input id="contact-subject" maxLength={150} minLength={3} name="subject" required />
      </Field>

      <Field htmlFor="contact-message" label="Message" required>
        <Textarea className="min-h-36" id="contact-message" maxLength={5000} minLength={10} name="message" required />
      </Field>

      <div aria-hidden="true" className="absolute left-[-10000px] top-auto size-px overflow-hidden">
        <label htmlFor="contact-website">Leave this field empty</label>
        <input autoComplete="off" id="contact-website" name="website" tabIndex={-1} />
      </div>

      <TurnstileWidget onToken={setTurnstileToken} resetKey={turnstileResetKey} />
      <input name="turnstile_token" type="hidden" value={turnstileToken ?? ""} />

      {state.error ? <Alert variant="error">{state.error}</Alert> : null}
      {state.success ? <Alert variant="success">{state.success}</Alert> : null}

      <Button loading={pending} type="submit" variant="primary">
        {pending ? "Sending..." : "Send inquiry"}
      </Button>
      <p className="text-xs leading-5 text-muted">
        We use your details only to respond to this inquiry. Please do not include passwords or sensitive personal information.
      </p>
    </form>
  );
}
