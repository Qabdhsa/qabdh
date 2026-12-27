"use client";

import { BarChart3, FileText, Search, ShieldCheck, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

export type AdminRole = "owner" | "support" | "marketer" | "developer";
type SettingKey = "content" | "pricing" | "promo_banner" | "integrations" | "feature_flags" | "referral_settings";
type Tab = "overview" | "users" | "team" | "templates" | "audit" | "analytics" | "content" | "pricing" | "promos" | "integrations" | "feedbacks" | "announcements";

export interface AdminSetting {
  key: SettingKey;
  value: Record<string, unknown>;
}

export interface PromoCode {
  id: string;
  code: string;
  promo_type: "discount" | "trial";
  discount_percent: number | null;
  trial_days: number | null;
  expires_at: string | null;
  max_uses: number | null;
  usage_limit: number | null;
  usage_count: number;
  provider_discount_id: string | null;
  is_active: boolean;
  created_at: string;
}

export interface AdminProfile {
  id: string;
  email?: string;
  business_name?: string;
  plan_tier: "free" | "pro";
  wallet_balance?: number;
  referral_code?: string;
  monthly_docs_count?: number;
  usage_month?: string;
  subscription_end_date?: string | null;
  role?: "user" | "marketer" | "support" | "developer" | "owner";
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

export interface AdminFeedback {
  id: string;
  user_email: string;
  category: "idea" | "bug" | "other";
  message: string;
  status: "new" | "in_progress" | "resolved";
  created_at: string;
}

export interface AdminAnnouncement {
  id: string;
  version: string;
  title_ar: string;
  title_en: string;
  body_ar: string;
  body_en: string;
  status: "draft" | "published";
  show_modal: boolean;
  published_at: string | null;
  created_at: string;
}

interface Props {
  role: AdminRole;
  actorEmail: string;
  profiles: AdminProfile[];
  documents: AdminDocument[];
  templates: AdminTemplate[];
  auditLogs: AuditLog[];
  settings: AdminSetting[];
  promoCodes: PromoCode[];
  feedbacks: AdminFeedback[];
  announcements: AdminAnnouncement[];
  setupWarning?: string;
}

type Action = (body: Record<string, unknown>) => Promise<void>;
const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
const text = (value: unknown, fallback = ""): string => typeof value === "string" ? value : fallback;
const number = (value: unknown, fallback: number): number => typeof value === "number" && Number.isFinite(value) ? value : fallback;
type BilingualText = { ar: string; en: string };

function auditRoleText(role: string): BilingualText {
  const roles: Record<string, BilingualText> = {
    owner: { ar: "مالك", en: "Owner" },
    support: { ar: "دعم", en: "Support" },
    marketer: { ar: "مسوّق", en: "Marketer" },
    developer: { ar: "مطوّر", en: "Developer" },
    user: { ar: "مستخدم", en: "User" },
  };
  return roles[role] ?? { ar: "غير معروف", en: "Unknown" };
}

function auditActionText(action: string, target: Record<string, unknown>): BilingualText {
  if (action === "ban_user") {
    return target.banned === true
      ? { ar: "إيقاف حساب", en: "Account suspended" }
      : { ar: "إعادة تفعيل حساب", en: "Account reactivated" };
  }
  const actions: Record<string, BilingualText> = {
    set_plan: { ar: "تحديث الاشتراك", en: "Subscription updated" },
    reset_usage: { ar: "إعادة عدّاد الاستخدام", en: "Usage count reset" },
    set_role: { ar: "تغيير صلاحية", en: "Role changed" },
    update_template: { ar: "تعديل قالب", en: "Template updated" },
    update_setting: { ar: "تحديث إعدادات الموقع", en: "Site settings updated" },
    create_promo: { ar: "إنشاء رمز خصم", en: "Promo code created" },
    wallet_adjustment: { ar: "تعديل رصيد المكافآت", en: "Rewards credit adjusted" },
    toggle_promo: { ar: "تغيير حالة رمز خصم", en: "Promo code status changed" },
  };
  return actions[action] ?? {
    ar: "إجراء إداري",
    en: action.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()),
  };
}

function auditSettingText(key: string): BilingualText {
  const settings: Record<string, BilingualText> = {
    content: { ar: "محتوى الموقع", en: "Site content" },
    pricing: { ar: "الأسعار", en: "Pricing" },
    promo_banner: { ar: "الشريط الترويجي", en: "Promotion banner" },
    integrations: { ar: "التكاملات", en: "Integrations" },
    feature_flags: { ar: "مفاتيح المزايا", en: "Feature flags" },
  };
  return settings[key] ?? { ar: "إعداد آخر", en: key.replace(/_/g, " ") };
}

function auditTargetValue(key: string, value: unknown): BilingualText {
  if (key === "duration" && typeof value === "string") {
    const durations: Record<string, BilingualText> = {
      month: { ar: "شهر واحد", en: "1 month" },
      quarter: { ar: "3 أشهر", en: "3 months" },
      year: { ar: "سنة واحدة", en: "1 year" },
      day: { ar: "يوم واحد", en: "1 day" },
      two_days: { ar: "يومان", en: "2 days" },
      three_days: { ar: "3 أيام", en: "3 days" },
      week: { ar: "أسبوع", en: "1 week" },
      two_weeks: { ar: "أسبوعان", en: "2 weeks" },
      custom_days: { ar: "مدة مخصصة", en: "Custom duration" },
      lifetime: { ar: "مدى الحياة", en: "Lifetime" },
      free: { ar: "مجاني", en: "Free" },
    };
    return durations[value] ?? { ar: value, en: value };
  }
  if (key === "role" && typeof value === "string") return auditRoleText(value);
  if (key === "key" && typeof value === "string") return auditSettingText(value);
  if (key === "banned" || key === "active") {
    const enabled = value === true;
    return enabled ? { ar: "مفعّل", en: "Enabled" } : { ar: "متوقف", en: "Disabled" };
  }
  if (key === "expiresAt" && typeof value === "string") {
    const date = new Date(value);
    if (Number.isFinite(date.getTime())) {
      return {
        ar: date.toLocaleDateString("ar-SA"),
        en: date.toLocaleDateString("en-US"),
      };
    }
  }
  if ((key === "usageLimit" || key === "maxUses") && value === null) return { ar: "غير محدود", en: "Unlimited" };
  if (key === "discountPercent" && typeof value === "number") return { ar: `${value}%`, en: `${value}%` };
  if ((key === "templateId" || key === "promoId") && typeof value === "string") {
    const shortId = value.slice(0, 8);
    return { ar: `#${shortId}`, en: `#${shortId}` };
  }
  if (typeof value === "string" || typeof value === "number") return { ar: String(value), en: String(value) };
  if (typeof value === "boolean") {
    return value ? { ar: "نعم", en: "Yes" } : { ar: "لا", en: "No" };
  }
  return { ar: "—", en: "—" };
}

function auditTargetLabel(key: string): BilingualText {
  const labels: Record<string, BilingualText> = {
    email: { ar: "البريد", en: "Email" },
    duration: { ar: "المدة", en: "Duration" },
    role: { ar: "الصلاحية", en: "Role" },
    banned: { ar: "الحالة", en: "Status" },
    active: { ar: "الحالة", en: "Status" },
    key: { ar: "الإعداد", en: "Setting" },
    code: { ar: "الرمز", en: "Code" },
    discountPercent: { ar: "الخصم", en: "Discount" },
    trialDays: { ar: "أيام التجربة", en: "Trial days" },
    amount: { ar: "المبلغ", en: "Amount" },
    note: { ar: "الملاحظة", en: "Note" },
    promoType: { ar: "نوع الرمز", en: "Promo type" },
    expiresAt: { ar: "ينتهي في", en: "Expires" },
    usageLimit: { ar: "حد الاستخدام", en: "Usage limit" },
    maxUses: { ar: "حد الاستخدام", en: "Maximum uses" },
    templateId: { ar: "القالب", en: "Template" },
    promoId: { ar: "رمز الخصم", en: "Promo" },
  };
  return labels[key] ?? {
    ar: key.replace(/([A-Z])/g, " $1").replace(/_/g, " "),
    en: key.replace(/([A-Z])/g, " $1").replace(/_/g, " "),
  };
}

export function AdminClient({ role, actorEmail, profiles, documents, templates, auditLogs, settings, promoCodes, feedbacks, announcements, setupWarning }: Props) {
  const [tab, setTab] = useState<Tab>(
    role === "owner" ? "overview" : role === "support" ? "users" : role === "developer" ? "integrations" : "analytics",
  );
  const [toast, setToast] = useState("");
  const actionInFlight = useRef(false);
  const setting = (key: SettingKey) => settings.find((item) => item.key === key)?.value ?? {};
  const tabs: Array<{ id: Tab; label: string }> =
    role === "owner"
      ? [
          { id: "overview", label: "النظرة العامة" },
          { id: "content", label: "محتوى الموقع" },
          { id: "pricing", label: "الأسعار والعروض" },
          { id: "users", label: "المستخدمون والاشتراكات" },
          { id: "promos", label: "رموز الخصم" },
          { id: "integrations", label: "التكاملات" },
          { id: "team", label: "الفريق والصلاحيات" },
          { id: "templates", label: "القوالب الرائجة" },
          { id: "audit", label: "سجل التدقيق" },
          { id: "announcements", label: "ما الجديد؟" },
          { id: "feedbacks", label: "الملاحظات والاقتراحات" },
        ]
      : role === "support"
        ? [{ id: "users", label: "المستخدمون والاشتراكات" }, { id: "feedbacks", label: "الملاحظات والاقتراحات" }]
        : role === "marketer"
          ? [{ id: "analytics", label: "التحليلات" }, { id: "templates", label: "القوالب الرائجة" }]
          : [{ id: "integrations", label: "التكاملات" }];

  async function perform(body: Record<string, unknown>) {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    let reloadScheduled = false;
    setToast("");
    try {
      const response = await fetch("/api/admin/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = (await response.json()) as { error?: string; success?: boolean; emailWarning?: string };
      if (!response.ok || !result.success) {
        setToast(result.error ?? "تعذر تنفيذ العملية.");
        return;
      }
      setToast(result.emailWarning === "pro_email_delivery_failed"
        ? "تم تحديث الخطة، لكن تعذر إرسال رسالة التفعيل."
        : "تم الحفظ بنجاح.");
      window.setTimeout(() => window.location.reload(), result.emailWarning ? 2500 : 700);
      reloadScheduled = true;
    } catch {
      setToast("تعذر الاتصال بالخادم. حاول مرة أخرى.");
    } finally {
      if (!reloadScheduled) actionInFlight.current = false;
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 dark:bg-[#0B1120] dark:text-slate-50 sm:px-6">
      <div className="mx-auto max-w-7xl">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="section-eyebrow">Qabdh Control Center</p>
            <h1 className="mt-2 text-3xl font-black text-slate-900 dark:text-slate-50">لوحة الإدارة والفريق</h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{actorEmail}</p>
          </div>
          <span className="rounded-full bg-slate-900 px-4 py-2 text-sm font-bold text-white dark:bg-emerald-700">{role.toUpperCase()}</span>
        </header>
        {setupWarning && <p role="alert" className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">{setupWarning}</p>}
        <div className="mt-7 flex flex-wrap gap-2 border-b border-slate-200 pb-4 dark:border-slate-700">
          {tabs.map((item) => (
            <button key={item.id} onClick={() => setTab(item.id)} className={`rounded-xl px-4 py-2 text-sm font-bold ${tab === item.id ? "bg-emerald-700 text-white" : "border border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"}`}>
              {item.label}
            </button>
          ))}
        </div>
        {toast && <p role="status" className="mt-5 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">{toast}</p>}
        {tab === "overview" && <Overview profiles={profiles} documents={documents} />}
        {tab === "users" && <UsersPanel role={role} profiles={profiles} perform={perform} />}
        {tab === "team" && role === "owner" && <TeamPanel profiles={profiles} perform={perform} />}
        {tab === "templates" && <TemplatePanel templates={templates} perform={perform} />}
        {tab === "audit" && role === "owner" && <AuditPanel logs={auditLogs} />}
        {tab === "analytics" && role === "marketer" && <Analytics profiles={profiles} documents={documents} />}
        {tab === "content" && role === "owner" && <ContentPanel value={setting("content")} perform={perform} />}
        {tab === "pricing" && role === "owner" && <PricingPanel pricing={setting("pricing")} promo={setting("promo_banner")} referralSettings={setting("referral_settings")} perform={perform} />}
        {tab === "promos" && role === "owner" && <PromoPanel promos={promoCodes} perform={perform} />}
        {tab === "integrations" && (role === "owner" || role === "developer") && <IntegrationsPanel integrations={setting("integrations")} flags={setting("feature_flags")} perform={perform} />}
        {tab === "feedbacks" && (role === "owner" || role === "support") && <FeedbackPanel feedbacks={feedbacks} perform={perform} />}
        {tab === "announcements" && role === "owner" && <AnnouncementsPanel announcements={announcements} perform={perform} />}
      </div>
    </main>
  );
}

function Overview({ profiles, documents }: { profiles: AdminProfile[]; documents: AdminDocument[] }) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setNow(Date.now()), 0);
    return () => clearTimeout(timer);
  }, []);
  const active = profiles.filter((profile) => profile.plan_tier === "pro" &&
    (!profile.subscription_end_date || new Date(profile.subscription_end_date).getTime() > now)).length;
  const revenue = documents.reduce((sum, document) => sum + (document.total ?? 0), 0);
  const paid = documents.filter((document) => document.status === "paid").reduce((sum, document) => sum + (document.total ?? 0), 0);
  return <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
    <Metric icon={<Users size={22} />} label="إجمالي المستخدمين" value={String(profiles.length)} />
    <Metric icon={<ShieldCheck size={22} />} label="اشتراكات احترافية" value={String(active)} />
    <Metric icon={<BarChart3 size={22} />} label="قيمة المستندات" value={`${revenue.toFixed(2)} SAR`} />
    <Metric icon={<FileText size={22} />} label="المبالغ المدفوعة" value={`${paid.toFixed(2)} SAR`} />
  </div>;
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return <article className="dashboard-card"><span className="text-emerald-700 dark:text-emerald-300">{icon}</span><p>{label}</p><strong>{value}</strong></article>;
}

function UsersPanel({ role, profiles, perform }: { role: AdminRole; profiles: AdminProfile[]; perform: Action }) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => profiles.filter((profile) => (profile.email ?? "").toLowerCase().includes(query.toLowerCase())), [profiles, query]);
  function adjustWallet(profile: AdminProfile, direction: 1 | -1) {
    const amountElement = document.getElementById(`wallet-amount-${profile.id}`) as HTMLInputElement | null;
    const noteElement = document.getElementById(`wallet-note-${profile.id}`) as HTMLInputElement | null;
    const amount = Number(amountElement?.value);
    const note = noteElement?.value.trim() ?? "";
    void perform({
      action: "wallet_adjustment",
      targetEmail: profile.email,
      amount: direction * amount,
      note,
      idempotencyKey: crypto.randomUUID(),
    });
  }
  return <section className="dashboard-section mt-7">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2>المستخدمون والاشتراكات</h2>
      <div className="relative"><Search className="absolute start-3 top-3 text-slate-500" size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="بحث بالبريد الإلكتروني" className="field-input ps-10" /></div>
    </div>
    <div className="mt-4 overflow-x-auto"><table className="dashboard-table">
      <thead><tr><th>البريد</th><th>الخطة</th><th>الاستخدام</th><th>انتهاء الاحترافي</th><th>الإجراءات</th></tr></thead>
      <tbody>{filtered.map((profile) => <tr key={profile.id}>
        <td>{profile.email ?? "-"}</td><td>{profile.plan_tier}</td><td>{profile.monthly_docs_count ?? 0}</td>
        <td>{profile.subscription_end_date ? new Date(profile.subscription_end_date).toLocaleDateString("ar-SA") : profile.plan_tier === "pro" ? "مدى الحياة" : "-"}</td>
        <td><div className="flex flex-wrap gap-2">
          <select aria-label="مدة الاشتراك" id={`duration-${profile.id}`} className="field-input min-w-36">
            <option value="day">يوم واحد</option><option value="two_days">يومان</option><option value="three_days">3 أيام</option>
            <option value="week">أسبوع</option><option value="two_weeks">أسبوعان</option><option value="month">شهر واحد</option>
            <option value="quarter">3 أشهر</option><option value="year">سنة</option><option value="custom_days">مدة مخصصة</option>
            {role === "owner" && <option value="lifetime">مدى الحياة</option>}
          </select>
          <input type="number" min="1" max="3650" step="1" aria-label="عدد الأيام المخصص" id={`custom-days-${profile.id}`} placeholder="أيام مخصصة" className="field-input w-28" />
          <button onClick={() => {
            const duration = (document.getElementById(`duration-${profile.id}`) as HTMLSelectElement | null)?.value ?? "month";
            const customDays = Number((document.getElementById(`custom-days-${profile.id}`) as HTMLInputElement | null)?.value);
            void perform({ action: "set_plan", targetEmail: profile.email, duration, ...(duration === "custom_days" ? { customDays } : {}) });
          }} className="secondary-button">تفعيل Pro</button>
          {role === "owner" && <>
            <span className="self-center text-xs text-slate-500">رصيد: {Number(profile.wallet_balance ?? 0).toFixed(2)} ر.س</span>
            <input type="number" min="0.01" step="0.01" id={`wallet-amount-${profile.id}`} aria-label="مبلغ تعديل الرصيد" placeholder="مبلغ" className="field-input w-24" />
            <input id={`wallet-note-${profile.id}`} aria-label="ملاحظة تعديل الرصيد" placeholder="سبب التعديل" maxLength={240} className="field-input w-36" />
            <button onClick={() => adjustWallet(profile, 1)} className="secondary-button">إضافة رصيد</button>
            <button onClick={() => adjustWallet(profile, -1)} className="secondary-button">خصم رصيد</button>
            <button onClick={() => void perform({ action: "set_plan", targetEmail: profile.email, duration: "free" })} className="secondary-button">تخفيض Free</button>
            <button onClick={() => void perform({ action: "reset_usage", targetEmail: profile.email })} className="secondary-button">إعادة الاستخدام</button>
            <button onClick={() => void perform({ action: "ban_user", targetEmail: profile.email, banned: true })} className="secondary-button">إيقاف</button>
            <button onClick={() => void perform({ action: "ban_user", targetEmail: profile.email, banned: false })} className="secondary-button">إعادة التفعيل</button>
          </>}
        </div></td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}

function TeamPanel({ profiles, perform }: { profiles: AdminProfile[]; perform: Action }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"user" | "support" | "marketer" | "developer" | "owner">("support");
  return <section className="dashboard-section mt-7">
    <h2>الفريق والصلاحيات</h2><p className="text-sm text-slate-600 dark:text-slate-300">عيّن دوراً لبريد مسجل في قَـبْـض، أو اختر «مستخدم» لإلغاء صلاحية الفريق.</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_10rem_auto]">
      <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="employee@company.com" className="field-input" />
      <select value={role} onChange={(event) => setRole(event.target.value as typeof role)} className="field-input">
        <option value="user">User</option><option value="support">Support</option><option value="marketer">Marketer</option><option value="developer">Developer</option><option value="owner">Owner</option>
      </select>
      <button onClick={() => void perform({ action: "set_role", targetEmail: email.trim().toLowerCase(), role })} className="primary-button">تعيين الصلاحية</button>
    </div>
    <div className="mt-6 overflow-x-auto"><table className="dashboard-table"><thead><tr><th>البريد</th><th>الصلاحية الحالية</th></tr></thead>
      <tbody>{profiles.filter((profile) => profile.role && profile.role !== "user").map((profile) => <tr key={profile.id}><td>{profile.email}</td><td>{profile.role}</td></tr>)}</tbody>
    </table></div>
  </section>;
}

