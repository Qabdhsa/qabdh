import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  AdminClient,
  type AdminDocument,
  type AdminProfile,
  type AdminRole,
  type AdminSetting,
  type AdminTemplate,
  type AuditLog,
  type PromoCode,
  type AdminAnnouncement,
  type AdminFeedback,
} from "@/components/AdminClient";
import { createServerSupabase } from "@/lib/supabase/server";

export const instant = false;

export default async function AdminPage() {
  await connection();
  const supabase = await createServerSupabase();
  if (!supabase) redirect("/");
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/");

  const ownerEmail = (process.env.SUPER_ADMIN_EMAIL ?? "qabdh.app@gmail.com").toLowerCase();
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", auth.user.id)
    .maybeSingle();
  if (profileError) throw new Error(`Failed to verify admin role: ${profileError.message}`);
  const role: AdminRole | undefined =
    auth.user.email?.toLowerCase() === ownerEmail
      ? "owner"
      : profile?.role === "owner" || profile?.role === "support" || profile?.role === "marketer" || profile?.role === "developer"
        ? profile.role
        : undefined;
  if (role !== "owner" && role !== "support" && role !== "marketer" && role !== "developer") redirect("/");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) redirect("/");
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  let profiles: AdminProfile[] = [];
  let documents: AdminDocument[] = [];
  let templates: AdminTemplate[] = [];
  let auditLogs: AuditLog[] = [];
  let settings: AdminSetting[] = [];
  let promoCodes: PromoCode[] = [];
  let feedbacks: AdminFeedback[] = [];
  let announcements: AdminAnnouncement[] = [];
  let setupWarning = "";

  if (role === "owner" || role === "support") {
    const [profilesResult, docsResult] = await Promise.all([
      admin
        .from("profiles")
        .select("id,email,plan_tier,monthly_docs_count,usage_month,subscription_end_date,role,created_at,referral_code,wallet_balance")
        .order("created_at", { ascending: false }),
      role === "owner"
        ? admin.from("documents").select("id,user_id,total,status,doc_type,created_at").order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (profilesResult.error) throw new Error(`Failed to load admin users: ${profilesResult.error.message}`);
    if (docsResult.error) throw new Error(`Failed to load admin documents: ${docsResult.error.message}`);
    profiles = (profilesResult.data ?? []) as AdminProfile[];
    documents = (docsResult.data ?? []) as AdminDocument[];
  } else if (role === "marketer") {
    const [profilesResult, docsResult] = await Promise.all([
      admin.from("profiles").select("id,plan_tier,created_at"),
      admin.from("documents").select("doc_type"),
    ]);
    if (profilesResult.error) throw new Error(`Failed to load analytics users: ${profilesResult.error.message}`);
    if (docsResult.error) throw new Error(`Failed to load analytics documents: ${docsResult.error.message}`);
    profiles = (profilesResult.data ?? []) as AdminProfile[];
    documents = (docsResult.data ?? []) as AdminDocument[];
  }

  if (role === "owner" || role === "marketer") {
    const templatesResult = await admin
      .from("popular_templates")
      .select("id,category_key,label_ar,label_en,prompt_ar,prompt_en,usage_count,updated_at")
      .order("usage_count", { ascending: false });
    if (templatesResult.error) throw new Error(`Failed to load popular templates: ${templatesResult.error.message}`);
    templates = (templatesResult.data ?? []) as AdminTemplate[];
  }

  if (role === "owner" || role === "developer") {
    const settingsQuery = admin.from("site_settings").select("key,value");
    const settingsResult = role === "owner"
      ? await settingsQuery
      : await settingsQuery.in("key", ["integrations", "feature_flags"]);
    if (settingsResult.error) {
      console.error("Failed to load site settings", settingsResult.error);
      setupWarning = "طبّق تحديث supabase/schema.sql لتفعيل إدارة محتوى الموقع والتكاملات.";
    } else {
      settings = (settingsResult.data ?? []) as AdminSetting[];
    }
  }

  if (role === "owner") {
    const promoResult = await admin.from("promo_codes").select("id,code,promo_type,discount_percent,trial_days,expires_at,max_uses,usage_limit,usage_count,provider_discount_id,is_active,created_at").order("created_at", { ascending: false });
    if (promoResult.error) {
      console.error("Failed to load promo codes", promoResult.error);
      setupWarning = "طبّق تحديث supabase/schema.sql لتفعيل إدارة رموز الخصم.";
    } else {
      promoCodes = (promoResult.data ?? []) as PromoCode[];
    }
    const auditResult = await admin
      .from("admin_audit_logs")
      .select("id,actor_email,actor_role,action,target_info,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (auditResult.error) throw new Error(`Failed to load admin audit logs: ${auditResult.error.message}`);
    auditLogs = (auditResult.data ?? []) as AuditLog[];
  }

  if (role === "owner" || role === "support") {
    const feedbackResult = await admin
      .from("feedbacks")
      .select("id,user_email,category,message,status,created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (feedbackResult.error) {
      console.error("Failed to load user feedback", feedbackResult.error);
      setupWarning = "طبّق تحديث supabase/schema.sql لتفعيل صندوق الملاحظات.";
    } else {
      feedbacks = (feedbackResult.data ?? []) as AdminFeedback[];
    }
  }

  if (role === "owner") {
    const announcementsResult = await admin
      .from("announcements")
      .select("id,version,title_ar,title_en,body_ar,body_en,status,show_modal,published_at,created_at")
      .order("created_at", { ascending: false });
    if (announcementsResult.error) {
      console.error("Failed to load announcements", announcementsResult.error);
      setupWarning = "طبّق تحديث supabase/schema.sql لتفعيل سجل ما الجديد.";
    } else {
      announcements = (announcementsResult.data ?? []) as AdminAnnouncement[];
    }
  }

  return (
    <AdminClient
      role={role}
      actorEmail={auth.user.email ?? ""}
      profiles={profiles}
      documents={documents}
      templates={templates}
      auditLogs={auditLogs}
      settings={settings}
      promoCodes={promoCodes}
      feedbacks={feedbacks}
      announcements={announcements}
      setupWarning={setupWarning}
    />
  );
}

