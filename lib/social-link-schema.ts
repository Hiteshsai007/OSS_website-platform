import { z } from "zod";

export const socialLinkPlatforms = [
  "github",
  "linkedin",
  "instagram",
  "x",
  "youtube",
  "discord",
] as const;

export const socialLinkPlatformSchema = z.enum(socialLinkPlatforms);

export const socialLinkPlatformLabels: Record<
  (typeof socialLinkPlatforms)[number],
  string
> = {
  github: "GitHub",
  linkedin: "LinkedIn",
  instagram: "Instagram",
  x: "X",
  youtube: "YouTube",
  discord: "Discord",
};

const httpsUrl = z
  .string()
  .trim()
  .min(1, "Enter a full https:// link without spaces")
  .max(500, "Enter a full https:// link without spaces")
  .regex(
    /^https:\/\/[^/?#\s]+([/?#]\S*)?$/i,
    "Enter a full https:// link without spaces",
  );

export const socialLinkFormSchema = z.object({
  platform: socialLinkPlatformSchema,
  url: httpsUrl,
  position: z.coerce
    .number({ message: "Enter a display position between 0 and 999" })
    .int("Enter a display position between 0 and 999")
    .min(0, "Enter a display position between 0 and 999")
    .max(999, "Enter a display position between 0 and 999"),
  active: z.boolean(),
});

export const publicSocialLinkSchema = z.object({
  platform: socialLinkPlatformSchema,
  url: z.string(),
});

export const adminSocialLinkSchema = publicSocialLinkSchema.extend({
  id: z.string().uuid(),
  position: z.number().int(),
  active: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
});

export type SocialLinkFormInput = z.infer<typeof socialLinkFormSchema>;
export type PublicSocialLink = z.infer<typeof publicSocialLinkSchema>;
export type AdminSocialLink = z.infer<typeof adminSocialLinkSchema>;