function ContentPanel({ value, perform }: { value: Record<string, unknown>; perform: Action }) {
  const [ar, setAr] = useState(record(value.ar));
  const [en, setEn] = useState(record(value.en));
  const [busy, setBusy] = useState(false);
  return <section className="dashboard-section mt-7">
    <h2>محتوى الصفحة الرئيسية</h2><p className="text-sm text-slate-600 dark:text-slate-300">التغييرات تُنشر على الموقع بعد الحفظ.</p>
    <div className="mt-5 grid gap-6 md:grid-cols-2">
      {(["ar", "en"] as const).map((locale) => {
        const fields = locale === "ar" ? ar : en;
        const setter = locale === "ar" ? setAr : setEn;
        return <fieldset key={locale} className="grid gap-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
          <legend className="px-2 font-bold">{locale === "ar" ? "العربية" : "English"}</legend>
          <label className="field"><span>العنوان الرئيسي</span><input className="field-input" value={text(fields.heroTitle)} onChange={(event) => setter({ ...fields, heroTitle: event.target.value })} /></label>
          <label className="field"><span>الوصف</span><textarea className="field-input min-h-28" value={text(fields.heroSubtitle)} onChange={(event) => setter({ ...fields, heroSubtitle: event.target.value })} /></label>
          <label className="field"><span>نص الزر</span><input className="field-input" value={text(fields.ctaText)} onChange={(event) => setter({ ...fields, ctaText: event.target.value })} /></label>
        </fieldset>;
      })}
    </div>
    <button disabled={busy} onClick={async () => { setBusy(true); await perform({ action: "update_setting", key: "content", value: { ar, en } }); setBusy(false); }} className="primary-button mt-4">نشر المحتوى</button>
  </section>;
}

