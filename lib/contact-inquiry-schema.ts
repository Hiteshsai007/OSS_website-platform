import { z } from "zod";

export const contactInquirySchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100, "Name must be 100 characters or fewer."),
  email: z.string().trim().email("Enter a valid email address.").max(320),
  subject: z.string()
    .trim()
    .min(3, "Subject must be at least 3 characters.")
    .max(150)
    .refine((value) => !/[\r\n]/.test(value), "Subject must be a single line."),
  message: z.string().trim().min(10, "Message must be at least 10 characters.").max(5000),
});

export const contactInquiryRowSchema = z.object({
  inquiry_id: z.string().uuid(),
  name: z.string(),
  email: z.string().email(),
  subject: z.string(),
  message: z.string(),
  status: z.enum(["open", "closed"]),
  created_at: z.string().datetime({ offset: true }),
});

export type ContactInquiry = z.infer<typeof contactInquiryRowSchema>;
