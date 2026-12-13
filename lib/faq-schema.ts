import { z } from "zod";

export const faqFormSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, "Enter a question using 2 to 300 characters")
    .max(300, "Enter a question using 2 to 300 characters"),
  answer: z
    .string()
    .trim()
    .min(2, "Enter an answer using 2 to 4000 characters")
    .max(4000, "Enter an answer using 2 to 4000 characters"),
  position: z.coerce
    .number({ message: "Enter a display position between 0 and 999" })
    .int("Enter a display position between 0 and 999")
    .min(0, "Enter a display position between 0 and 999")
    .max(999, "Enter a display position between 0 and 999"),
  published: z.boolean(),
});

export const publicFaqSchema = z.object({
  question: z.string(),
  answer: z.string(),
});

export const adminFaqSchema = publicFaqSchema.extend({
  id: z.string().uuid(),
  position: z.number().int(),
  published: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
});

export type FaqFormInput = z.infer<typeof faqFormSchema>;
export type PublicFaq = z.infer<typeof publicFaqSchema>;
export type AdminFaq = z.infer<typeof adminFaqSchema>;
