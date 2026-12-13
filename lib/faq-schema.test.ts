import { describe, expect, it } from "vitest";
import { adminFaqSchema, faqFormSchema, publicFaqSchema } from "./faq-schema";

describe("faqFormSchema", () => {
  it("accepts a valid FAQ entry", () => {
    const parsed = faqFormSchema.safeParse({
      question: "How do I join?",
      answer: "Sign up and come to a meeting.",
      position: 3,
      published: true,
    });
    expect(parsed.success).toBe(true);
  });

  it("trims fields and coerces numeric form values", () => {
    const parsed = faqFormSchema.parse({
      question: "  How do I join?  ",
      answer: "  Sign up.  ",
      position: "2",
      published: false,
    });
    expect(parsed.question).toBe("How do I join?");
    expect(parsed.position).toBe(2);
  });

  it("rejects empty questions and out-of-range positions", () => {
    expect(
      faqFormSchema.safeParse({ question: "x", answer: "Fine.", position: 1, published: false })
        .success,
    ).toBe(false);
    expect(
      faqFormSchema.safeParse({
        question: "Fine question?",
        answer: "Fine answer.",
        position: 1000,
        published: false,
      }).success,
    ).toBe(false);
  });
});

describe("public and admin FAQ schemas", () => {
  it("parses public rows", () => {
    expect(
      publicFaqSchema.parse({ question: "Q?", answer: "A." }),
    ).toEqual({ question: "Q?", answer: "A." });
  });

  it("parses admin rows with identity and flags", () => {
    const row = adminFaqSchema.parse({
      id: "f1000000-0000-4000-8000-000000000001",
      question: "Q?",
      answer: "A.",
      position: 1,
      published: false,
      created_at: "2026-12-13T00:00:00Z",
      updated_at: "2026-12-13T00:00:00Z",
    });
    expect(row.published).toBe(false);
    expect(() =>
      adminFaqSchema.parse({ question: "Q?", answer: "A." }),
    ).toThrow();
  });
});
