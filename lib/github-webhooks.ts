import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const httpsUrlSchema = z.url().refine((value) => new URL(value).protocol === "https:");

export const githubRepositoryWebhookSchema = z.object({
  id: z.number().safe().int().positive(),
  name: z.string().min(1),
  full_name: z.string().min(1),
  html_url: httpsUrlSchema,
  description: z.string().nullable(),
  language: z.string().nullable(),
  stargazers_count: z.number().int().nonnegative(),
  forks_count: z.number().int().nonnegative(),
  open_issues_count: z.number().int().nonnegative(),
  private: z.boolean(),
  archived: z.boolean(),
  pushed_at: z.iso.datetime({ offset: true }).nullable(),
  updated_at: z.iso.datetime({ offset: true }),
  owner: z.object({ login: z.string().min(1) }),
}).passthrough();

export const githubWebhookPayloadSchema = z.object({
  action: z.string().max(100).optional(),
  repository: githubRepositoryWebhookSchema.optional(),
}).passthrough();

export type GitHubRepositoryWebhook = z.infer<typeof githubRepositoryWebhookSchema>;

export function verifyGitHubWebhookSignature(
  rawBody: string | Uint8Array,
  signature: string | null,
  secret: string,
): boolean {
  if (!secret || !signature || !/^sha256=[0-9a-f]{64}$/i.test(signature)) {
    return false;
  }

  const supplied = Buffer.from(signature.slice("sha256=".length), "hex");
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  return timingSafeEqual(expected, supplied);
}
