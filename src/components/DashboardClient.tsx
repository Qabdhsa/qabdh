"use client";

import { CalendarDays, CircleDollarSign, Clock3, Crown, Download, FileText, Plus, Trash2, Users } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { DocumentPreview } from "@/components/DocumentPreview";
import { ProUpgradeModal } from "@/components/ProUpgradeModal";
import { createDefaultDocument } from "@/lib/defaultDocument";
import { exportDocumentToPdf } from "@/lib/pdf";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type { CurrencyCode, DocumentData, Locale, PlanTier } from "@/types/document";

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

interface ExpenseRow {
  id: string;
  description: string;
  amount: number;
  currency: CurrencyCode;
  category: string;
  expense_date: string;
  created_at: string;
}

const currencyCodes: CurrencyCode[] = ["SAR", "AED", "KWD", "QAR", "BHD", "OMR", "USD"];

export function DashboardClient({ locale, freeMonthlyExports = 3, proPricing = { monthly: 29, yearly: 199 } }: { locale: Locale; freeMonthlyExports?: number; proPricing?: { monthly: number; yearly: number } }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [signedIn, setSignedIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [downloadData, setDownloadData] = useState<DocumentData | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [configured] = useState(isSupabaseConfigured);
  const [currentMonth, setCurrentMonth] = useState("");
  const [now, setNow] = useState(0);
  const [materialCost, setMaterialCost] = useState(0);
  const [softwareCost, setSoftwareCost] = useState(0);
  const [advertisingCost, setAdvertisingCost] = useState(0);
  const [laborHours, setLaborHours] = useState(0);
  const [hourlyRate, setHourlyRate] = useState(0);
  const [profitMargin, setProfitMargin] = useState(25);
  const [quoteCurrency, setQuoteCurrency] = useState<CurrencyCode>("SAR");
  const [expenseDescription, setExpenseDescription] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseCurrency, setExpenseCurrency] = useState<CurrencyCode>("SAR");
  const [expenseDate, setExpenseDate] = useState("");
  const [expenseError, setExpenseError] = useState("");

  useEffect(() => {
    const monthTimer = setTimeout(
      () => {
        const timestamp = Date.now();
        setCurrentMonth(new Date(timestamp).toISOString().slice(0, 7));
        setNow(timestamp);
      },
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
      const [profileResult, docsResult, clientsResult, expensesResult] = await Promise.all([
        supabase.from("profiles")        .select("business_name, logo_url, iban, plan_tier, monthly_docs_count, usage_month, subscription_end_date").eq("id", auth.user.id).maybeSingle(),
        supabase.from("documents").select("*").eq("user_id", auth.user.id).order("created_at", { ascending: false }),
        supabase.from("clients").select("*").eq("user_id", auth.user.id).order("created_at", { ascending: false }),
        supabase.from("expenses").select("*").eq("user_id", auth.user.id).order("expense_date", { ascending: false }),
      ]);
      setProfile(profileResult.data as Profile | null);
      setDocuments((docsResult.data ?? []) as DocumentRow[]);
      setClients((clientsResult.data ?? []) as ClientRow[]);
      if (expensesResult.error) {
        console.error("Could not load project expenses", expensesResult.error);
        setExpenseError(locale === "ar" ? "تعذر تحميل المصروفات. حدّث مخطط قاعدة البيانات ثم حاول مجدداً." : "Could not load expenses. Update the database schema and try again.");
      } else {
        setExpenses((expensesResult.data ?? []) as ExpenseRow[]);
      }
      setLoading(false);
    }
    load();
    return () => clearTimeout(monthTimer);
  }, [locale]);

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

  const projectCost = materialCost + softwareCost + advertisingCost + laborHours * hourlyRate;
  const quotePrice = profitMargin >= 100 || profitMargin < 0 ? 0 : projectCost / (1 - profitMargin / 100);
  const thisMonthExpenses = expenses.filter((expense) => expense.expense_date.slice(0, 7) === currentMonth);
  const monthlyAmounts = new Map<CurrencyCode, { paid: number; expense: number }>();
  for (const currency of currencyCodes) monthlyAmounts.set(currency, { paid: 0, expense: 0 });
  for (const document of documents) {
    if (document.status === "paid" && document.doc_type === "invoice" && document.created_at.slice(0, 7) === currentMonth) {
      const amounts = monthlyAmounts.get(document.currency);
      if (amounts) amounts.paid += Math.max(0, document.total - document.vat_amount);
    }
  }
  for (const expense of thisMonthExpenses) {
    const amounts = monthlyAmounts.get(expense.currency);
    if (amounts) amounts.expense += expense.amount;
  }

  function createQuotation() {
    const base = createDefaultDocument(locale);
    const amount = Number(quotePrice.toFixed(2));
    const quotation: DocumentData = {
      ...base,
      currency: quoteCurrency,
      items: [{
        id: "priced-project",
        description: ar ? "مشروع حسب التسعير التقديري" : "Project priced with Qabdh estimator",
        quantity: 1,
        unitPrice: amount,
      }],
      sender: {
        ...base.sender,
        name: profile?.business_name || base.sender.name,
        logo: profile?.logo_url || "",
        iban: profile?.iban || "",
      },
    };
    localStorage.setItem("qabdh_document", JSON.stringify(quotation));
    window.location.assign(locale === "en" ? "/en/#builder" : "/#builder");
  }

  async function addExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setExpenseError("");
    const amount = Number(expenseAmount);
    if (!expenseDescription.trim() || !Number.isFinite(amount) || amount <= 0 || !expenseDate) {
      setExpenseError(ar ? "أدخل وصفاً ومبلغاً وتاريخاً صحيحاً للمصروف." : "Enter a valid description, amount, and date.");
      return;
    }
    const supabase = createClient();
    const user = supabase ? (await supabase.auth.getUser()).data.user : null;
    if (!supabase || !user) {
      setExpenseError(ar ? "انتهت جلسة الدخول. سجّل الدخول مجدداً." : "Your session expired. Please sign in again.");
      return;
    }
    const { data, error } = await supabase.from("expenses").insert({
      user_id: user.id,
      description: expenseDescription.trim(),
      amount,
      currency: expenseCurrency,
      category: "other",
      expense_date: expenseDate,
    }).select().single();
    if (error) {
      console.error("Could not save project expense", error);
      setExpenseError(ar ? "تعذر حفظ المصروف. تأكد من تفعيل باقة Pro وتحديث قاعدة البيانات." : "Could not save expense. Verify Pro access and update the database schema.");
      return;
    }
    setExpenses((current) => [data as ExpenseRow, ...current]);
    setExpenseDescription("");
    setExpenseAmount("");
  }

  async function deleteExpense(id: string) {
    const supabase = createClient();
    if (!supabase) return;
    const { error } = await supabase.from("expenses").delete().eq("id", id);
    if (error) {
      console.error("Could not delete project expense", error);
      setExpenseError(ar ? "تعذر حذف المصروف." : "Could not delete expense.");
      return;
    }
    setExpenses((current) => current.filter((expense) => expense.id !== id));
  }

  const ar = locale === "ar";
  const totalQuoted = documents.reduce((sum, row) => sum + row.total, 0);
  const paid = documents.filter((row) => row.status === "paid").reduce((sum, row) => sum + row.total, 0);
  const pending = documents.filter((row) => row.status !== "paid").reduce((sum, row) => sum + row.total, 0);
  const hasPro = profile?.plan_tier === "pro" &&
    (!profile.subscription_end_date || new Date(profile.subscription_end_date).getTime() > now);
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
        <span className="rounded-full bg-emerald-100 px-4 py-2 text-sm font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{hasPro ? "PRO" : "FREE"}</span>
      </div>
      {profile && (
        <section className="subscription-card mt-7">
          <div>
            <p className="section-eyebrow">{ar ? "حالة الاشتراك" : "Subscription Status"}</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <span className={`subscription-badge ${hasPro ? "pro" : ""}`}>
                {hasPro ? <Crown size={17} /> : null}
                {ar
                  ? hasPro ? "احترافي • PRO 👑" : "مجاني • FREE"
                  : hasPro ? "PRO 👑" : "FREE"}
              </span>
              <strong className="text-sm">
                {hasPro
                  ? ar ? "فواتير وعروض أسعار بلا حدود" : "Unlimited invoices and quotations"
                  : ar
                    ? `مستخدم ${profile.usage_month === currentMonth ? profile.monthly_docs_count : 0} من ${freeMonthlyExports} فواتير مجانية هذا الشهر`
                    : `${profile.usage_month === currentMonth ? profile.monthly_docs_count : 0} of ${freeMonthlyExports} free invoices used`}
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
            <h2>{ar ? "حاسبة تسعير المشاريع" : "Project pricing calculator"}</h2>
            <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">{ar ? "أدخل التكاليف وهامش الربح المطلوب؛ تفاصيل التكلفة تبقى لك ولا تظهر في عرض السعر." : "Enter your costs and target margin. Cost details stay private and are not shown in the quote."}</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <label className="field"><span>{ar ? "الخامات" : "Materials"}</span><input type="number" min="0" value={materialCost} onChange={(event) => setMaterialCost(Math.max(0, Number(event.target.value)))} className="field-input" /></label>
              <label className="field"><span>{ar ? "البرامج" : "Software"}</span><input type="number" min="0" value={softwareCost} onChange={(event) => setSoftwareCost(Math.max(0, Number(event.target.value)))} className="field-input" /></label>
              <label className="field"><span>{ar ? "الإعلانات" : "Advertising"}</span><input type="number" min="0" value={advertisingCost} onChange={(event) => setAdvertisingCost(Math.max(0, Number(event.target.value)))} className="field-input" /></label>
              <label className="field"><span>{ar ? "ساعات العمل" : "Labor hours"}</span><input type="number" min="0" value={laborHours} onChange={(event) => setLaborHours(Math.max(0, Number(event.target.value)))} className="field-input" /></label>
              <label className="field"><span>{ar ? "سعر الساعة" : "Hourly rate"}</span><input type="number" min="0" value={hourlyRate} onChange={(event) => setHourlyRate(Math.max(0, Number(event.target.value)))} className="field-input" /></label>
              <label className="field"><span>{ar ? "هامش الربح (%)" : "Profit margin (%)"}</span><input type="number" min="0" max="99.9" step="0.1" value={profitMargin} onChange={(event) => setProfitMargin(Math.min(99.9, Math.max(0, Number(event.target.value))))} className="field-input" /></label>
              <label className="field"><span>{ar ? "العملة" : "Currency"}</span><select value={quoteCurrency} onChange={(event) => setQuoteCurrency(event.target.value as CurrencyCode)} className="field-input">{currencyCodes.map((currency) => <option key={currency}>{currency}</option>)}</select></label>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-emerald-50 p-4 dark:bg-emerald-950">
              <div><p className="text-sm font-bold text-emerald-950 dark:text-emerald-100">{ar ? "السعر المقترح للعميل" : "Recommended client quote"}</p><strong className="mt-1 block text-2xl text-emerald-800 dark:text-emerald-200">{quotePrice.toLocaleString(ar ? "ar-SA" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {quoteCurrency}</strong></div>
              <button onClick={createQuotation} disabled={projectCost <= 0 || profitMargin >= 100} className="primary-button">{ar ? "إنشاء عرض سعر بهذا المبلغ" : "Create quotation at this price"}</button>
            </div>
          </section>
          <section className="dashboard-section">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2>{ar ? "صافي الربح التشغيلي لهذا الشهر" : "Operating net profit this month"}</h2><p className="text-sm text-slate-600 dark:text-slate-300">{ar ? "الفواتير المدفوعة دون الضريبة ناقص المصروفات المسجلة." : "Paid invoices excluding tax, minus recorded expenses."}</p></div>
              {!hasPro && <button onClick={() => window.dispatchEvent(new CustomEvent("qabdh-open-pro"))} className="primary-button">{ar ? "افتح ميزات Pro" : "Unlock Pro"}</button>}
            </div>
            {hasPro ? <>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{currencyCodes.filter((currency) => (monthlyAmounts.get(currency)?.paid ?? 0) > 0 || (monthlyAmounts.get(currency)?.expense ?? 0) > 0).map((currency) => {
                const amounts = monthlyAmounts.get(currency)!;
                return <article key={currency} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700"><p className="text-sm font-bold">{currency}</p><strong className="mt-2 block">{(amounts.paid - amounts.expense).toLocaleString(ar ? "ar-SA" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong><p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{ar ? `مدفوع ${amounts.paid.toFixed(2)} − مصروف ${amounts.expense.toFixed(2)}` : `Paid ${amounts.paid.toFixed(2)} − expenses ${amounts.expense.toFixed(2)}`}</p></article>;
              })}</div>
              <form onSubmit={addExpense} className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <input required value={expenseDescription} onChange={(event) => setExpenseDescription(event.target.value)} placeholder={ar ? "وصف المصروف" : "Expense description"} className="field-input" />
                <input required type="number" min="0.01" step="0.01" value={expenseAmount} onChange={(event) => setExpenseAmount(event.target.value)} placeholder={ar ? "المبلغ" : "Amount"} className="field-input" />
                <select value={expenseCurrency} onChange={(event) => setExpenseCurrency(event.target.value as CurrencyCode)} className="field-input">{currencyCodes.map((currency) => <option key={currency}>{currency}</option>)}</select>
                <input required type="date" value={expenseDate} onChange={(event) => setExpenseDate(event.target.value)} className="field-input" aria-label={ar ? "تاريخ المصروف" : "Expense date"} />
                <button className="primary-button justify-center"><Plus size={17} />{ar ? "إضافة مصروف" : "Add expense"}</button>
              </form>
              {expenseError && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{expenseError}</p>}
              <div className="mt-4 overflow-x-auto"><table className="dashboard-table"><thead><tr><th>{ar ? "المصروف" : "Expense"}</th><th>{ar ? "التاريخ" : "Date"}</th><th>{ar ? "المبلغ" : "Amount"}</th><th></th></tr></thead><tbody>
                {thisMonthExpenses.map((expense) => <tr key={expense.id}><td>{expense.description}</td><td>{expense.expense_date}</td><td>{expense.amount.toFixed(2)} {expense.currency}</td><td><button onClick={() => void deleteExpense(expense.id)} aria-label={ar ? "حذف المصروف" : "Delete expense"} className="icon-button"><Trash2 size={16} /></button></td></tr>)}
              </tbody></table></div>
            </> : <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center dark:border-slate-600 dark:bg-slate-800"><p className="font-bold">{ar ? "تتبّع مصروفاتك وصافي ربحك مع Pro" : "Track expenses and net profit with Pro"}</p><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{ar ? "سجّل مصروفات نشاطك وشاهد صافي الربح الشهري في مكان واحد." : "Record business expenses and see your monthly net profit in one place."}</p></div>}
          </section>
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
          {downloadData && <div className="fixed -left-[10000px] top-0"><DocumentPreview ref={previewRef} data={downloadData} locale={locale} plan={hasPro ? "pro" : "free"} /></div>}
          <ProUpgradeModal locale={locale} pricing={proPricing} />
        </>
      )}
    </main>
  );
}

