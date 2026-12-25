"use client";

import { BarChart3, FileText, Search, ShieldCheck, Users } from "lucide-react";
import { useMemo, useState } from "react";

export type AdminRole = "super_admin" | "support" | "marketer";

export interface AdminProfile {
  id: string;
  email?: string;
  business_name?: string;
  plan_tier: "free" | "pro";
  monthly_docs_count?: number;
  usage_month?: string;
  subscription_end_date?: string | null;
  role?: "user" | "marketer" | "support" | "super_admin";
  created_at: string;
}

export interface AdminDocument {
  id?: string;
  user_id?: string;
  doc_type?: "quotation" | "receipt" | "invoice";
  total?: number;
  status?: "draft" | "sent" | "paid";
  created_at: string;
}

export interface AdminTemplate {
  id: string;
  category_key: string;
  label_ar: string;
  label_en: string;
  prompt_ar: string;
  prompt_en: string;
  usage_count: number;
  updated_at: string;
}

export interface AuditLog {
  id: string;
  actor_email: string;
  actor_role: string;
  action: string;
  target_info: Record<string, unknown>;
  created_at: string;
}

interface Props {
  role: AdminRole;
  actorEmail: string;
  profiles: AdminProfile[];
  documents: AdminDocument[];
  templates: AdminTemplate[];
  auditLogs: AuditLog[];
}

type Tab = "overview" | "users" | "team" | "templates" | "audit" | "analytics";

export function AdminClient({ role, actorEmail, profiles, documents, templates, auditLogs }: Props) {
  const [tab, setTab] = useState<Tab>(
    role === "super_admin" ? "overview" : role === "support" ? "users" : "analytics",
  );
  const [toast, setToast] = useState("");
  const tabs: Array<{ id: Tab; label: string }> =
    role === "super_admin"
      ? [
          { id: "overview", label: "النظرة العامة" },
          { id: "users", label: "المستخدمون والاشتراكات" },
          { id: "team", label: "الفريق والصلاحيات" },
          { id: "templates", label: "القوالب الرائجة" },
          { id: "audit", label: "سجل التدقيق" },
        ]
      : role === "support"
        ? [{ id: "users", label: "المستخدمون والاشتراكات" }]
        : [
            { id: "analytics", label: "التحليلات" },
            { id: "templates", label: "القوالب الرائجة" },
          ];

  async function perform(body: Record<string, unknown>) {
    setToast("");
    const response = await fetch("/api/admin/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = (await response.json()) as { error?: string; success?: boolean };
    if (!response.ok || !result.success) {
      setToast(result.error ?? "تعذر تنفيذ العملية");
      return;
    }
    setToast("تم تنفيذ العملية وتسجيلها في سجل التدقيق.");
    window.setTimeout(() => window.location.reload(), 700);
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 dark:bg-slate-950 sm:px-6">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="section-eyebrow">Qabdh Control Center</p>
            <h1 className="text-3xl font-black">لوحة الإدارة والفريق</h1>
            <p className="mt-2 text-sm text-slate-500">{actorEmail}</p>
          </div>
          <span className="rounded-full bg-slate-900 px-4 py-2 text-sm font-bold text-white dark:bg-emerald-600">
            {role === "super_admin" ? "SUPER ADMIN" : role === "support" ? "SUPPORT" : "MARKETER"}
          </span>
        </div>
        <div className="mt-7 flex flex-wrap gap-2">
          {tabs.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`rounded-xl px-4 py-2 text-sm font-bold ${tab === item.id ? "bg-emerald-600 text-white" : "bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300"}`}
            >
              {item.label}
            </button>
          ))}
        </div>
        {toast && <p className="mt-5 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{toast}</p>}
        {tab === "overview" && <Overview profiles={profiles} documents={documents} />}
        {tab === "users" && <UsersPanel role={role} profiles={profiles} perform={perform} />}
        {tab === "team" && role === "super_admin" && <TeamPanel perform={perform} />}
        {tab === "templates" && <TemplatePanel templates={templates} perform={perform} />}
        {tab === "audit" && role === "super_admin" && <AuditPanel logs={auditLogs} />}
        {tab === "analytics" && <Analytics profiles={profiles} documents={documents} />}
      </div>
    </main>
  );
}

function Overview({ profiles, documents }: { profiles: AdminProfile[]; documents: AdminDocument[] }) {
  const active = profiles.filter((profile) => profile.plan_tier === "pro").length;
  const revenue = documents.reduce((sum, document) => sum + (document.total ?? 0), 0);
  const paid = documents.filter((document) => document.status === "paid").reduce((sum, document) => sum + (document.total ?? 0), 0);
  return (
    <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Metric icon={<Users size={22} />} label="إجمالي المستخدمين" value={String(profiles.length)} />
      <Metric icon={<ShieldCheck size={22} />} label="اشتراكات احترافية" value={String(active)} />
      <Metric icon={<BarChart3 size={22} />} label="قيمة المستندات" value={`${revenue.toFixed(2)} SAR`} />
      <Metric icon={<FileText size={22} />} label="المبالغ المدفوعة" value={`${paid.toFixed(2)} SAR`} />
    </div>
  );
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return <article className="dashboard-card"><span className="text-emerald-600">{icon}</span><p>{label}</p><strong>{value}</strong></article>;
}

