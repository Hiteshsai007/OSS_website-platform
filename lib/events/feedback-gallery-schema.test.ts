import { describe, expect, it } from "vitest";
import {
  detectGalleryImageMimeType,
  mimeTypeToExtension,
  submitFeedbackSchema,
  submitPhotoRemovalRequestSchema,
  upsertFeedbackFormSchema,
} from "./feedback-gallery-schema";

describe("feedback and gallery schemas", () => {
  it("validates feedback form configuration with unique question slugs and multiple choice options", () => {
    const valid = upsertFeedbackFormSchema.safeParse({
      eventId: "22000000-0000-4000-8000-000000000001",
      isOpen: true,
      allowAnonymous: true,
      audience: "attendees_only",
      promptIntro: "Tell us how the workshop went!",
      questions: [
        { id: "pace", label: "How was the session pace?", type: "rating", required: true },
        {
          id: "topic",
          label: "Preferred next topic",
          type: "multiple_choice",
          required: true,
          options: ["Rust", "PostgreSQL", "Linux"],
        },
        { id: "notes", label: "Suggestions", type: "text", required: false },
      ],
    });
    expect(valid.success).toBe(true);

    const duplicateIds = upsertFeedbackFormSchema.safeParse({
      eventId: "22000000-0000-4000-8000-000000000001",
      isOpen: true,
      allowAnonymous: true,
      audience: "authenticated",
      promptIntro: "",
      questions: [
        { id: "q1", label: "First", type: "rating", required: false },
        { id: "q1", label: "Second", type: "text", required: false },
      ],
    });
    expect(duplicateIds.success).toBe(false);

    const insufficientOptions = upsertFeedbackFormSchema.safeParse({
      eventId: "22000000-0000-4000-8000-000000000001",
      isOpen: true,
      allowAnonymous: true,
      audience: "authenticated",
      promptIntro: "",
      questions: [
        {
          id: "choice",
          label: "Pick one",
          type: "multiple_choice",
          required: true,
          options: ["Only one"],
        },
      ],
    });
    expect(insufficientOptions.success).toBe(false);
  });

  it("validates anonymous feedback submission ratings and removal requests", () => {
    expect(
      submitFeedbackSchema.safeParse({
        eventId: "22000000-0000-4000-8000-000000000001",
        isAnonymous: true,
        overallRating: 5,
        answers: { pace: 4, topic: "Rust" },
        writtenFeedback: "Great live demos!",
      }).success,
    ).toBe(true);

    expect(
      submitFeedbackSchema.safeParse({
        eventId: "22000000-0000-4000-8000-000000000001",
        isAnonymous: true,
        overallRating: 6,
      }).success,
    ).toBe(false);

    expect(
      submitPhotoRemovalRequestSchema.safeParse({
        photoId: "33000000-0000-4000-8000-000000000001",
        requestType: "consent_withdrawn",
        reason: "I am in the foreground and prefer not to appear in event photos.",
      }).success,
    ).toBe(true);
  });

  it("detects real image formats from magic bytes and rejects non-image payloads", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    const avif = new Uint8Array([
      0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66,
    ]);
    const svg = new TextEncoder().encode("<svg onload=alert(1)></svg>");

    expect(detectGalleryImageMimeType(jpeg)).toBe("image/jpeg");
    expect(detectGalleryImageMimeType(png)).toBe("image/png");
    expect(detectGalleryImageMimeType(webp)).toBe("image/webp");
    expect(detectGalleryImageMimeType(avif)).toBe("image/avif");
    expect(detectGalleryImageMimeType(svg)).toBeNull();
    expect(mimeTypeToExtension("image/jpeg")).toBe("jpg");
    expect(mimeTypeToExtension("image/webp")).toBe("webp");
  });
});
