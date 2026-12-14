"use client";

import { useState, useActionState } from "react";
import { submitContactInquiryAction, type ContactInquiryActionState } from "@/app/contact/actions";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form-controls";

const initialState: ContactInquiryActionState = {};

const emptyFields = {
  name: "",
  email: "",
  subject: "",
  message: "",
};

export function ContactInquiryForm() {
  const [state, formAction, pending] = useActionState(submitContactInquiryAction, initialState);
  const [fields, setFields] = useState(emptyFields);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  // Controlled fields survive an errored server action — React resets
  // uncontrolled form inputs after every action, which used to wipe the whole
  // message whenever CAPTCHA verification failed (CodeRabbit PR #130 review).
  const setField = (key: keyof typeof emptyFields) => (value: string) => {
    setFields((previous) => ({ ...previous, [key]: value }));
  };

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
      <Field
        error={state.fieldErrors?.name?.[0]}
        htmlFor="contact-name"
        label="Name"
        required
      >
        <Input
          autoComplete="name"
          id="contact-name"
          maxLength={100}
          name="name"
          onChange={(event) => setField("name")(event.target.value)}
          required
          value={fields.name}
        />
      </Field>

      <Field
        error={state.fieldErrors?.email?.[0]}
        htmlFor="contact-email"
        label="Email"
        required
      >
        <Input
          autoComplete="email"
          id="contact-email"
          maxLength={320}
          name="email"
          onChange={(event) => setField("email")(event.target.value)}
          required
          type="email"
          value={fields.email}
        />
      </Field>

      <Field
        error={state.fieldErrors?.subject?.[0]}
        htmlFor="contact-subject"
        label="Subject"
        required
      >
        <Input
          id="contact-subject"
          maxLength={150}
          minLength={3}
          name="subject"
          onChange={(event) => setField("subject")(event.target.value)}
          required
          value={fields.subject}
        />
      </Field>

      <Field
        error={state.fieldErrors?.message?.[0]}
        htmlFor="contact-message"
        label="Message"
        required
      >
        <Textarea
          className="min-h-36"
          id="contact-message"
          maxLength={5000}
          minLength={10}
          name="message"
          onChange={(event) => setField("message")(event.target.value)}
          required
          value={fields.message}
        />
      </Field>

      <div aria-hidden="true" className="absolute left-[-10000px] top-auto size-px overflow-hidden">
        <label htmlFor="contact-website">Leave this field empty</label>
        <input autoComplete="off" id="contact-website" name="website" tabIndex={-1} />
      </div>

      <TurnstileWidget onToken={setTurnstileToken} resetKey={turnstileResetKey} />
      <input name="turnstile_token" type="hidden" value={turnstileToken ?? ""} />

      {state.error ? <Alert variant="error">{state.error}</Alert> : null}
      {state.success ? <Alert variant="success">{state.success}</Alert> : null}

      <div className="flex flex-wrap gap-3">
        <Button loading={pending} type="submit" variant="primary">
          {pending ? "Sending..." : "Send inquiry"}
        </Button>
        {state.success ? (
          <Button onClick={() => setFields(emptyFields)} type="button" variant="secondary">
            Clear form
          </Button>
        ) : null}
      </div>
      <p className="text-xs leading-5 text-muted">
        We use your details only to respond to this inquiry. Please do not include passwords or sensitive personal information.
      </p>
    </form>
  );
}
