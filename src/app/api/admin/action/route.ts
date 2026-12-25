import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createServerSupabase } from "@/lib/supabase/server";

type AdminRole = "super_admin" | "support" | "marketer";
type EffectiveRole = AdminRole | "user";

interface AdminActionBody {
  action?: "set_plan" | "reset_usage" | "set_role" | "ban_user" | "update_template";
  targetEmail?: string;
  planTier?: "free" | "pro";
  subscriptionEndDate?: string;
  role?: "user" | "support" | "marketer";
  banned?: boolean;
  templateId?: string;
  labelAr?: string;
  labelEn?: string;
  promptAr?: string;
  promptEn?: string;
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as AdminActionBody;
  if (!body.action) return NextResponse.json({ error: "Action is required" }, { status: 400 });

  const serverSupabase = await createServerSupabase();
  if (!serverSupabase) return NextResponse.json({ error: "Supabase is not configured" }, { status: 503 });
  const { data: auth } = await serverSupabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const ownerEmail = process.env.SUPER_ADMIN_EMAIL ?? "qabdh.app@gmail.com";
  const { data: profile } = await serverSupabase
    .from("profiles")
    .select("role")
    .eq("id", auth.user.id)
    .maybeSingle();
  const actorRole: EffectiveRole =
    auth.user.email === ownerEmail
      ? "super_admin"
      : profile?.role === "support" || profile?.role === "marketer"
        ? profile.role
        : profile?.role === "super_admin"
          ? "super_admin"
          : "user";
  if (!["super_admin", "support", "marketer"].includes(actorRole)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return NextResponse.json({ error: "Admin service is not configured" }, { status: 503 });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  if (body.action === "update_template") {
    if (actorRole !== "super_admin" && actorRole !== "marketer") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (!body.templateId) return NextResponse.json({ error: "Template ID is required" }, { status: 400 });
    const { error } = await admin
      .from("popular_templates")
      .update({
        label_ar: body.labelAr,
        label_en: body.labelEn,
        prompt_ar: body.promptAr,
        prompt_en: body.promptEn,
        updated_at: new Date().toISOString(),
      })
      .eq("id", body.templateId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  } else {
    if (!body.targetEmail) return NextResponse.json({ error: "Target email is required" }, { status: 400 });
    const { data: target, error: targetError } = await admin
      .from("profiles")
      .select("id,email,role")
      .eq("email", body.targetEmail)
      .maybeSingle();
    if (targetError || !target) return NextResponse.json({ error: "Target user not found" }, { status: 404 });

    if (body.action === "set_plan") {
      if (actorRole !== "super_admin" && actorRole !== "support") {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (actorRole === "support" && body.planTier !== "pro") {
        return NextResponse.json({ error: "Support can only upgrade customers" }, { status: 403 });
      }
      const endDate =
        body.subscriptionEndDate ??
        new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const { error } = await admin
        .from("profiles")
        .update({
          plan_tier: body.planTier,
          subscription_end_date: body.planTier === "pro" ? endDate : null,
        })
        .eq("id", target.id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    } else if (body.action === "reset_usage") {
      if (actorRole !== "super_admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      const { error } = await admin
        .from("profiles")
        .update({ monthly_docs_count: 0, usage_month: new Date().toISOString().slice(0, 7) })
        .eq("id", target.id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    } else if (body.action === "set_role") {
      if (actorRole !== "super_admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      if (target.email === ownerEmail) return NextResponse.json({ error: "Owner role cannot be changed" }, { status: 403 });
      if (!body.role || !["user", "support", "marketer"].includes(body.role)) {
        return NextResponse.json({ error: "Invalid role" }, { status: 400 });
      }
      const { error } = await admin.from("profiles").update({ role: body.role }).eq("id", target.id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    } else if (body.action === "ban_user") {
      if (actorRole !== "super_admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      const { error } = await admin.auth.admin.updateUserById(target.id, {
        ban_duration: body.banned ? "876000h" : "none",
      });
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  const targetInfo = body.action === "update_template"
    ? { templateId: body.templateId }
    : { email: body.targetEmail, planTier: body.planTier, role: body.role, banned: body.banned };
  const { error: auditError } = await admin.from("admin_audit_logs").insert({
    actor_id: auth.user.id,
    actor_email: auth.user.email ?? "",
    actor_role: actorRole,
    action: body.action,
    target_info: targetInfo,
  });
  if (auditError) {
    console.error("Admin audit log failed", auditError);
    return NextResponse.json({ error: "Action completed but audit logging failed" }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}

