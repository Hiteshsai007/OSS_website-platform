"use client";

import { useState, useActionState } from "react";
import {
  deleteFaqAction,
  deleteSocialLinkAction,
  saveFaqAction,
  saveSocialLinkAction,
  type ContentActionState,
} from "@/app/admin/content/actions";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Input, Textarea } from "@/components/ui/form-controls";
import type { AdminFaq } from "@/lib/faq-schema";
import {
  socialLinkPlatformLabels,
  socialLinkPlatforms,
  type AdminSocialLink,
} from "@/lib/social-link-schema";

const initialContentState: ContentActionState = {};

export function ContentManager({
  faqs,
  socialLinks,
}: {
  faqs: AdminFaq[];
  socialLinks: AdminSocialLink[];
}) {
  return (
    <div className="space-y-12">
      <section aria-labelledby="faq-manager-heading">
        <h2 className="text-xl font-semibold tracking-tight" id="faq-manager-heading">
          FAQs
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          Published questions and answers appear on the public FAQ page. Keep answers factual —
          avoid promising dates, venues, or benefits that are not confirmed.
        </p>

        <Card className="mt-5">
          <h3 className="text-sm font-semibold">Add a FAQ</h3>
          <div className="mt-3">
            <FaqEntryForm faq={null} />
          </div>
        </Card>

        {faqs.length === 0 ? (
          <p className="mt-5 text-sm text-muted">No FAQs yet. Add the first one above.</p>
        ) : (
          <ul className="mt-5 space-y-3">
            {faqs.map((faq) => (
              <FaqRow faq={faq} key={faq.id} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="social-links-manager-heading">
        <h2 className="text-xl font-semibold tracking-tight" id="social-links-manager-heading">
          Approved social links
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          Active links appear in the site footer. Only save genuine active club accounts —
          one link per platform. Inactive links are kept out of public pages.
        </p>

        <div className="mt-5 space-y-3">
          {socialLinkPlatforms.map((platform) => {
            const link = socialLinks.find((candidate) => candidate.platform === platform) ?? null;
            return (
              <SocialLinkRow
                key={`${platform}:${link?.id ?? "new"}`}
                link={link}
                platform={platform}
              />
            );
          })}
        </div>
      </section>
    </div>
  );
}

function FaqEntryForm({ faq }: { faq: AdminFaq | null }) {
  const [state, formAction, pending] = useActionState(
    saveFaqAction.bind(null, faq?.id ?? null),
    initialContentState,
  );
  // Controlled fields survive an errored server action — React resets
  // uncontrolled form inputs after every action (CodeRabbit PR #131 review).
  const [question, setQuestion] = useState(faq?.question ?? "");
  const [answer, setAnswer] = useState(faq?.answer ?? "");
  const [position, setPosition] = useState(String(faq?.position ?? 0));
  const [published, setPublished] = useState(faq?.published ?? false);

  return (
    <form action={formAction} className="space-y-4">
      <label className="block space-y-1.5">
        <span className="block text-sm font-medium">Question</span>
        <Textarea
          maxLength={300}
          name="question"
          onChange={(event) => setQuestion(event.target.value)}
          required
          rows={2}
          value={question}
        />
      </label>
      <label className="block space-y-1.5">
        <span className="block text-sm font-medium">Answer</span>
        <Textarea
          maxLength={4000}
          name="answer"
          onChange={(event) => setAnswer(event.target.value)}
          required
          rows={5}
          value={answer}
        />
      </label>
      <div className="flex flex-wrap items-end gap-5">
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">Display position</span>
          <Input
            className="w-28"
            max={999}
            min={0}
            name="position"
            onChange={(event) => setPosition(event.target.value)}
            type="number"
            value={position}
          />
        </label>
        <Checkbox
          checked={published}
          hint="Published FAQs are visible on the public FAQ page."
          label="Published"
          name="published"
          onChange={(event) => setPublished(event.target.checked)}
        />
      </div>
      {state.error ? <Alert variant="error">{state.error}</Alert> : null}
      {state.success ? <Alert variant="success">{state.success}</Alert> : null}
      <div className="flex flex-wrap gap-3">
        <Button loading={pending} type="submit" variant="primary">
          {faq ? "Save changes" : "Add FAQ"}
        </Button>
        {!faq && state.success ? (
          <Button
            onClick={() => {
              setQuestion("");
              setAnswer("");
              setPosition("0");
              setPublished(false);
            }}
            type="button"
            variant="secondary"
          >
            Clear form
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function FaqRow({ faq }: { faq: AdminFaq }) {
  const [editing, setEditing] = useState(false);

  return (
    <li>
      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">{faq.question}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
              <Badge tone={faq.published ? "success" : "muted"}>
                {faq.published ? "Published" : "Draft"}
              </Badge>
              <span>Position {faq.position}</span>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button
              onClick={() => setEditing((value) => !value)}
              size="sm"
              type="button"
              variant="secondary"
            >
              {editing ? "Close editor" : "Edit"}
            </Button>
            <DeleteFaqButton faqId={faq.id} />
          </div>
        </div>
        {editing ? (
          <div className="mt-4 border-t border-border pt-4">
            <FaqEntryForm faq={faq} />
          </div>
        ) : null}
      </Card>
    </li>
  );
}

function DeleteFaqButton({ faqId }: { faqId: string }) {
  const [state, formAction, pending] = useActionState(
    deleteFaqAction.bind(null, faqId),
    initialContentState,
  );

  return (
    <form action={formAction}>
      <Button loading={pending} size="sm" type="submit" variant="destructive">
        Delete
      </Button>
      {state.error ? <Alert variant="error">{state.error}</Alert> : null}
    </form>
  );
}

function SocialLinkRow({
  platform,
  link,
}: {
  platform: (typeof socialLinkPlatforms)[number];
  link: AdminSocialLink | null;
}) {
  const [state, formAction, pending] = useActionState(
    saveSocialLinkAction,
    initialContentState,
  );
  // Controlled fields survive an errored server action; the row's key in
  // ContentManager remounts it when the record is removed, clearing stale input.
  const [url, setUrl] = useState(link?.url ?? "");
  const [position, setPosition] = useState(String(link?.position ?? 0));
  const [active, setActive] = useState(link?.active ?? false);

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-end gap-4">
        <form action={formAction} className="flex flex-1 flex-wrap items-end gap-4">
          <input name="platform" type="hidden" value={platform} />
          <p className="w-24 shrink-0 pb-3 text-sm font-medium text-foreground">
            {socialLinkPlatformLabels[platform]}
          </p>
          <label className="block min-w-56 flex-1 space-y-1.5">
            <span className="block text-sm font-medium">URL</span>
            <Input
              maxLength={500}
              name="url"
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://"
              type="url"
              value={url}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">Position</span>
            <Input
              className="w-24"
              max={999}
              min={0}
              name="position"
              onChange={(event) => setPosition(event.target.value)}
              type="number"
              value={position}
            />
          </label>
          <Checkbox
            checked={active}
            hint="Visible in the footer."
            label="Active"
            name="active"
            onChange={(event) => setActive(event.target.checked)}
          />
          <Button loading={pending} type="submit" variant="primary">
            Save
          </Button>
        </form>
        {link ? <DeleteSocialLinkButton linkId={link.id} /> : null}
      </div>
      {state.error ? <Alert variant="error">{state.error}</Alert> : null}
      {state.success ? <Alert variant="success">{state.success}</Alert> : null}
    </Card>
  );
}

function DeleteSocialLinkButton({ linkId }: { linkId: string }) {
  const [state, formAction, pending] = useActionState(
    deleteSocialLinkAction.bind(null, linkId),
    initialContentState,
  );

  return (
    <form action={formAction}>
      <Button loading={pending} type="submit" variant="destructive">
        Remove
      </Button>
      {state.error ? <Alert variant="error">{state.error}</Alert> : null}
    </form>
  );
}
