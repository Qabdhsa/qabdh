import { redirect } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import {
  AdminClient,
  type AdminDocument,
  type AdminProfile,
  type AdminRole,
  type AdminTemplate,
  type AuditLog,
} from "@/components/AdminClient";
import { createServerSupabase } from "@/lib/supabase/server";

export const instant = false;

export default async function AdminPage() {
  const supabase = await createServerSupabase();
  if (!supabase) redirect("/");
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/");

  const ownerEmail = process.env.SUPER_ADMIN_EMAIL ?? "qabdh.app@gmail.com";
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", auth.user.id)
    .maybeSingle();
  const role: AdminRole | undefined =
    auth.user.email === ownerEmail
      ? "super_admin"
      : profile?.role === "super_admin" || profile?.role === "support" || profile?.role === "marketer"
        ? profile.role
        : undefined;
  if (role !== "super_admin" && role !== "support" && role !== "marketer") redirect("/");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) redirect("/");
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  let profiles: AdminProfile[] = [];
  let documents: AdminDocument[] = [];
  let templates: AdminTemplate[] = [];
  let auditLogs: AuditLog[] = [];

  if (role === "super_admin" || role === "support") {
    const [profilesResult, docsResult] = await Promise.all([
      admin
        .from("profiles")
        .select("id,email,business_name,plan_tier,monthly_docs_count,usage_month,subscription_end_date,role,created_at")
        .order("created_at", { ascending: false }),
      admin
        .from("documents")
        .select("id,user_id,total,status,doc_type,created_at")
        .order("created_at", { ascending: false }),
    ]);
    profiles = (profilesResult.data ?? []) as AdminProfile[];
    documents = (docsResult.data ?? []) as AdminDocument[];
  } else {
    const [profilesResult, docsResult] = await Promise.all([
      admin.from("profiles").select("id,plan_tier,created_at"),
      admin.from("documents").select("doc_type,total,status,created_at"),
    ]);
    profiles = (profilesResult.data ?? []) as AdminProfile[];
    documents = (docsResult.data ?? []) as AdminDocument[];
  }

  const templatesResult = await admin
    .from("popular_templates")
    .select("id,category_key,label_ar,label_en,prompt_ar,prompt_en,usage_count,updated_at")
    .order("usage_count", { ascending: false });
  templates = (templatesResult.data ?? []) as AdminTemplate[];

  if (role === "super_admin") {
    const auditResult = await admin
      .from("admin_audit_logs")
      .select("id,actor_email,actor_role,action,target_info,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    auditLogs = (auditResult.data ?? []) as AuditLog[];
  }

  return (
    <AdminClient
      role={role}
      actorEmail={auth.user.email ?? ""}
      profiles={profiles}
      documents={documents}
      templates={templates}
      auditLogs={auditLogs}
    />
  );
}

