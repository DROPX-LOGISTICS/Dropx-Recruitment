import { NextResponse } from "next/server";
import { interviewDestinationOptions } from "@/lib/interview-destination-server";
import { canAccessLead, canUseRecruitmentMenu, recruitmentSession, requiredEnv } from "@/lib/recruitment-api";
import type { RecruitmentMenuId } from "@/lib/recruitment-menu-roles";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const statusMenus = new Set<RecruitmentMenuId>(["All Leads", "No Response / Call Back", "Interviews", "Screening"]);

export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    if (!supabaseAdmin) throw new Error("Supabase is not configured.");
    const session = await recruitmentSession(request);
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const menu = String(new URL(request.url).searchParams.get("menu") ?? "All Leads") as RecruitmentMenuId;
    if (!statusMenus.has(menu) || !canUseRecruitmentMenu(session, menu, "edit", "workforce")) {
      return NextResponse.json({ error: "Edit access to this queue is required." }, { status: 403 });
    }
    const companyId = requiredEnv("RECRUITMENT_COMPANY_ID");
    const lead = await supabaseAdmin.from("recruitment_leads")
      .select("id,location_id,role_id,stream")
      .eq("company_id", companyId).eq("id", params.id).maybeSingle();
    if (lead.error) throw new Error(lead.error.message);
    if (!lead.data) return NextResponse.json({ error: "Lead not found." }, { status: 404 });
    if (!canAccessLead(session, lead.data)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (lead.data.stream !== "workforce") {
      return NextResponse.json({ error: "Interview station changes are available for Workforce leads only." }, { status: 400 });
    }
    return NextResponse.json(await interviewDestinationOptions(companyId, lead.data), {
      headers: { "Cache-Control": "private, no-store, max-age=0" }
    });
  } catch (error) {
    console.error("Interview destination options failed", error);
    return NextResponse.json({ error: "Unable to load station contacts." }, { status: 500 });
  }
}
