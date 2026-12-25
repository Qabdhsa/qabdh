"use client";

import { CalendarDays, CircleDollarSign, Clock3, Crown, Download, FileText, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DocumentPreview } from "@/components/DocumentPreview";
import { createDefaultDocument } from "@/lib/defaultDocument";
import { exportDocumentToPdf } from "@/lib/pdf";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type { DocumentData, Locale, PlanTier } from "@/types/document";

interface Profile {
  business_name: string;
  logo_url: string | null;
  iban: string | null;
  plan_tier: PlanTier;
  monthly_docs_count: number;
  usage_month: string;
  subscription_end_date: string | null;
}

interface DocumentRow {
  id: string;
  doc_type: "quotation" | "receipt" | "invoice";
  doc_number: string;
  client_data: Record<string, string>;
  items: Array<{ id?: string; description: string; quantity: number; unitPrice: number }>;
  subtotal: number;
  vat_amount: number;
  total: number;
  currency: DocumentData["currency"];
  status: "draft" | "sent" | "paid";
  created_at: string;
}

interface ClientRow {
  id: string;
  name: string;
  company: string;
  phone: string;
  email: string;
}

export function DashboardClient({ locale }: { locale: Locale }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [signedIn, setSignedIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [downloadData, setDownloadData] = useState<DocumentData | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [configured] = useState(isSupabaseConfigured);
  const [currentMonth, setCurrentMonth] = useState("");

  useEffect(() => {
    const monthTimer = setTimeout(
      () => setCurrentMonth(new Date().toISOString().slice(0, 7)),
      0,
    );
    async function load() {
      const supabase = createClient();
      if (!supabase) {
        setLoading(false);
        return;
      }
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) {
        setLoading(false);
        return;
      }
      setSignedIn(true);
      const [profileResult, docsResult, clientsResult] = await Promise.all([
        supabase.from("profiles")        .select("business_name, logo_url, iban, plan_tier, monthly_docs_count, usage_month, subscription_end_date").eq("id", auth.user.id).maybeSingle(),
        supabase.from("documents").select("*").eq("user_id", auth.user.id).order("created_at", { ascending: false }),
        supabase.from("clients").select("*").eq("user_id", auth.user.id).order("created_at", { ascending: false }),
      ]);
      setProfile(profileResult.data as Profile | null);
      setDocuments((docsResult.data ?? []) as DocumentRow[]);
      setClients((clientsResult.data ?? []) as ClientRow[]);
      setLoading(false);
    }
    load();
    return () => clearTimeout(monthTimer);
  }, []);

  useEffect(() => {
    if (!downloadData || !previewRef.current) return;
    const frame = requestAnimationFrame(async () => {
      if (previewRef.current) await exportDocumentToPdf(previewRef.current, downloadData, locale);
      setDownloadData(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [downloadData, locale]);

  async function markPaid(id: string) {
    const supabase = createClient();
    if (!supabase) return;
    const { error } = await supabase.from("documents").update({ status: "paid" }).eq("id", id);
    if (!error) setDocuments((current) => current.map((doc) => doc.id === id ? { ...doc, status: "paid" } : doc));
  }

  async function duplicate(id: string) {
    const supabase = createClient();
    if (!supabase) return;
    const source = documents.find((doc) => doc.id === id);
    if (!source) return;
    const { data, error } = await supabase.from("documents").insert({
      user_id: (await supabase.auth.getUser()).data.user?.id,
      doc_type: source.doc_type,
      doc_number: `${source.doc_number}-COPY`,
      client_data: source.client_data,
      items: source.items,
      subtotal: source.subtotal,
      vat_amount: source.vat_amount,
      total: source.total,
      currency: source.currency,
      status: "draft",
    }).select().single();
    if (!error && data) setDocuments((current) => [data as DocumentRow, ...current]);
  }

  function editDocument(row: DocumentRow) {
    const base = createDefaultDocument(locale);
    const document: DocumentData = {
      ...base,
      type: row.doc_type,
      number: row.doc_number,
      currency: row.currency,
      client: {
        ...base.client,
        name: row.client_data.name ?? "",
        company: row.client_data.company ?? "",
        phone: row.client_data.phone ?? "",
        email: row.client_data.email ?? "",
      },
      items: row.items.map((item, index) => ({
        id: item.id ?? `saved-${index}`,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      })),
    };
    localStorage.setItem("qabdh_document", JSON.stringify(document));
    window.location.assign(locale === "en" ? "/en/#builder" : "/#builder");
  }

  function downloadDocument(row: DocumentRow) {
    const base = createDefaultDocument(locale);
    setDownloadData({
      ...base,
      type: row.doc_type,
      number: row.doc_number,
      currency: row.currency,
      sender: {
        ...base.sender,
        name: profile?.business_name || base.sender.name,
        logo: profile?.logo_url || "",
        iban: profile?.iban || "",
      },
      client: {
        ...base.client,
        name: row.client_data.name ?? "",
        company: row.client_data.company ?? "",
        phone: row.client_data.phone ?? "",
        email: row.client_data.email ?? "",
      },
      items: row.items.map((item, index) => ({
        id: item.id ?? `saved-${index}`,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      })),
    });
  }

  function applyClient(row: ClientRow) {
    const base = createDefaultDocument(locale);
    localStorage.setItem("qabdh_document", JSON.stringify({
      ...base,
      client: { ...base.client, name: row.name, company: row.company, phone: row.phone, email: row.email },
    }));
    window.location.assign(locale === "en" ? "/en/#builder" : "/#builder");
  }

  const ar = locale === "ar";
  const totalQuoted = documents.reduce((sum, row) => sum + row.total, 0);
  const paid = documents.filter((row) => row.status === "paid").reduce((sum, row) => sum + row.total, 0);
  const pending = documents.filter((row) => row.status !== "paid").reduce((sum, row) => sum + row.total, 0);
  const cards = [
    { label: ar ? "إجمالي عروض الأسعار" : "Total quoted", value: `${totalQuoted.toFixed(2)} SAR`, icon: CircleDollarSign },
    { label: ar ? "الفواتير المدفوعة" : "Paid invoices", value: `${paid.toFixed(2)} SAR`, icon: FileText },
    { label: ar ? "المبالغ المعلقة" : "Pending amounts", value: `${pending.toFixed(2)} SAR`, icon: Clock3 },
    { label: ar ? "العملاء المحفوظون" : "Saved clients", value: String(clients.length), icon: Users },
  ];

  return (
    <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="section-eyebrow">{ar ? "مركز العمل" : "Workspace"}</p><h1 className="text-3xl font-black">{ar ? "لوحة التحكم" : "Dashboard"}</h1></div>
        <span className="rounded-full bg-emerald-100 px-4 py-2 text-sm font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{profile?.plan_tier === "pro" ? "PRO" : "FREE"}</span>
      </div>
      {profile && (
        <section className="subscription-card mt-7">
          <div>
            <p className="section-eyebrow">{ar ? "حالة الاشتراك" : "Subscription Status"}</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <span className={`subscription-badge ${profile.plan_tier === "pro" ? "pro" : ""}`}>
                {profile.plan_tier === "pro" ? <Crown size={17} /> : null}
                {ar
                  ? profile.plan_tier === "pro" ? "احترافي • PRO 👑" : "مجاني • FREE"
                  : profile.plan_tier === "pro" ? "PRO 👑" : "FREE"}
              </span>
              <strong className="text-sm">
                {profile.plan_tier === "pro"
                  ? ar ? "فواتير وعروض أسعار بلا حدود" : "Unlimited invoices and quotations"
                  : ar
                    ? `مستخدم ${profile.usage_month === currentMonth ? profile.monthly_docs_count : 0} من 3 فواتير مجانية هذا الشهر`
                    : `${profile.usage_month === currentMonth ? profile.monthly_docs_count : 0} of 3 free invoices used`}
              </strong>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {profile.subscription_end_date && (
              <span className="flex items-center gap-2 text-sm text-slate-500">
                <CalendarDays size={16} />
                {ar ? "ينتهي في" : "Renews"}: {new Date(profile.subscription_end_date).toLocaleDateString(ar ? "ar-SA" : "en-US")}
              </span>
            )}
            <a href={locale === "en" ? "/en/pricing" : "/pricing"} className="primary-button">
              {ar ? "ترقية / إدارة الباقة" : "Upgrade / Manage Plan"}
            </a>
          </div>
        </section>
      )}
      {!configured && <p className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">{ar ? "أضف متغيرات Supabase لربط السحابة." : "Add Supabase environment variables to enable cloud sync."}</p>}
      {loading ? (
        <p className="mt-10">{ar ? "جارٍ تحميل البيانات..." : "Loading..."}</p>
      ) : !signedIn ? (
        <section className="dashboard-section mt-8 text-center">
          <h2>{ar ? "سجّل الدخول لعرض مستنداتك" : "Sign in to view your documents"}</h2>
          <p className="mt-2 text-sm text-slate-500">{ar ? "يمكنك استخدام الرابط السحري من زر الدخول." : "Use the magic link from the sign-in button."}</p>
        </section>
      ) : (
        <>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{cards.map(({ label, value, icon: Icon }) => <article key={label} className="dashboard-card"><Icon className="text-emerald-600" size={22} /><p>{label}</p><strong>{value}</strong></article>)}</div>
          <section className="dashboard-section">
            <h2>{ar ? "المستندات المحفوظة" : "Saved documents"}</h2>
            {documents.length === 0 ? <p className="text-sm text-slate-500">{ar ? "لا توجد مستندات محفوظة بعد." : "No saved documents yet."}</p> : (
              <div className="overflow-x-auto"><table className="dashboard-table"><thead><tr><th>{ar ? "الرقم" : "Number"}</th><th>{ar ? "العميل" : "Client"}</th><th>{ar ? "الحالة" : "Status"}</th><th>{ar ? "الإجمالي" : "Total"}</th><th>{ar ? "الإجراءات" : "Actions"}</th></tr></thead><tbody>
                {documents.map((row) => <tr key={row.id}><td>{row.doc_number}</td><td>{row.client_data.name ?? "-"}</td><td><span className={row.status === "paid" ? "status-paid" : "status-pending"}>{row.status}</span></td><td>{row.total.toFixed(2)} {row.currency}</td><td className="flex gap-2"><button onClick={() => editDocument(row)}>{ar ? "تعديل" : "Edit"}</button><button onClick={() => duplicate(row.id)}>{ar ? "نسخ" : "Duplicate"}</button><button onClick={() => downloadDocument(row)}><Download size={15} /></button>{row.status !== "paid" && <button onClick={() => markPaid(row.id)}>{ar ? "مدفوعة" : "Mark paid"}</button>}</td></tr>)}
              </tbody></table></div>
            )}
          </section>
          <section className="dashboard-section">
            <h2>{ar ? "دليل العملاء" : "Address book"}</h2>
            {clients.length === 0 ? <p className="text-sm text-slate-500">{ar ? "لا يوجد عملاء محفوظون." : "No saved clients."}</p> : <div className="grid gap-3 sm:grid-cols-2">{clients.map((row) => <article key={row.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700"><strong>{row.name}</strong><p className="text-sm text-slate-500">{row.company}</p><button onClick={() => applyClient(row)} className="secondary-button mt-3">{ar ? "استخدام العميل" : "Use client"}</button></article>)}</div>}
          </section>
          <section className="dashboard-section">
            <h2>{ar ? "ملف المُرسِل" : "Sender profile"}</h2>
            <p className="text-sm text-slate-500">{profile?.business_name || (ar ? "لم يتم إعداد ملف المُرسِل بعد." : "No sender profile configured.")}</p>
            {profile?.iban && <p className="mt-2 text-sm">{profile.iban}</p>}
          </section>
          {downloadData && <div className="fixed -left-[10000px] top-0"><DocumentPreview ref={previewRef} data={downloadData} locale={locale} plan={profile?.plan_tier ?? "free"} /></div>}
        </>
      )}
    </main>
  );
}

