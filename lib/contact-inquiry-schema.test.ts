import { describe, expect, it } from "vitest";
import { contactInquirySchema } from "./contact-inquiry-schema";

const validInquiry = {
  name: " Ada Lovelace ",
  email: " ada@example.test ",
  subject: " Website question ",
  message: " I would like to know more about the club. ",
};

describe("contactInquirySchema", () => {
  it("trims inquiry fields before submission", () => {
    expect(contactInquirySchema.parse(validInquiry)).toEqual({
      name: "Ada Lovelace",
      email: "ada@example.test",
      subject: "Website question",
      message: "I would like to know more about the club.",
    });
  });

  it("rejects malformed email and out-of-range message lengths", () => {
    expect(contactInquirySchema.safeParse({ ...validInquiry, email: "not-an-email" }).success).toBe(false);
    expect(contactInquirySchema.safeParse({ ...validInquiry, message: "short" }).success).toBe(false);
    expect(contactInquirySchema.safeParse({ ...validInquiry, subject: "x".repeat(151) }).success).toBe(false);
    expect(contactInquirySchema.safeParse({ ...validInquiry, subject: "question\nsecond line" }).success).toBe(false);
  });
});