function UsersPanel({
  role,
  profiles,
  perform,
}: {
  role: AdminRole;
  profiles: AdminProfile[];
  perform: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(
    () => profiles.filter((profile) => (profile.email ?? "").toLowerCase().includes(query.toLowerCase())),
    [profiles, query],
  );
  return (
    <section className="dashboard-section mt-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>المستخدمون والاشتراكات</h2>
        <div className="relative">
          <Search className="absolute start-3 top-3 text-slate-400" size={17} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="بحث بالبريد الإلكتروني" className="field-input ps-10" />
        </div>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="dashboard-table">
          <thead><tr><th>البريد</th><th>الخطة</th><th>الاستخدام</th><th>انتهاء الاحترافي</th><th>الإجراءات</th></tr></thead>
          <tbody>
            {filtered.map((profile) => (
              <tr key={profile.id}>
                <td>{profile.email ?? "-"}</td>
                <td>{profile.plan_tier}</td>
                <td>{profile.monthly_docs_count ?? 0}</td>
                <td>{profile.subscription_end_date ? new Date(profile.subscription_end_date).toLocaleDateString("ar-SA") : "-"}</td>
                <td>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => perform({ action: "set_plan", targetEmail: profile.email, planTier: "pro" })} className="secondary-button">
                      {role === "support" ? "ترقية 30 يوماً" : "ترقية Pro"}
                    </button>
                    {role === "super_admin" && (
                      <>
                        <button onClick={() => perform({ action: "set_plan", targetEmail: profile.email, planTier: "free" })} className="secondary-button">تخفيض Free</button>
                        <button onClick={() => perform({ action: "reset_usage", targetEmail: profile.email })} className="secondary-button">إعادة الاستخدام</button>
                        <button onClick={() => perform({ action: "ban_user", targetEmail: profile.email, banned: true })} className="secondary-button">حظر</button>
                        <button onClick={() => perform({ action: "ban_user", targetEmail: profile.email, banned: false })} className="secondary-button">فك الحظر</button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TeamPanel({ perform }: { perform: (body: Record<string, unknown>) => Promise<void> }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"support" | "marketer">("support");
  return (
    <section className="dashboard-section mt-7">
      <h2>الفريق والصلاحيات</h2>
      <p className="text-sm text-slate-500">أضف موظف دعم أو مسوّق عبر بريده المسجل في Supabase.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_10rem_auto]">
        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="employee@company.com" className="field-input" />
        <select value={role} onChange={(event) => setRole(event.target.value as "support" | "marketer")} className="field-input">
          <option value="support">Support</option>
          <option value="marketer">Marketer</option>
        </select>
        <button onClick={() => perform({ action: "set_role", targetEmail: email, role })} className="primary-button">تعيين الصلاحية</button>
      </div>
    </section>
  );
}

function TemplatePanel({
  templates,
  perform,
}: {
  templates: AdminTemplate[];
  perform: (body: Record<string, unknown>) => Promise<void>;
}) {
  return (
    <section className="dashboard-section mt-7">
      <h2>القوالب الرائجة</h2>
      <div className="mt-4 grid gap-4">
        {templates.map((template) => (
          <TemplateEditor key={template.id} template={template} perform={perform} />
        ))}
      </div>
    </section>
  );
}

function TemplateEditor({
  template,
  perform,
}: {
  template: AdminTemplate;
  perform: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [labelAr, setLabelAr] = useState(template.label_ar);
  const [labelEn, setLabelEn] = useState(template.label_en);
  const [promptAr, setPromptAr] = useState(template.prompt_ar);
  const [promptEn, setPromptEn] = useState(template.prompt_en);
  return (
    <article className="rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
      <div className="flex items-center justify-between">
        <strong>{template.category_key}</strong>
        <span className="text-xs text-slate-500">{template.usage_count} استخدام</span>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <input value={labelAr} onChange={(event) => setLabelAr(event.target.value)} className="field-input" />
        <input value={labelEn} onChange={(event) => setLabelEn(event.target.value)} className="field-input" />
        <textarea value={promptAr} onChange={(event) => setPromptAr(event.target.value)} className="field-input min-h-24" />
        <textarea value={promptEn} onChange={(event) => setPromptEn(event.target.value)} className="field-input min-h-24" />
      </div>
      <button
        onClick={() => perform({ action: "update_template", templateId: template.id, labelAr, labelEn, promptAr, promptEn })}
        className="primary-button mt-3"
      >
        حفظ القالب
      </button>
    </article>
  );
}

function Analytics({ profiles, documents }: { profiles: AdminProfile[]; documents: AdminDocument[] }) {
  const categories = useMemo(() => {
    const counts: Record<string, number> = {};
    documents.forEach((document) => {
      const key = document.doc_type ?? "unknown";
      counts[key] = (counts[key] ?? 0) + 1;
    });
    return counts;
  }, [documents]);
  return (
    <div className="mt-7 grid gap-4 sm:grid-cols-2">
      <Metric icon={<Users size={22} />} label="إجمالي التسجيلات" value={String(profiles.length)} />
      <Metric icon={<FileText size={22} />} label="إجمالي المستندات" value={String(documents.length)} />
      <section className="dashboard-section sm:col-span-2">
        <h2>أكثر أنواع المستندات استخداماً</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {Object.entries(categories).map(([category, count]) => (
            <article key={category} className="rounded-xl bg-slate-100 p-4 dark:bg-slate-800">
              <p className="text-sm text-slate-500">{category}</p><strong>{count}</strong>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function AuditPanel({ logs }: { logs: AuditLog[] }) {
  return (
    <section className="dashboard-section mt-7">
      <h2>سجل التدقيق</h2>
      <div className="overflow-x-auto">
        <table className="dashboard-table">
          <thead><tr><th>الموظف</th><th>الدور</th><th>الإجراء</th><th>الهدف</th><th>التاريخ</th></tr></thead>
          <tbody>
            {logs.map((log) => (
              <tr key={log.id}>
                <td>{log.actor_email}</td><td>{log.actor_role}</td><td>{log.action}</td>
                <td>{JSON.stringify(log.target_info)}</td><td>{new Date(log.created_at).toLocaleString("ar-SA")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

