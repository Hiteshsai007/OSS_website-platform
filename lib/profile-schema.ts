import { z } from "zod";

export const profileVisibilityOptions = ["public", "members", "private"] as const;

const optionalHttpsUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => value === "" || z.string().url().safeParse(value).success, "Enter a valid URL.")
  .refine((value) => value === "" || value.startsWith("https://"), "Use an https:// URL.")
  .transform((value) => value || null);

export const profileEditorSchema = z.object({
  display_name: z.string().trim().min(1, "Enter your name.").max(100, "Name must be 100 characters or fewer."),
  bio: z.string().trim().max(1500, "Bio must be 1,500 characters or fewer."),
  linkedin_url: optionalHttpsUrl,
  portfolio_url: optionalHttpsUrl,
  profile_visibility: z.enum(profileVisibilityOptions),
  leaderboard_visible: z.boolean(),
  skills: z.array(z.string().trim().min(1).max(50, "Each skill must be 50 characters or fewer."))
    .max(30, "Add no more than 30 skills.")
    .transform((skills) => {
      const uniqueSkills = new Map<string, string>();
      for (const skill of skills) {
        const key = skill.toLowerCase();
        if (!uniqueSkills.has(key)) {
          uniqueSkills.set(key, skill);
        }
      }
      return [...uniqueSkills.values()];
    }),
});

export const profileRowSchema = z.object({
  display_name: z.string().nullable(),
  bio: z.string().nullable(),
  linkedin_url: z.string().nullable(),
  portfolio_url: z.string().nullable(),
  profile_visibility: z.enum(profileVisibilityOptions),
  leaderboard_visible: z.boolean(),
  skills: z.array(z.string()),
});

export type Profile = z.infer<typeof profileRowSchema>;
