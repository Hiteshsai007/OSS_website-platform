"use server";

import { revalidatePath } from "next/cache";
import { requireSponsorManager } from "@/lib/auth/require-sponsor-manager";
import {
  parseBenefitsLines,
  sponsorCommunicationSchema,
  sponsorFormSchema,
  sponsorPipelineSchema,
  sponsorTierFormSchema,
} from "@/lib/sponsor-schema";

export type SponsorActionState = {
  error?: string;
  success?: string;
};

export async function saveSponsorTierAction(
  tierId: string | null,
  _prevState: SponsorActionState,
  formData: FormData,
): Promise<SponsorActionState> {
  const { supabase, canManage, canApprove } = await requireSponsorManager();
  if (!canManage) {
    return { error: "You do not have permission to manage sponsor tiers." };
  }

  const rawApproved = formData.get("isApproved");
  const parsed = sponsorTierFormSchema.safeParse({
    name: formData.get("name"),
    slug: formData.get("slug"),
    description: formData.get("description") ?? "",
    benefits: parseBenefitsLines(formData.get("benefits")),
    amountLabel: formData.get("amountLabel") ?? "",
    displayOrder: formData.get("displayOrder") ?? 0,
    featured: formData.get("featured") === "on",
    isActive: formData.get("isActive") === "on",
    isCustom: formData.get("isCustom") === "on",
    isApproved: canApprove && rawApproved !== null ? rawApproved === "on" : undefined,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid tier details." };
  }

  const { error } = await supabase.rpc("upsert_sponsor_tier", {
    target_tier_id: tierId,
    target_name: parsed.data.name,
    target_slug: parsed.data.slug,
    target_description: parsed.data.description,
    target_benefits: parsed.data.benefits,
    target_amount_label: parsed.data.amountLabel,
    target_display_order: parsed.data.displayOrder,
    target_featured: parsed.data.featured,
    target_is_active: parsed.data.isActive,
    target_is_custom: parsed.data.isCustom,
    target_is_approved: parsed.data.isApproved ?? null,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/admin/sponsors");
  revalidatePath("/sponsors");
  return { success: tierId ? "Sponsor tier updated." : "Sponsor tier created." };
}

export async function setSponsorTierApprovalAction(
  tierId: string,
  approved: boolean,
  _prevState: SponsorActionState,
): Promise<SponsorActionState> {
  void _prevState;
  const { supabase, canApprove } = await requireSponsorManager();
  if (!canApprove) {
    return { error: "You do not have permission to approve sponsor tiers." };
  }
  const { error } = await supabase.rpc("set_sponsor_tier_approval", {
    target_tier_id: tierId,
    approved,
  });
  if (error) return { error: error.message };
  revalidatePath("/admin/sponsors");
  revalidatePath("/sponsors");
  return { success: approved ? "Sponsor tier approved." : "Sponsor tier removed from public directory." };
}

export async function saveSponsorAction(
  sponsorId: string | null,
  _prevState: SponsorActionState,
  formData: FormData,
): Promise<SponsorActionState> {
  const { supabase, canManage } = await requireSponsorManager();
  if (!canManage) {
    return { error: "You do not have permission to manage sponsors." };
  }

  const rawTierId = formData.get("tierId");
  const parsed = sponsorFormSchema.safeParse({
    tierId: typeof rawTierId === "string" && rawTierId.trim() ? rawTierId.trim() : null,
    organizationName: formData.get("organizationName"),
    slug: formData.get("slug"),
    websiteUrl: formData.get("websiteUrl") ?? "",
    logoUrl: formData.get("logoUrl") ?? "",
    publicDescription: formData.get("publicDescription") ?? "",
    approvedBenefits: parseBenefitsLines(formData.get("approvedBenefits")),
    privateContactName: formData.get("privateContactName") ?? "",
    privateContactEmail: formData.get("privateContactEmail") ?? "",
    privateContactPhone: formData.get("privateContactPhone") ?? "",
    internalNotes: formData.get("internalNotes") ?? "",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid sponsor details." };
  }

  const { error } = await supabase.rpc("upsert_sponsor", {
    target_sponsor_id: sponsorId,
    target_tier_id: parsed.data.tierId,
    target_organization_name: parsed.data.organizationName,
    target_slug: parsed.data.slug,
    target_website_url: parsed.data.websiteUrl,
    target_logo_url: parsed.data.logoUrl,
    target_public_description: parsed.data.publicDescription,
    target_approved_benefits: parsed.data.approvedBenefits,
    target_private_contact_name: parsed.data.privateContactName,
    target_private_contact_email: parsed.data.privateContactEmail,
    target_private_contact_phone: parsed.data.privateContactPhone,
    target_internal_notes: parsed.data.internalNotes,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/admin/sponsors");
  revalidatePath("/sponsors");
  return { success: sponsorId ? "Sponsor updated." : "Sponsor added to pipeline." };
}

export async function updateSponsorPipelineAction(
  sponsorId: string,
  _prevState: SponsorActionState,
  formData: FormData,
): Promise<SponsorActionState> {
  const { supabase, canManage } = await requireSponsorManager();
  if (!canManage) {
    return { error: "You do not have permission to update sponsor pipeline." };
  }

  const rawRenewal = formData.get("renewalOn");
  const rawRep = formData.get("assignedRepId");
  const parsed = sponsorPipelineSchema.safeParse({
    pipelineStatus: formData.get("pipelineStatus"),
    sponsorshipStatus: formData.get("sponsorshipStatus"),
    renewalOn: typeof rawRenewal === "string" && rawRenewal.trim() ? rawRenewal.trim() : null,
    assignedRepId: typeof rawRep === "string" && rawRep.trim() ? rawRep.trim() : null,
    note: formData.get("note") ?? "",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid pipeline update." };
  }

  const { error } = await supabase.rpc("update_sponsor_pipeline", {
    target_sponsor_id: sponsorId,
    target_pipeline_status: parsed.data.pipelineStatus,
    target_sponsorship_status: parsed.data.sponsorshipStatus,
    target_renewal_on: parsed.data.renewalOn ?? null,
    target_assigned_rep_id: parsed.data.assignedRepId ?? null,
    target_note: parsed.data.note,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/admin/sponsors");
  revalidatePath("/sponsors");
  return { success: "Sponsor pipeline updated." };
}

export async function setSponsorPublicApprovalAction(
  sponsorId: string,
  approved: boolean,
  _prevState: SponsorActionState,
): Promise<SponsorActionState> {
  void _prevState;
  const { supabase, canApprove } = await requireSponsorManager();
  if (!canApprove) {
    return { error: "You do not have permission to approve public sponsor listings." };
  }

  const { error } = await supabase.rpc("set_sponsor_public_approval", {
    target_sponsor_id: sponsorId,
    approved,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/admin/sponsors");
  revalidatePath("/sponsors");
  return { success: approved ? "Sponsor approved for public directory." : "Sponsor removed from public directory." };
}

export async function addSponsorCommunicationAction(
  sponsorId: string,
  _prevState: SponsorActionState,
  formData: FormData,
): Promise<SponsorActionState> {
  const { supabase, canManage } = await requireSponsorManager();
  if (!canManage) {
    return { error: "You do not have permission to log sponsor communications." };
  }

  const rawFollowUp = formData.get("followUpOn");
  const parsed = sponsorCommunicationSchema.safeParse({
    entryType: formData.get("entryType"),
    summary: formData.get("summary"),
    followUpOn: typeof rawFollowUp === "string" && rawFollowUp.trim() ? rawFollowUp.trim() : null,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid communication entry." };
  }

  const { error } = await supabase.rpc("add_sponsor_communication", {
    target_sponsor_id: sponsorId,
    target_entry_type: parsed.data.entryType,
    target_summary: parsed.data.summary,
    target_follow_up_on: parsed.data.followUpOn ?? null,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/admin/sponsors");
  return { success: "Communication entry logged." };
}