function PricingPanel({ pricing, promo, referralSettings, perform }: { pricing: Record<string, unknown>; promo: Record<string, unknown>; referralSettings: Record<string, unknown>; perform: Action }) {
  const [monthly, setMonthly] = useState(number(pricing.monthly, 29));
  const [yearly, setYearly] = useState(number(pricing.yearly, 199));
  const [freeLimit, setFreeLimit] = useState(number(pricing.freeMonthlyExports, 3));
  const [referralReward, setReferralReward] = useState(number(referralSettings.rewardSar, 10));
  const [promoEnabled, setPromoEnabled] = useState(Boolean(promo.enabled));
  const [textAr, setTextAr] = useState(text(promo.textAr));
  const [textEn, setTextEn] = useState(text(promo.textEn));
  return <section className="dashboard-section mt-7">
    <h2>الأسعار والعروض</h2>
    <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">تأكد من تحديث السعر المقابل في لوحة مزود الدفع أيضاً؛ السعر الظاهر هنا لا يغيّر سعر المنتج المفوتر لدى Paddle أو Polar تلقائياً.</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-3">
      <label className="field"><span>Pro شهري (ر.س)</span><input type="number" min="0" value={monthly} onChange={(event) => setMonthly(Number(event.target.value))} className="field-input" /></label>
      <label className="field"><span>Pro سنوي (ر.س)</span><input type="number" min="0" value={yearly} onChange={(event) => setYearly(Number(event.target.value))} className="field-input" /></label>
      <label className="field"><span>تحميلات المجاني شهرياً</span><input type="number" min="0" value={freeLimit} onChange={(event) => setFreeLimit(Number(event.target.value))} className="field-input" /></label>
    </div>
    <button onClick={() => void perform({ action: "update_setting", key: "pricing", value: { monthly, yearly, freeMonthlyExports: freeLimit } })} className="primary-button mt-4">حفظ الأسعار</button>
    <div className="mt-8 border-t border-slate-200 pt-5 dark:border-slate-700">
      <h3 className="font-bold">رصيد مكافآت الإحالة</h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">مكافأة واحدة عند أول اشتراك مدفوع مؤكد للمدعو. الرصيد داخل المنصة فقط ولا يُسحب نقداً.</p>
      <div className="mt-3 flex max-w-md gap-3">
        <label className="field flex-1"><span>قيمة المكافأة (ر.س)</span><input type="number" min="1" max="10000" step="0.01" value={referralReward} onChange={(event) => setReferralReward(Number(event.target.value))} className="field-input" /></label>
        <button onClick={() => void perform({ action: "update_setting", key: "referral_settings", value: { rewardSar: referralReward } })} className="secondary-button self-end">حفظ المكافأة</button>
      </div>
    </div>
    <div className="mt-8 border-t border-slate-200 pt-5 dark:border-slate-700">
      <label className="flex items-center gap-3 font-bold"><input type="checkbox" checked={promoEnabled} onChange={(event) => setPromoEnabled(event.target.checked)} />تفعيل شريط العرض أعلى الموقع</label>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <input aria-label="نص العرض بالعربية" value={textAr} onChange={(event) => setTextAr(event.target.value)} className="field-input" placeholder="خصم لفترة محدودة" />
        <input aria-label="Promotion banner English" value={textEn} onChange={(event) => setTextEn(event.target.value)} className="field-input" placeholder="Limited-time offer" />
      </div>
      <button onClick={() => void perform({ action: "update_setting", key: "promo_banner", value: { enabled: promoEnabled, textAr, textEn } })} className="secondary-button mt-3">حفظ الشريط</button>
    </div>
  </section>;
}

