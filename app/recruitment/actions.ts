"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { recruitmentApplicationSchema, recruitmentCustomAnswersSchema } from "@/lib/recruitment-schema";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { issueFormSubmissionGrant, verifyFormCaptcha } from "@/lib/security/form-protection";
import { processUpload } from "@/lib/storage/upload-pipeline";

export type RecruitmentActionState = {
  error?: string;
};

const cycleIdSchema = z.string().uuid();
const maxResumeSize = 5 * 1024 * 1024;
const resumeBucket = "recruitment-resumes";

function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

async function removeUploadedResume(supabase: Awaited<ReturnType<typeof requireVerifiedUser>>, path: string) {
  const { error } = await supabase.storage.from(resumeBucket).remove([path]);
  if (error) {
    console.error("Could not remove an unclaimed recruitment resume:", { code: error.name });
    throw new Error("The application could not be saved and its uploaded resume could not be removed. Contact an administrator.");
  }
}

export async function submitRecruitmentApplicationAction(
  _previousState: RecruitmentActionState,
  formData: FormData,
): Promise<RecruitmentActionState> {
  const captcha = await verifyFormCaptcha({
    turnstileToken: formString(formData, "turnstile_token"),
  });
  if (!captcha.ok) {
    return { error: captcha.reason };
  }

  const supabase = await requireVerifiedUser();
  const { data: userResult, error: userError } = await supabase.auth.getUser();
  if (userError) {
    throw userError;
  }
  if (!userResult.user) {
    throw new Error("The verified applicant could not be loaded.");
  }

  const cycleId = formString(formData, "cycle_id");
  if (!cycleIdSchema.safeParse(cycleId).success) {
    return { error: "This recruitment application link is invalid." };
  }

  const parsed = recruitmentApplicationSchema.safeParse({
    applicant_name: formString(formData, "applicant_name"),
    applicant_type: formString(formData, "applicant_type"),
    student_id: formString(formData, "student_id"),
    branch: formString(formData, "branch"),
    academic_year: formString(formData, "academic_year"),
    semester: formString(formData, "semester"),
    phone: formString(formData, "phone"),
    github_url: formString(formData, "github_url"),
    linkedin_url: formString(formData, "linkedin_url"),
    skills: formString(formData, "skills"),
    interests: formString(formData, "interests"),
    projects: formString(formData, "projects"),
    experience: formString(formData, "experience"),
    reason_for_joining: formString(formData, "reason_for_joining"),
    intended_contribution: formString(formData, "intended_contribution"),
    preferred_team: formString(formData, "preferred_team"),
    availability: formString(formData, "availability"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the application details and try again." };
  }

  const customAnswers: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("custom_") && typeof value === "string") {
      customAnswers[key.slice("custom_".length)] = value;
    }
  }
  const parsedCustom = recruitmentCustomAnswersSchema.safeParse(customAnswers);
  if (!parsedCustom.success) {
    return { error: parsedCustom.error.issues[0]?.message ?? "Check the application details and try again." };
  }

  const resumeValue = formData.get("resume");
  if (resumeValue !== null && typeof resumeValue !== "string" && !(resumeValue instanceof File)) {
    return { error: "Choose a PDF resume file." };
  }
  const resumeFile = resumeValue instanceof File && resumeValue.size > 0 ? resumeValue : null;

  let resumePath: string | null = null;
  if (resumeFile) {
    const resumeBytes = new Uint8Array(await resumeFile.arrayBuffer());
    const processed = await processUpload(supabase, {
      bytes: resumeBytes,
      filename: resumeFile.name || "resume.pdf",
      declaredMime: resumeFile.type || "application/pdf",
      allowedKinds: ["pdf"],
      maxBytes: maxResumeSize,
      destinationBucket: resumeBucket,
      buildDestinationPath: ({ extension }) =>
        `${userResult.user.id}/${cycleId}/${randomUUID()}.${extension}`,
    });
    if (!processed.ok) {
      return { error: processed.message };
    }
    resumePath = processed.destinationPath;
  }

  const grantIssued = await issueFormSubmissionGrant("recruitment", userResult.user.id);
  if (!grantIssued) {
    if (resumePath) {
      await removeUploadedResume(supabase, resumePath);
    }
    return { error: "Security verification is unavailable right now. Please try again." };
  }

  const { data, error } = await supabase.rpc("submit_recruitment_application", {
    target_cycle_id: cycleId,
    target_applicant_name: parsed.data.applicant_name,
    target_applicant_type: parsed.data.applicant_type,
    target_student_id: parsed.data.student_id,
    target_branch: parsed.data.branch,
    target_academic_year: parsed.data.academic_year,
    target_semester: parsed.data.semester,
    target_phone: parsed.data.phone,
    target_github_url: parsed.data.github_url,
    target_linkedin_url: parsed.data.linkedin_url,
    target_skills: parsed.data.skills,
    target_interests: parsed.data.interests,
    target_projects: parsed.data.projects,
    target_experience: parsed.data.experience,
    target_reason_for_joining: parsed.data.reason_for_joining,
    target_intended_contribution: parsed.data.intended_contribution,
    target_resume_path: resumePath,
    target_preferred_team: parsed.data.preferred_team,
    target_availability: parsed.data.availability,
    target_custom_answers: parsedCustom.data,
  });

  if (error) {
    if (resumePath) {
      await removeUploadedResume(supabase, resumePath);
    }
    if (error.code === "42501" || error.code === "22023") {
      return { error: error.message };
    }
    if (error.code === "23505") {
      return { error: "You already have an active application or cannot apply again yet." };
    }
    throw new Error(`Unable to submit recruitment application: ${error.message}`);
  }
  if (typeof data !== "string" || !z.string().uuid().safeParse(data).success) {
    if (resumePath) {
      await removeUploadedResume(supabase, resumePath);
    }
    throw new Error("Recruitment application submission did not return an application identifier.");
  }

  revalidatePath("/recruitment");
  revalidatePath("/dashboard/membership");
  redirect("/recruitment?submitted=1");
}
