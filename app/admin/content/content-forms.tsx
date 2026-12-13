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
          {socialLinkPlatforms.map((platform) => (
            <SocialLinkRow
              key={platform}
              link={socialLinks.find((link) => link.platform === platform) ?? null}
              platform={platform}
            />
          ))}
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

  return (
    <form action={formAction} className="space-y-4">
      <label className="block space-y-1.5">
        <span className="block text-sm font-medium">Question</span>
        <Textarea defaultValue={faq?.question} maxLength={300} name="question" required rows={2} />
      </label>
      <label className="block space-y-1.5">
        <span className="block text-sm font-medium">Answer</span>
        <Textarea defaultValue={faq?.answer} maxLength={4000} name="answer" required rows={5} />
      </label>
      <div className="flex flex-wrap items-end gap-5">
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">Display position</span>
          <Input
            className="w-28"
            defaultValue={faq?.position ?? 0}
            max={999}
            min={0}
            name="position"
            type="number"
          />
        </label>
        <Checkbox
          defaultChecked={faq?.published ?? false}
          hint="Published FAQs are visible on the public FAQ page."
          label="Published"
          name="published"
        />
      </div>
      {state.error ? <Alert variant="error">{state.error}</Alert> : null}
      {state.success ? <Alert variant="success">{state.success}</Alert> : null}
      <Button loading={pending} type="submit" variant="primary">
        {faq ? "Save changes" : "Add FAQ"}
      </Button>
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
              defaultValue={link?.url}
              maxLength={500}
              name="url"
              placeholder="https://"
              type="url"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">Position</span>
            <Input
              className="w-24"
              defaultValue={link?.position ?? 0}
              max={999}
              min={0}
              name="position"
              type="number"
            />
          </label>
          <Checkbox
            defaultChecked={link?.active ?? false}
            hint="Visible in the footer."
            label="Active"
            name="active"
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