function PromoPanel({ promos, perform }: { promos: PromoCode[]; perform: Action }) {
  const [code, setCode] = useState("");
  const [promoType, setPromoType] = useState<"discount" | "trial">("discount");
  const [discount, setDiscount] = useState(10);
  const [trialDays, setTrialDays] = useState(7);
  const [expiresAt, setExpiresAt] = useState("");
  const [usageLimit, setUsageLimit] = useState("");
  const [providerDiscountId, setProviderDiscountId] = useState("");
  return <section className="dashboard-section mt-7">
    <h2>رموز الخصم</h2>
    <p className="text-sm text-slate-600 dark:text-slate-300">تُستخدم الأكواد مرة واحدة لكل حساب وتخضع لحد الاستخدام المحدد.</p>
    <div className="mt-4 grid gap-3 md:grid-cols-6">
      <input value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="CODE" className="field-input" />
      <select value={promoType} onChange={(event) => setPromoType(event.target.value as typeof promoType)} aria-label="نوع الرمز" className="field-input">
        <option value="discount">خصم عند الدفع</option><option value="trial">أيام Pro إضافية</option>
      </select>
      {promoType === "discount"
        ? <input type="number" min="1" max="100" value={discount} onChange={(event) => setDiscount(Number(event.target.value))} aria-label="نسبة الخصم" className="field-input" />
        : <input type="number" min="1" max="3650" value={trialDays} onChange={(event) => setTrialDays(Number(event.target.value))} aria-label="أيام Pro" className="field-input" />}
      <input type="date" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} aria-label="تاريخ الانتهاء" className="field-input" />
      <input type="number" min="1" value={usageLimit} onChange={(event) => setUsageLimit(event.target.value)} placeholder="الحد الأقصى للاستخدام" className="field-input" />
      {promoType === "discount" && <input value={providerDiscountId} onChange={(event) => setProviderDiscountId(event.target.value)} placeholder="معرّف خصم مزود الدفع" className="field-input" />}
    </div>
    <button onClick={() => void perform({
      action: "create_promo",
      code,
      promoType,
      ...(promoType === "discount" ? { discountPercent: discount, providerDiscountId } : { trialDays }),
      expiresAt: expiresAt ? new Date(`${expiresAt}T23:59:59`).toISOString() : null,
      maxUses: usageLimit ? Number(usageLimit) : null,
    })} className="primary-button mt-3">إنشاء رمز</button>
    <div className="mt-5 overflow-x-auto"><table className="dashboard-table"><thead><tr><th>الرمز</th><th>المكافأة</th><th>الاستخدام</th><th>الانتهاء</th><th>الحالة</th><th></th></tr></thead>
      <tbody>{promos.map((promoCode) => <tr key={promoCode.id}><td>{promoCode.code}</td><td>{promoCode.promo_type === "trial" ? `${promoCode.trial_days} يوم Pro` : `${promoCode.discount_percent}% خصم`}</td><td>{promoCode.usage_count} / {promoCode.max_uses ?? promoCode.usage_limit ?? "∞"}</td><td>{promoCode.expires_at ? new Date(promoCode.expires_at).toLocaleDateString("ar-SA") : "—"}</td><td>{promoCode.is_active ? "نشط" : "متوقف"}</td><td><button className="secondary-button" onClick={() => void perform({ action: "toggle_promo", promoId: promoCode.id, banned: !promoCode.is_active })}>{promoCode.is_active ? "إيقاف" : "تفعيل"}</button></td></tr>)}</tbody>
    </table></div>
  </section>;
}

function IntegrationsPanel({ integrations, flags, perform }: { integrations: Record<string, unknown>; flags: Record<string, unknown>; perform: Action }) {
  const [values, setValues] = useState(integrations);
  const [featureFlags, setFeatureFlags] = useState(flags);
  return <section className="dashboard-section mt-7">
    <h2>المطور والتكاملات</h2><p className="text-sm text-slate-600 dark:text-slate-300">المعرّفات وإعدادات التكامل خاصة بلوحة التحكم ولا تُعرض للزوار.</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      {([
        ["googleAnalyticsId", "Google Analytics ID"],
        ["tiktokPixelId", "TikTok Pixel ID"],
        ["adsenseId", "AdSense Publisher ID"],
      ] as const).map(([key, label]) => <label key={key} className="field"><span>{label}</span><input className="field-input" value={text(values[key])} onChange={(event) => setValues({ ...values, [key]: event.target.value })} /></label>)}
    </div>
    <label className="field mt-4"><span>CSS إضافي</span><textarea className="field-input min-h-28 font-mono" value={text(values.customCss)} onChange={(event) => setValues({ ...values, customCss: event.target.value })} /></label>
    <label className="field mt-4"><span>نقاط Webhook (سطر لكل عنوان)</span><textarea className="field-input min-h-24 font-mono" value={text(values.webhookEndpoints)} onChange={(event) => setValues({ ...values, webhookEndpoints: event.target.value })} /></label>
    <div className="mt-5 grid gap-3 sm:grid-cols-2">
      {([
        ["aiSmartFill", "تفعيل التعبئة الذكية بالذكاء الاصطناعي"],
        ["maintenanceMode", "وضع الصيانة"],
      ] as const).map(([key, label]) => <label key={key} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700"><input type="checkbox" checked={Boolean(featureFlags[key])} onChange={(event) => setFeatureFlags({ ...featureFlags, [key]: event.target.checked })} />{label}</label>)}
    </div>
    <div className="mt-4 flex flex-wrap gap-3">
      <button onClick={() => void perform({ action: "update_setting", key: "integrations", value: values })} className="primary-button">حفظ التكاملات</button>
      <button onClick={() => void perform({ action: "update_setting", key: "feature_flags", value: featureFlags })} className="secondary-button">نشر مفاتيح المزايا</button>
    </div>
  </section>;
}

function TemplatePanel({ templates, perform }: { templates: AdminTemplate[]; perform: Action }) {
  return <section className="dashboard-section mt-7"><h2>القوالب الرائجة</h2><div className="mt-4 grid gap-4">
    {templates.map((template) => <TemplateEditor key={template.id} template={template} perform={perform} />)}
  </div></section>;
}

function TemplateEditor({ template, perform }: { template: AdminTemplate; perform: Action }) {
  const [labelAr, setLabelAr] = useState(template.label_ar);
  const [labelEn, setLabelEn] = useState(template.label_en);
  const [promptAr, setPromptAr] = useState(template.prompt_ar);
  const [promptEn, setPromptEn] = useState(template.prompt_en);
  return <article className="rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
    <div className="flex items-center justify-between"><strong>{template.category_key}</strong><span className="text-xs text-slate-600 dark:text-slate-300">{template.usage_count} استخدام</span></div>
    <div className="mt-3 grid gap-3 md:grid-cols-2">
      <input value={labelAr} onChange={(event) => setLabelAr(event.target.value)} className="field-input" aria-label="اسم القالب بالعربية" />
      <input value={labelEn} onChange={(event) => setLabelEn(event.target.value)} className="field-input" aria-label="Template label in English" />
      <textarea value={promptAr} onChange={(event) => setPromptAr(event.target.value)} className="field-input min-h-24" aria-label="تفاصيل القالب بالعربية" />
      <textarea value={promptEn} onChange={(event) => setPromptEn(event.target.value)} className="field-input min-h-24" aria-label="Template prompt in English" />
    </div>
    <button onClick={() => void perform({ action: "update_template", templateId: template.id, labelAr, labelEn, promptAr, promptEn })} className="primary-button mt-3">حفظ القالب</button>
  </article>;
}

function FeedbackPanel({ feedbacks, perform }: { feedbacks: AdminFeedback[]; perform: Action }) {
  const [busyId, setBusyId] = useState("");
  return <section className="dashboard-section mt-7">
    <h2>الملاحظات والاقتراحات</h2>
    <p className="text-sm text-slate-600 dark:text-slate-300">تظهر هنا آخر 200 ملاحظة، ولا تُعرض للمستخدمين الآخرين.</p>
    {feedbacks.length === 0 ? <p className="mt-4 text-sm text-slate-500">لا توجد ملاحظات حالياً.</p> : <div className="mt-4 grid gap-3">
      {feedbacks.map((feedback) => <article key={feedback.id} className="rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><strong dir="ltr" className="block text-start">{feedback.user_email}</strong><span className="mt-1 block text-xs text-slate-500">{feedback.category} · {new Date(feedback.created_at).toLocaleString("ar-SA")}</span></div>
          <select
            value={feedback.status}
            disabled={busyId === feedback.id}
            onChange={async (event) => {
              const status = event.target.value as AdminFeedback["status"];
              setBusyId(feedback.id);
              await perform({ action: "update_feedback_status", feedbackId: feedback.id, feedbackStatus: status });
              setBusyId("");
            }}
            className="field-input w-auto"
            aria-label="حالة الملاحظة"
          >
            <option value="new">جديدة</option><option value="in_progress">قيد المراجعة</option><option value="resolved">تمت المعالجة</option>
          </select>
        </div>
        <p className="mt-3 whitespace-pre-wrap break-words leading-7">{feedback.message}</p>
      </article>)}
    </div>}
  </section>;
}

function AnnouncementsPanel({ announcements, perform }: { announcements: AdminAnnouncement[]; perform: Action }) {
  const [editingId, setEditingId] = useState("");
  const [version, setVersion] = useState("");
  const [titleAr, setTitleAr] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [bodyAr, setBodyAr] = useState("");
  const [bodyEn, setBodyEn] = useState("");
  const [status, setStatus] = useState<AdminAnnouncement["status"]>("draft");
  const [showModal, setShowModal] = useState(false);
  const [busy, setBusy] = useState(false);

  function reset() {
    setEditingId("");
    setVersion("");
    setTitleAr("");
    setTitleEn("");
    setBodyAr("");
    setBodyEn("");
    setStatus("draft");
    setShowModal(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    await perform({
      action: "save_announcement",
      announcementId: editingId || undefined,
      version: version.trim(),
      titleAr: titleAr.trim(),
      titleEn: titleEn.trim(),
      bodyAr: bodyAr.trim(),
      bodyEn: bodyEn.trim(),
      announcementStatus: status,
      showModal,
    });
    setBusy(false);
    if (!editingId) reset();
  }

  return <section className="dashboard-section mt-7">
    <h2>إدارة «ما الجديد؟»</h2>
    <p className="text-sm text-slate-600 dark:text-slate-300">أنشئ إعلاناً ثنائي اللغة. تظهر النافذة المنبثقة مرة واحدة لكل مستخدم عند تفعيلها، بينما يبقى سجل الإعلانات المنشورة متاحاً دائماً.</p>
    <form onSubmit={(event) => void save(event)} className="mt-5 grid gap-3">
      <label className="field max-w-xs"><span>رقم النسخة (مثال v1.5)</span><input required pattern="v[0-9]+(\.[0-9]+){1,2}" maxLength={24} value={version} onChange={(event) => setVersion(event.target.value)} className="field-input" /></label>
      <div className="grid gap-4 md:grid-cols-2">
        <fieldset className="grid gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700"><legend className="px-2 font-bold">العربية</legend>
          <label className="field"><span>العنوان</span><input required maxLength={160} value={titleAr} onChange={(event) => setTitleAr(event.target.value)} className="field-input" /></label>
          <label className="field"><span>تفاصيل التحديث</span><textarea required maxLength={5000} value={bodyAr} onChange={(event) => setBodyAr(event.target.value)} className="field-input min-h-28" /></label>
        </fieldset>
        <fieldset className="grid gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700"><legend className="px-2 font-bold">English</legend>
          <label className="field"><span>Title</span><input required maxLength={160} value={titleEn} onChange={(event) => setTitleEn(event.target.value)} className="field-input" /></label>
          <label className="field"><span>Update details</span><textarea required maxLength={5000} value={bodyEn} onChange={(event) => setBodyEn(event.target.value)} className="field-input min-h-28" /></label>
        </fieldset>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2"><input type="checkbox" checked={showModal} onChange={(event) => setShowModal(event.target.checked)} />عرض نافذة مرة واحدة للتحديث المهم</label>
        <label className="flex items-center gap-2">الحالة
          <select value={status} onChange={(event) => setStatus(event.target.value as AdminAnnouncement["status"])} className="field-input w-auto">
            <option value="draft">مسودة</option><option value="published">منشور</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button disabled={busy} className="primary-button disabled:opacity-50">{busy ? "جارٍ الحفظ..." : editingId ? "حفظ التعديل" : "حفظ الإعلان"}</button>
        {editingId && <button type="button" onClick={reset} className="secondary-button">إلغاء التعديل</button>}
      </div>
    </form>
    <div className="mt-8 grid gap-3">
      {announcements.map((announcement) => <article key={announcement.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
        <div><strong>{announcement.version} · {announcement.title_ar}</strong><p className="mt-1 text-xs text-slate-500">{announcement.status === "published" ? "منشور" : "مسودة"}{announcement.show_modal ? " · نافذة منبثقة" : ""}</p></div>
        <button type="button" onClick={() => {
          setEditingId(announcement.id);
          setVersion(announcement.version);
          setTitleAr(announcement.title_ar);
          setTitleEn(announcement.title_en);
          setBodyAr(announcement.body_ar);
          setBodyEn(announcement.body_en);
          setStatus(announcement.status);
          setShowModal(announcement.show_modal);
        }} className="secondary-button">تعديل</button>
      </article>)}
    </div>
  </section>;
}

function Analytics({ profiles, documents }: { profiles: AdminProfile[]; documents: AdminDocument[] }) {
  const categories = useMemo(() => {
    const counts: Record<string, number> = {};
    documents.forEach((document) => { const key = document.doc_type ?? "unknown"; counts[key] = (counts[key] ?? 0) + 1; });
    return counts;
  }, [documents]);
  return <div className="mt-7 grid gap-4 sm:grid-cols-2">
    <Metric icon={<Users size={22} />} label="إجمالي التسجيلات" value={String(profiles.length)} />
    <Metric icon={<FileText size={22} />} label="إجمالي المستندات" value={String(documents.length)} />
    <section className="dashboard-section sm:col-span-2"><h2>أكثر أنواع المستندات استخداماً</h2><div className="grid gap-3 sm:grid-cols-3">
      {Object.entries(categories).map(([category, count]) => <article key={category} className="rounded-xl bg-slate-100 p-4 dark:bg-slate-800"><p className="text-sm text-slate-700 dark:text-slate-200">{category}</p><strong>{count}</strong></article>)}
    </div></section>
  </div>;
}

function AuditPanel({ logs }: { logs: AuditLog[] }) {
  return <section className="dashboard-section mt-7"><h2>سجل التدقيق</h2><div className="overflow-x-auto">
    <table className="dashboard-table">
      <thead><tr><th>الموظف / Actor</th><th>الدور / Role</th><th>الإجراء / Action</th><th>التفاصيل / Details</th><th>التاريخ / Date</th></tr></thead>
      <tbody>{logs.map((log) => {
        const target = record(log.target_info);
        const action = auditActionText(log.action, target);
        const createdAt = new Date(log.created_at);
        return <tr key={log.id}>
          <td><span dir="ltr" className="block text-start">{log.actor_email}</span></td>
          <td><span className="block">{auditRoleText(log.actor_role).ar}</span><span className="block text-xs text-slate-500 dark:text-slate-400">{auditRoleText(log.actor_role).en}</span></td>
          <td><span className="block">{action.ar}</span><span className="block text-xs text-slate-500 dark:text-slate-400">{action.en}</span></td>
          <td>
            <div className="grid gap-1">
              {Object.entries(target).length === 0
                ? <span>—</span>
                : Object.entries(target).map(([key, value]) => {
                    const label = auditTargetLabel(key);
                    const formattedValue = auditTargetValue(key, value);
                    return <p key={key} className="text-xs leading-relaxed">
                      <strong>{label.ar} / {label.en}:</strong>{" "}
                      <bdi>{formattedValue.ar === formattedValue.en
                        ? formattedValue.ar
                        : `${formattedValue.ar} / ${formattedValue.en}`}</bdi>
                    </p>;
                  })}
            </div>
          </td>
          <td><span className="block">{createdAt.toLocaleString("ar-SA")}</span><span dir="ltr" className="block text-xs text-slate-500 dark:text-slate-400">{createdAt.toLocaleString("en-US")}</span></td>
        </tr>;
      })}</tbody>
    </table>
  </div></section>;
}
