"use client";

import { CalendarDays, CircleDollarSign, Clock3, Copy, Crown, Download, FileText, Gift, MessageCircle, Plus, Sparkles, Trash2, Users, Wallet, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { DocumentPreview } from "@/components/DocumentPreview";
import { ProUpgradeModal } from "@/components/ProUpgradeModal";
import { createDefaultDocument } from "@/lib/defaultDocument";
import { exportDocumentToPdf } from "@/lib/pdf";
import { hasActiveProSubscription } from "@/lib/subscriptions";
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
  last_seen_announcement_id: string | null;
  referral_code: string;
  wallet_balance: number;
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
  document_data?: DocumentData | null;
  source_document_id?: string | null;
  conversion_type?: "deposit_receipt" | "final_invoice" | null;
  created_at: string;
}

interface PaymentRow {
  id: string;
  user_id: string;
  document_id: string;
  payment_kind: "deposit" | "final";
  amount: number;
  currency: CurrencyCode;
  status: "pending" | "paid";
  due_date: string | null;
  paid_at: string | null;
  created_at: string;
}

interface Announcement {
  id: string;
  version: string;
  title_ar: string;
  title_en: string;
  body_ar: string;
  body_en: string;
  show_modal: boolean;
  published_at: string | null;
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

interface WalletTransactionRow {
  id: string;
  amount: number | string;
  type: "referral_reward" | "admin_credit" | "subscription_redemption" | "subscription_discount";
  description: string;
  created_at: string;
}

interface ReferralRow {
  id: string;
  status: "pending" | "rewarded";
  reward_amount: number | string;
  created_at: string;
}

interface PriceAdvice {
  estimatedHours: number;
  estimatedCosts: { materials: number; software: number; advertising: number; hourlyRate: number };
  tiers: { basic: number; standard: number; pro: number };
  hiddenCosts: string[];
  disclaimer: string;
}

const currencyCodes: CurrencyCode[] = ["SAR", "AED", "KWD", "QAR", "BHD", "OMR", "USD"];

function isPriceAdvice(value: unknown): value is PriceAdvice {
  if (typeof value !== "object" || value === null) return false;
  const result = value as Record<string, unknown>;
  const costs = result.estimatedCosts as Record<string, unknown> | null;
  const tiers = result.tiers as Record<string, unknown> | null;
  return typeof result.estimatedHours === "number" &&
    typeof result.disclaimer === "string" &&
    Array.isArray(result.hiddenCosts) &&
    result.hiddenCosts.every((item) => typeof item === "string") &&
    typeof costs === "object" && costs !== null &&
    ["materials", "software", "advertising", "hourlyRate"].every((key) => typeof costs[key] === "number") &&
    typeof tiers === "object" && tiers !== null &&
    ["basic", "standard", "pro"].every((key) => typeof tiers[key] === "number");
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export function DashboardClient({ locale, freeMonthlyExports = 3, proPricing = { monthly: 29, yearly: 199 } }: { locale: Locale; freeMonthlyExports?: number; proPricing?: { monthly: number; yearly: number } }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [announcementModal, setAnnouncementModal] = useState<Announcement | null>(null);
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
  const [workflowError, setWorkflowError] = useState("");
  const [busyAction, setBusyAction] = useState("");
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackCategory, setFeedbackCategory] = useState<"idea" | "bug" | "other">("idea");
  const [feedbackMessage, setFeedbackMessage] = useState("");
  const [feedbackStatus, setFeedbackStatus] = useState("");
  const [activeTab, setActiveTab] = useState<"overview" | "rewards" | "calculator" | "documents">("overview");
  const [walletTransactions, setWalletTransactions] = useState<WalletTransactionRow[]>([]);
  const [referrals, setReferrals] = useState<ReferralRow[]>([]);
  const [walletBusy, setWalletBusy] = useState(false);
  const [walletError, setWalletError] = useState("");
  const [walletStatus, setWalletStatus] = useState("");
  const walletRedemptionKey = useRef<string | null>(null);
  const [trialPromoCode, setTrialPromoCode] = useState("");
  const [trialPromoStatus, setTrialPromoStatus] = useState("");
  const [trialPromoBusy, setTrialPromoBusy] = useState(false);
  const [advisorBusy, setAdvisorBusy] = useState(false);
  const [advisorError, setAdvisorError] = useState("");
  const [advisorRecommendations, setAdvisorRecommendations] = useState<string[]>([]);
  const [pricingProject, setPricingProject] = useState("");
  const [pricingBusy, setPricingBusy] = useState(false);
  const [pricingError, setPricingError] = useState("");
  const [pricingAdvice, setPricingAdvice] = useState<PriceAdvice | null>(null);
  const [referralCopied, setReferralCopied] = useState(false);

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
      const { data: profileData, error: profileError } = await supabase
        .from("profiles")
        .select("business_name, logo_url, iban, plan_tier, monthly_docs_count, usage_month, subscription_end_date, last_seen_announcement_id, referral_code, wallet_balance")
        .eq("id", auth.user.id)
        .maybeSingle();
      if (profileError) console.error("Could not load dashboard profile", profileError);
      const loadedProfile = profileData as Profile | null;
      setProfile(loadedProfile ? { ...loadedProfile, wallet_balance: Number(loadedProfile.wallet_balance) } : null);
      const activePro = hasActiveProSubscription(loadedProfile);
      const [docsResult, clientsResult, announcementsResult, walletResult, referralResult] = await Promise.all([
        supabase.from("documents").select("*").eq("user_id", auth.user.id).order("created_at", { ascending: false }),
        supabase.from("clients").select("*").eq("user_id", auth.user.id).order("created_at", { ascending: false }),
        supabase.from("announcements").select("id,version,title_ar,title_en,body_ar,body_en,show_modal,published_at").eq("status", "published").order("published_at", { ascending: true }),
        supabase.from("wallet_transactions").select("id,amount,type,description,created_at").eq("user_id", auth.user.id).order("created_at", { ascending: false }).limit(50),
        supabase.from("referrals").select("id,status,reward_amount,created_at").eq("referrer_id", auth.user.id).order("created_at", { ascending: false }).limit(100),
      ]);
      setDocuments((docsResult.data ?? []) as DocumentRow[]);
      setClients((clientsResult.data ?? []) as ClientRow[]);
      if (walletResult.error) {
        console.error("Could not load wallet history", walletResult.error);
        setWalletError(locale === "ar" ? "تعذر تحميل رصيد المكافآت. حدّث مخطط قاعدة البيانات." : "Could not load rewards. Update the database schema.");
      } else {
        setWalletTransactions((walletResult.data ?? []) as WalletTransactionRow[]);
      }
      if (referralResult.error) {
        console.error("Could not load referral history", referralResult.error);
        setWalletError(locale === "ar" ? "تعذر تحميل سجل الإحالات." : "Could not load referrals.");
      } else {
        setReferrals((referralResult.data ?? []) as ReferralRow[]);
      }
      if (activePro) {
        const [expensesResult, paymentsResult] = await Promise.all([
          supabase.from("expenses").select("*").eq("user_id", auth.user.id).order("expense_date", { ascending: false }),
          supabase.from("document_payments").select("*").eq("user_id", auth.user.id).order("created_at", { ascending: true }),
        ]);
        if (expensesResult.error) {
          console.error("Could not load project expenses", expensesResult.error);
          setExpenseError(locale === "ar" ? "تعذر تحميل المصروفات. حدّث مخطط قاعدة البيانات ثم حاول مجدداً." : "Could not load expenses. Update the database schema and try again.");
        } else {
          setExpenses((expensesResult.data ?? []) as ExpenseRow[]);
        }
        if (paymentsResult.error) {
          console.error("Could not load payment schedules", paymentsResult.error);
          setWorkflowError(locale === "ar" ? "تعذر تحميل الدفعات. طبّق ترحيل قاعدة البيانات ثم أعد المحاولة." : "Could not load payment schedules. Apply the database migration and try again.");
        } else {
          setPayments((paymentsResult.data ?? []) as PaymentRow[]);
        }
      } else {
        setExpenses([]);
        setPayments([]);
      }
      if (announcementsResult.error) {
        console.error("Could not load announcements", announcementsResult.error);
      } else {
        const loadedAnnouncements = (announcementsResult.data ?? []) as Announcement[];
        setAnnouncements(loadedAnnouncements);
        const lastSeen = loadedProfile?.last_seen_announcement_id ?? null;
        const lastSeenIndex = loadedAnnouncements.findIndex((announcement) => announcement.id === lastSeen);
        const unread = lastSeenIndex >= 0
          ? loadedAnnouncements.slice(lastSeenIndex + 1)
          : loadedAnnouncements;
        const modalAnnouncement = unread.find((announcement) => announcement.show_modal);
        if (modalAnnouncement) setAnnouncementModal(modalAnnouncement);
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
    setWorkflowError("");
    const { error } = await supabase.from("documents").update({ status: "paid" }).eq("id", id);
    if (error) {
      console.error("Could not mark document as paid", error);
      setWorkflowError(locale === "ar" ? "تعذر تحديث حالة المستند." : "Could not update document status.");
      return;
    }
    setDocuments((current) => current.map((doc) => doc.id === id ? { ...doc, status: "paid" } : doc));
  }

  async function createPaymentSchedule(documentId: string) {
    if (!hasPro) {
      window.dispatchEvent(new CustomEvent("qabdh-open-pro"));
      return;
    }
    const supabase = createClient();
    if (!supabase) return;
    setWorkflowError("");
    setBusyAction(`schedule:${documentId}`);
    try {
      const { data, error } = await supabase.rpc("create_document_payment_schedule", { p_document_id: documentId });
      if (error) throw error;
      const rows = (data ?? []) as PaymentRow[];
      setPayments((current) => [...current.filter((payment) => payment.document_id !== documentId), ...rows]);
    } catch (error) {
      console.error("Could not create document payment schedule", error);
      setWorkflowError(locale === "ar" ? "تعذر تقسيم الدفعات. تأكد من تطبيق ترحيل قاعدة البيانات." : "Could not split payments. Verify the database migration is applied.");
    } finally {
      setBusyAction("");
    }
  }

  async function togglePayment(payment: PaymentRow) {
    if (!hasPro) {
      window.dispatchEvent(new CustomEvent("qabdh-open-pro"));
      return;
    }
    const supabase = createClient();
    if (!supabase) return;
    setWorkflowError("");
    setBusyAction(`payment:${payment.id}`);
    const status = payment.status === "paid" ? "pending" : "paid";
    const paidAt = status === "paid" ? new Date().toISOString() : null;
    try {
      const { data, error } = await supabase
        .from("document_payments")
        .update({ status, paid_at: paidAt })
        .eq("id", payment.id)
        .select("*")
        .single();
      if (error) throw error;
      setPayments((current) => current.map((row) => row.id === payment.id ? data as PaymentRow : row));
    } catch (error) {
      console.error("Could not update payment status", error);
      setWorkflowError(locale === "ar" ? "تعذر تحديث حالة الدفعة." : "Could not update payment status.");
    } finally {
      setBusyAction("");
    }
  }

  async function convertDocument(documentId: string, conversionType: "deposit_receipt" | "final_invoice") {
    if (!hasPro) {
      window.dispatchEvent(new CustomEvent("qabdh-open-pro"));
      return;
    }
    setWorkflowError("");
    const actionKey = `convert:${documentId}:${conversionType}`;
    setBusyAction(actionKey);
    try {
      const response = await fetch("/api/documents/convert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentId, conversionType, locale }),
      });
      const result = await response.json() as { documentId?: string; error?: string; code?: string };
      if (response.status === 403 && result.code === "pro_required") {
        window.dispatchEvent(new CustomEvent("qabdh-open-pro"));
        return;
      }
      if (!response.ok || !result.documentId) throw new Error(result.error ?? "Could not convert document");
      const supabase = createClient();
      if (!supabase) throw new Error("Supabase is not configured");
      const { data, error } = await supabase.from("documents").select("*").eq("id", result.documentId).single();
      if (error) throw error;
      setDocuments((current) => current.some((row) => row.id === data.id)
        ? current.map((row) => row.id === data.id ? data as DocumentRow : row)
        : [data as DocumentRow, ...current]);
    } catch (error) {
      console.error("Could not convert saved document", error);
      setWorkflowError(error instanceof Error ? error.message : (locale === "ar" ? "تعذر تحويل المستند." : "Could not convert document."));
    } finally {
      setBusyAction("");
    }
  }

  function openPaymentReminder(payment: PaymentRow) {
    if (!hasPro) {
      window.dispatchEvent(new CustomEvent("qabdh-open-pro"));
      return;
    }
    const document = documents.find((row) => row.id === payment.document_id);
    if (!document) return;
    const clientName = document.client_data.name ?? "";
    const businessName = profile?.business_name ?? (locale === "ar" ? "منشأتنا" : "our business");
    const amount = `${payment.amount.toFixed(2)} ${payment.currency}`;
    const message = locale === "ar"
      ? `مرحباً ${clientName}، نأمل أن تكون بخير. تذكير لطيف بالدفعة المتبقية بمبلغ ${amount} للمستند ${document.doc_number}. شاكرين لك تعاملك مع ${businessName}.`
      : `Hello ${clientName}, hope you are well. This is a friendly reminder for the pending ${amount} payment on document ${document.doc_number}. Thank you for working with ${businessName}.`;
    let phone = (document.client_data.phone ?? "").replace(/\D/g, "");
    if (phone.startsWith("00")) phone = phone.slice(2);
    if (phone.startsWith("0")) phone = `966${phone.slice(1)}`;
    else if (/^5\d{8}$/.test(phone)) phone = `966${phone}`;
    const url = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
      : `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function submitFeedback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedbackStatus("");
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: feedbackCategory, message: feedbackMessage }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not send feedback");
      setFeedbackMessage("");
      setFeedbackStatus(locale === "ar" ? "وصلتنا ملاحظتك، شكراً لك." : "Your feedback has been received. Thank you.");
      setFeedbackOpen(false);
    } catch (error) {
      setFeedbackStatus(error instanceof Error ? error.message : (locale === "ar" ? "تعذر إرسال الملاحظة." : "Could not send feedback."));
    }
  }

  async function dismissAnnouncement(announcement: Announcement) {
    setAnnouncementModal(null);
    const supabase = createClient();
    if (!supabase) return;
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) {
      setWorkflowError(locale === "ar" ? "انتهت جلسة الدخول، سجّل الدخول مجدداً." : "Your session expired. Please sign in again.");
      return;
    }
    const { data: updated, error } = await supabase
      .from("profiles")
      .update({ last_seen_announcement_id: announcement.id })
      .eq("id", auth.user.id)
      .select("id")
      .single();
    if (error || !updated) {
      console.error("Could not save announcement seen state", error);
      setWorkflowError(locale === "ar" ? "تعذر حفظ حالة مشاهدة الإعلان؛ قد يظهر مرة أخرى." : "Could not save the announcement state; it may appear again.");
      return;
    }
    setProfile((current) => current ? { ...current, last_seen_announcement_id: announcement.id } : current);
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
      document_data: source.document_data ?? null,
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
      ...(row.document_data ?? {}),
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
    const editQuery = `?edit=${encodeURIComponent(row.id)}`;
    window.location.assign(locale === "en" ? `/en/${editQuery}#builder` : `/${editQuery}#builder`);
  }

  function downloadDocument(row: DocumentRow) {
    const base = createDefaultDocument(locale);
    setDownloadData({
      ...base,
      ...(row.document_data ?? {}),
      type: row.doc_type,
      number: row.doc_number,
      currency: row.currency,
      sender: {
        ...base.sender,
        ...(row.document_data?.sender ?? {}),
        name: row.document_data?.sender?.name || profile?.business_name || base.sender.name,
        logo: profile?.logo_url || row.document_data?.sender.logo || "",
        iban: profile?.iban || row.document_data?.sender.iban || "",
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
  const collectedAmounts = new Map<CurrencyCode, number>();
  const documentById = new Map(documents.map((document) => [document.id, document]));
  for (const currency of currencyCodes) monthlyAmounts.set(currency, { paid: 0, expense: 0 });
  for (const currency of currencyCodes) collectedAmounts.set(currency, 0);
  const documentsWithPaymentSchedules = new Set(payments.map((payment) => payment.document_id));
  for (const document of documents) {
    if (
      document.status === "paid" &&
      !document.source_document_id &&
      !documentsWithPaymentSchedules.has(document.id)
    ) {
      const collected = collectedAmounts.get(document.currency);
      if (collected !== undefined) collectedAmounts.set(document.currency, collected + document.total);
      if (document.created_at.slice(0, 7) === currentMonth) {
        const amounts = monthlyAmounts.get(document.currency);
        if (amounts) amounts.paid += Math.max(0, document.total - document.vat_amount);
      }
    }
  }
  for (const payment of payments) {
    if (payment.status !== "paid") continue;
    const collected = collectedAmounts.get(payment.currency);
    if (collected !== undefined) collectedAmounts.set(payment.currency, collected + payment.amount);
    const paymentDate = payment.paid_at ?? payment.created_at;
    if (paymentDate.slice(0, 7) === currentMonth) {
      const paymentAmounts = monthlyAmounts.get(payment.currency);
      const sourceDocument = documentById.get(payment.document_id);
      const beforeTaxRatio = sourceDocument?.total
        ? Math.max(0, sourceDocument.total - sourceDocument.vat_amount) / sourceDocument.total
        : 1;
      if (paymentAmounts) paymentAmounts.paid += payment.amount * beforeTaxRatio;
    }
  }
  for (const expense of thisMonthExpenses) {
    const amounts = monthlyAmounts.get(expense.currency);
    if (amounts) amounts.expense += expense.amount;
  }

  function createQuotation() {
    if (!hasPro) {
      window.dispatchEvent(new CustomEvent("qabdh-open-pro"));
      return;
    }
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

  async function requestBusinessInsights() {
    setAdvisorBusy(true);
    setAdvisorError("");
    try {
      const response = await fetch("/api/ai-business-advisor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale }),
      });
      const result = await response.json() as { error?: string; recommendations?: unknown };
      if (response.status === 403) {
        window.dispatchEvent(new CustomEvent("qabdh-open-pro"));
        return;
      }
      if (!response.ok || !isStringArray(result.recommendations)) {
        throw new Error(result.error ?? "AI advisor unavailable");
      }
      setAdvisorRecommendations(result.recommendations);
    } catch (error) {
      console.error("Could not request AI business insights", error);
      setAdvisorError(locale === "ar" ? "تعذر إنشاء التوصيات حالياً. حاول لاحقاً." : "Could not generate insights right now. Try again later.");
    } finally {
      setAdvisorBusy(false);
    }
  }

  async function requestPricingAdvice() {
    if (!pricingProject.trim()) {
      setPricingError(locale === "ar" ? "اكتب وصفاً مختصراً للمشروع أولاً." : "Describe the project first.");
      return;
    }
    setPricingBusy(true);
    setPricingError("");
    setPricingAdvice(null);
    try {
      const response = await fetch("/api/ai-price-advice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: pricingProject, currency: quoteCurrency, locale }),
      });
      const result = await response.json() as unknown;
      if (response.status === 403) {
        window.dispatchEvent(new CustomEvent("qabdh-open-pro"));
        return;
      }
      if (!response.ok || !isPriceAdvice(result)) {
        const errorMessage = typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
          ? result.error
          : "AI pricing unavailable";
        throw new Error(errorMessage);
      }
      setPricingAdvice(result);
    } catch (error) {
      console.error("Could not request AI pricing advice", error);
      setPricingError(locale === "ar" ? "تعذر اقتراح السعر الآن. حاول مرة أخرى لاحقاً." : "Could not suggest pricing now. Please try again later.");
    } finally {
      setPricingBusy(false);
    }
  }

  function applySuggestedPrice(price: number) {
    if (!pricingAdvice || price <= 0) return;
    const { materials, software, advertising, hourlyRate: suggestedHourlyRate } = pricingAdvice.estimatedCosts;
    const estimatedCost = materials + software + advertising + pricingAdvice.estimatedHours * suggestedHourlyRate;
    const margin = price > estimatedCost
      ? Math.min(99.9, Math.max(0, (1 - estimatedCost / price) * 100))
      : 0;
    setMaterialCost(materials);
    setSoftwareCost(software);
    setAdvertisingCost(advertising);
    setLaborHours(pricingAdvice.estimatedHours);
    setHourlyRate(suggestedHourlyRate);
    setProfitMargin(Number(margin.toFixed(1)));
  }

  async function redeemWalletForPro() {
    if (walletBusy) return;
    setWalletBusy(true);
    setWalletError("");
    setWalletStatus("");
    walletRedemptionKey.current ??= window.crypto.randomUUID();
    try {
      const response = await fetch("/api/wallet/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey: walletRedemptionKey.current }),
      });
      const result = await response.json() as {
        error?: string;
        success?: boolean;
        walletBalance?: number;
        subscriptionEndDate?: string;
        alreadyProcessed?: boolean;
      };
      if (!response.ok || !result.success || typeof result.walletBalance !== "number" ||
        typeof result.subscriptionEndDate !== "string") {
        const message = result.error === "insufficient_balance"
          ? (locale === "ar" ? "رصيد المكافآت أقل من سعر الاشتراك الشهري." : "Your rewards balance is below the monthly Pro price.")
          : result.error === "wallet_credit_reserved"
            ? (locale === "ar" ? "رصيدك محجوز مؤقتاً لإتمام عملية دفع جارية." : "Your credit is temporarily reserved for a pending checkout.")
          : result.error === "lifetime_pro_active"
            ? (locale === "ar" ? "لديك اشتراك Pro مدى الحياة بالفعل." : "Your account already has lifetime Pro.")
            : (locale === "ar" ? "تعذر استبدال الرصيد. حاول مرة أخرى." : "Could not redeem rewards. Please try again.");
        throw new Error(message);
      }
      const walletBalance = result.walletBalance;
      const subscriptionEndDate = result.subscriptionEndDate;
      walletRedemptionKey.current = null;
      setProfile((current) => current ? {
        ...current,
        plan_tier: "pro",
        subscription_end_date: subscriptionEndDate,
        wallet_balance: walletBalance,
      } : current);
      setWalletStatus(locale === "ar" ? "تم تفعيل Pro وتمديد الاشتراك من تاريخ انتهائه الحالي." : "Pro activated and extended from your current expiry date.");
      window.setTimeout(() => window.location.reload(), 1200);
    } catch (error) {
      console.error("Wallet redemption failed", error);
      setWalletError(error instanceof Error ? error.message : (locale === "ar" ? "تعذر استبدال الرصيد." : "Could not redeem rewards."));
    } finally {
      setWalletBusy(false);
    }
  }

  async function redeemDashboardTrialCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTrialPromoBusy(true);
    setTrialPromoStatus("");
    try {
      const response = await fetch("/api/promo/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: trialPromoCode.trim().toUpperCase() }),
      });
      const result = await response.json() as { error?: string; trialDays?: number };
      if (!response.ok || !result.trialDays) {
        const message = result.error === "promo_already_redeemed"
          ? (locale === "ar" ? "سبق استخدام هذا الرمز على حسابك." : "This code has already been used on your account.")
          : result.error === "sign_in_required"
            ? (locale === "ar" ? "سجّل الدخول أولاً." : "Sign in first.")
            : (locale === "ar" ? "الرمز غير صالح أو ليس رمز أيام تجربة." : "Invalid code or this is not a trial-days code.");
        throw new Error(message);
      }
      setTrialPromoStatus(locale === "ar" ? `تم تفعيل Pro لمدة ${result.trialDays} يوم.` : `Pro activated for ${result.trialDays} days.`);
      window.setTimeout(() => window.location.reload(), 1000);
    } catch (error) {
      setTrialPromoStatus(error instanceof Error ? error.message : (locale === "ar" ? "تعذر استرداد الرمز." : "Could not redeem code."));
    } finally {
      setTrialPromoBusy(false);
    }
  }

  async function copyReferralLink() {
    if (!profile?.referral_code) return;
    try {
      await navigator.clipboard.writeText(`https://qabdh.site/?ref=${encodeURIComponent(profile.referral_code)}`);
      setReferralCopied(true);
      window.setTimeout(() => setReferralCopied(false), 2000);
    } catch (error) {
      console.error("Could not copy referral link", error);
      setWalletError(locale === "ar" ? "تعذر نسخ الرابط. انسخه يدوياً." : "Could not copy the link. Copy it manually.");
    }
  }

  const ar = locale === "ar";
  const totalQuoted = documents
    .filter((row) => row.doc_type === "quotation" && !row.source_document_id)
    .reduce((sum, row) => sum + row.total, 0);
  const pendingPaymentsByDocument = new Map<string, number>();
  for (const payment of payments) {
    if (payment.status !== "paid") {
      pendingPaymentsByDocument.set(
        payment.document_id,
        (pendingPaymentsByDocument.get(payment.document_id) ?? 0) + payment.amount,
      );
    }
  }
  const pending = documents.reduce((sum, row) => {
    if (row.source_document_id) return sum;
    if (documentsWithPaymentSchedules.has(row.id)) {
      return sum + (pendingPaymentsByDocument.get(row.id) ?? 0);
    }
    return row.status === "paid" ? sum : sum + row.total;
  }, 0);
  const collectedSummary = currencyCodes
    .filter((currency) => (collectedAmounts.get(currency) ?? 0) > 0)
    .map((currency) => `${(collectedAmounts.get(currency) ?? 0).toLocaleString(ar ? "ar-SA" : "en-US", { maximumFractionDigits: 2 })} ${currency}`)
    .join(" · ") || `0.00 ${currencyCodes.includes("SAR") ? "SAR" : ""}`;
  const hasPro = now > 0 && hasActiveProSubscription(profile, now);
  const cards = [
    { label: ar ? "إجمالي عروض الأسعار" : "Total quoted", value: `${totalQuoted.toFixed(2)} SAR`, icon: CircleDollarSign },
    ...(hasPro ? [{ label: ar ? "إجمالي المبالغ المحصّلة" : "Collected revenue", value: collectedSummary, icon: FileText }] : []),
    { label: ar ? "المبالغ المعلقة" : "Pending amounts", value: `${pending.toFixed(2)} SAR`, icon: Clock3 },
    { label: ar ? "العملاء المحفوظون" : "Saved clients", value: String(clients.length), icon: Users },
  ];

  return (
    <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="section-eyebrow">{ar ? "مركز العمل" : "Workspace"}</p><h1 className="text-3xl font-black">{ar ? "لوحة التحكم" : "Dashboard"}</h1></div>
        <div className="flex flex-wrap items-center gap-2">
          {signedIn && <button onClick={() => setActiveTab("overview")} className="secondary-button">{ar ? "ما الجديد؟" : "What's new?"}</button>}
          {signedIn && <button onClick={() => { setFeedbackStatus(""); setFeedbackOpen(true); }} className="secondary-button"><MessageCircle size={16} />{ar ? "اقتراحات وملاحظات" : "Feedback"}</button>}
          <span className="rounded-full bg-emerald-100 px-4 py-2 text-sm font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{hasPro ? "PRO" : "FREE"}</span>
        </div>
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
          <p className="mt-2 text-sm text-slate-500">{ar ? "سجّل الدخول ببريدك الإلكتروني وكلمة المرور." : "Sign in with your email and password."}</p>
        </section>
      ) : (
        <>
          {workflowError && <p role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">{workflowError}</p>}
          {feedbackStatus && <p role="status" className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">{feedbackStatus}</p>}
          <nav className="mt-8 flex flex-wrap gap-2" role="tablist" aria-label={ar ? "أقسام لوحة التحكم" : "Dashboard sections"}>
            {([
              ["overview", ar ? "النظرة العامة والمستشار الذكي" : "Overview & AI advisor"],
              ["rewards", ar ? "رصيد المكافآت والإحالات" : "Rewards & referrals"],
              ["calculator", ar ? "حاسبة التسعير والمصروفات" : "Pricing & expenses"],
              ["documents", ar ? "المستندات والعملاء" : "Documents & clients"],
            ] as const).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={activeTab === id} onClick={() => setActiveTab(id)}
                className={`rounded-xl px-4 py-2 text-sm font-bold ${activeTab === id ? "bg-emerald-700 text-white" : "border border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"}`}>
                {label}
              </button>
            ))}
          </nav>
          <div hidden={activeTab !== "overview"} className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{cards.map(({ label, value, icon: Icon }) => <article key={label} className="dashboard-card"><Icon className="text-emerald-600" size={22} /><p>{label}</p><strong>{value}</strong></article>)}</div>
          <section hidden={activeTab !== "overview"} className="dashboard-section">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div><h2>{ar ? "مستشار قَـبْـض الذكي" : "Qabdh AI Business Advisor"}</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{ar ? "ثلاث توصيات عملية مبنية على إجماليات نشاطك فقط، دون إرسال أسماء العملاء أو بيانات المستندات." : "Three practical suggestions based only on business totals. No client names or document details are sent."}</p></div>
              {hasPro ? <button onClick={() => void requestBusinessInsights()} disabled={advisorBusy} className="primary-button disabled:opacity-60"><Sparkles size={16} />{advisorBusy ? (ar ? "جارٍ التحليل..." : "Analyzing...") : (ar ? "إنشاء التوصيات" : "Generate insights")}</button> : <button onClick={() => window.dispatchEvent(new CustomEvent("qabdh-open-pro"))} className="primary-button">{ar ? "ميزة Pro" : "Pro feature"}</button>}
            </div>
            {!hasPro && <p className="mt-3 text-sm text-slate-500">{ar ? "المستشار الذكي متاح للمشتركين في Pro." : "AI Business Insights is available with Pro."}</p>}
            {advisorError && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{advisorError}</p>}
            {advisorRecommendations.length > 0 && <ol className="mt-4 grid gap-3 md:grid-cols-3">{advisorRecommendations.map((item, index) => <li key={`${index}-${item}`} className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-sm leading-7 dark:border-emerald-900 dark:bg-emerald-950/30"><span className="me-2 font-black text-emerald-700">{index + 1}.</span>{item}</li>)}</ol>}
          </section>
          <section hidden={activeTab !== "rewards"} className="dashboard-section">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div><p className="section-eyebrow">{ar ? "رصيد مكافآت قَـبْـض" : "Qabdh Rewards Credit"}</p><h2 className="mt-1 flex items-center gap-2"><Wallet className="text-emerald-600" />{Number(profile?.wallet_balance ?? 0).toFixed(2)} {ar ? "ر.س" : "SAR"}</h2></div>
              {profile?.plan_tier === "pro" && !profile.subscription_end_date
                ? <span className="rounded-full bg-emerald-100 px-3 py-1 text-sm font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{ar ? "اشتراك Pro مدى الحياة" : "Lifetime Pro"}</span>
                : <button onClick={() => void redeemWalletForPro()} disabled={walletBusy || Number(profile?.wallet_balance ?? 0) < proPricing.monthly} className="primary-button disabled:opacity-50">{walletBusy ? (ar ? "جارٍ الاستبدال..." : "Redeeming...") : (hasPro ? (ar ? `تمديد Pro مقابل ${proPricing.monthly} ر.س` : `Extend Pro · ${proPricing.monthly} SAR`) : (ar ? `تفعيل Pro مقابل ${proPricing.monthly} ر.س` : `Redeem for Pro · ${proPricing.monthly} SAR`))}</button>}
            </div>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{ar ? "الرصيد يُستخدم داخل قَـبْـض لتجديد أو ترقية Pro فقط؛ لا يُسحب نقداً ولا يُحوّل بين الحسابات." : "Credit is only for Pro upgrades or renewals inside Qabdh. It is not cash-withdrawable or transferable."}</p>
            {walletError && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{walletError}</p>}
            {walletStatus && <p role="status" className="mt-3 text-sm text-emerald-700 dark:text-emerald-300">{walletStatus}</p>}
            <div className="mt-5 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <h3 className="font-bold">{ar ? "دعوة الأصدقاء" : "Invite friends"}</h3>
              <p className="mt-1 text-sm text-slate-500">{ar ? "تحصل على رصيد المكافأة مرة واحدة بعد أول دفعة Pro فعلية ومؤكدة من صديقك." : "Earn the referral credit once after your friend’s first confirmed paid Pro subscription."}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <code dir="ltr" className="max-w-full break-all rounded-lg bg-slate-100 px-3 py-2 text-sm dark:bg-slate-800">{profile?.referral_code ? `https://qabdh.site/?ref=${profile.referral_code}` : "—"}</code>
                <button onClick={() => void copyReferralLink()} disabled={!profile?.referral_code} className="secondary-button"><Copy size={15} />{referralCopied ? (ar ? "تم النسخ" : "Copied") : (ar ? "نسخ الرابط" : "Copy link")}</button>
              </div>
              <p className="mt-3 text-sm text-slate-600 dark:text-slate-300"><Gift size={15} className="me-1 inline" />{ar ? `${referrals.length} إحالة · ${referrals.filter((row) => row.status === "rewarded").length} مكتملة` : `${referrals.length} referrals · ${referrals.filter((row) => row.status === "rewarded").length} rewarded`}</p>
            </div>
            <form onSubmit={redeemDashboardTrialCode} className="mt-5 flex flex-wrap gap-2">
              <input value={trialPromoCode} onChange={(event) => setTrialPromoCode(event.target.value.toUpperCase())} placeholder={ar ? "رمز أيام Pro التجريبية" : "Pro trial-days code"} className="field-input max-w-xs" />
              <button disabled={trialPromoBusy || !trialPromoCode.trim()} className="secondary-button disabled:opacity-50">{trialPromoBusy ? "…" : ar ? "استرداد الرمز" : "Redeem code"}</button>
              {trialPromoStatus && <p role="status" className="self-center text-sm">{trialPromoStatus}</p>}
            </form>
            <div className="mt-6 overflow-x-auto"><h3 className="mb-2 font-bold">{ar ? "سجل الرصيد" : "Credit history"}</h3>
              {walletTransactions.length === 0 ? <p className="text-sm text-slate-500">{ar ? "لا توجد معاملات بعد." : "No wallet transactions yet."}</p> : <table className="dashboard-table"><thead><tr><th>{ar ? "النوع" : "Type"}</th><th>{ar ? "التفاصيل" : "Details"}</th><th>{ar ? "المبلغ" : "Amount"}</th><th>{ar ? "التاريخ" : "Date"}</th></tr></thead><tbody>
                {walletTransactions.map((transaction) => <tr key={transaction.id}><td>{transaction.type === "referral_reward" ? (ar ? "مكافأة إحالة" : "Referral reward") : transaction.type === "subscription_redemption" ? (ar ? "استبدال Pro" : "Pro redemption") : transaction.type === "subscription_discount" ? (ar ? "خصم اشتراك Pro" : "Pro checkout discount") : (ar ? "تعديل إداري" : "Admin adjustment")}</td><td>{transaction.description}</td><td className={Number(transaction.amount) > 0 ? "text-emerald-700" : "text-slate-700"}>{Number(transaction.amount) > 0 ? "+" : ""}{Number(transaction.amount).toFixed(2)} SAR</td><td>{new Date(transaction.created_at).toLocaleDateString(ar ? "ar-SA" : "en-US")}</td></tr>)}
              </tbody></table>}
            </div>
          </section>
          <section hidden={activeTab !== "calculator"} className="dashboard-section">
            <h2>{ar ? "حاسبة تسعير المشاريع" : "Project pricing calculator"}</h2>
            {hasPro ? <>
              <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">{ar ? "أدخل التكاليف وهامش الربح المطلوب؛ تفاصيل التكلفة تبقى لك ولا تظهر في عرض السعر." : "Enter your costs and target margin. Cost details stay private and are not shown in the quote."}</p>
              <div className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900 dark:bg-emerald-950/30">
                <label className="field"><span>{ar ? "وصف المشروع لمستشار التسعير" : "Project description for AI pricing"}</span><textarea value={pricingProject} onChange={(event) => setPricingProject(event.target.value)} maxLength={1200} className="field-input min-h-20" placeholder={ar ? "مثال: تصميم متجر إلكتروني مع تصوير المنتجات..." : "e.g. Ecommerce site design with product photography..."} /></label>
                <button type="button" onClick={() => void requestPricingAdvice()} disabled={pricingBusy} className="secondary-button mt-3 disabled:opacity-60"><Sparkles size={16} />{pricingBusy ? (ar ? "جارٍ تقدير السعر..." : "Estimating...") : (ar ? "اقتراح التكاليف والسعر بالذكاء الاصطناعي ✨" : "Suggest costs and price with AI ✨")}</button>
                {pricingError && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{pricingError}</p>}
                {pricingAdvice && <div className="mt-4">
                  <p className="text-sm font-bold">{ar ? `ساعات تقديرية: ${pricingAdvice.estimatedHours}` : `Estimated hours: ${pricingAdvice.estimatedHours}`}</p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-3">
                    {(["basic", "standard", "pro"] as const).map((tier) => <button key={tier} type="button" onClick={() => applySuggestedPrice(pricingAdvice.tiers[tier])} className="rounded-xl border border-emerald-200 bg-white p-3 text-start hover:border-emerald-500 dark:border-emerald-900 dark:bg-slate-900">
                      <span className="block text-xs font-bold uppercase text-slate-500">{tier}</span>
                      <strong className="mt-1 block">{pricingAdvice.tiers[tier].toLocaleString(ar ? "ar-SA" : "en-US", { maximumFractionDigits: 2 })} {quoteCurrency}</strong>
                      <span className="mt-2 block text-xs text-emerald-700 dark:text-emerald-300">{ar ? "استخدام هذا السعر" : "Apply this price"}</span>
                    </button>)}
                  </div>
                  <p className="mt-3 text-xs text-slate-600 dark:text-slate-300">{pricingAdvice.disclaimer}</p>
                  <p className="mt-2 text-xs font-bold">{ar ? "تكاليف خفية محتملة:" : "Potential hidden costs:"}</p>
                  <ul className="mt-1 list-inside list-disc text-xs text-slate-600 dark:text-slate-300">{pricingAdvice.hiddenCosts.map((item) => <li key={item}>{item}</li>)}</ul>
                </div>}
              </div>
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
            </> : <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center dark:border-slate-600 dark:bg-slate-800">
              <p className="font-bold">{ar ? "حاسبة التسعير من مزايا Pro" : "Project pricing is a Pro feature"}</p>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{ar ? "احسب تكاليفك وهامش الربح، ثم أنشئ عرض السعر مباشرة." : "Calculate costs and profit margin, then create a quotation directly."}</p>
              <button onClick={() => window.dispatchEvent(new CustomEvent("qabdh-open-pro"))} className="primary-button mt-4">{ar ? "استكشف Pro" : "Explore Pro"}</button>
            </div>}
          </section>
          <section hidden={activeTab !== "calculator"} className="dashboard-section">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2>{ar ? "صافي الربح التشغيلي لهذا الشهر" : "Operating net profit this month"}</h2><p className="text-sm text-slate-600 dark:text-slate-300">{ar ? "المبالغ المحصّلة دون الضريبة ناقص المصروفات المسجلة." : "Collected amounts excluding tax, minus recorded expenses."}</p></div>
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
          <section hidden={activeTab !== "documents"} className="dashboard-section">
            <h2>{ar ? "المستندات المحفوظة" : "Saved documents"}</h2>
            {documents.length === 0 ? <p className="text-sm text-slate-500">{ar ? "لا توجد مستندات محفوظة بعد." : "No saved documents yet."}</p> : (
              <div className="overflow-x-auto"><table className="dashboard-table"><thead><tr><th>{ar ? "الرقم" : "Number"}</th><th>{ar ? "العميل" : "Client"}</th><th>{ar ? "الحالة" : "Status"}</th><th>{ar ? "الإجمالي" : "Total"}</th><th>{ar ? "الإجراءات" : "Actions"}</th></tr></thead><tbody>
                {documents.map((row) => {
                  const schedule = payments.filter((payment) => payment.document_id === row.id);
                  const hasDepositPaid = schedule.some((payment) => payment.payment_kind === "deposit" && payment.status === "paid");
                  const hasReceipt = documents.some((document) => document.source_document_id === row.id && document.conversion_type === "deposit_receipt");
                  const hasFinalInvoice = documents.some((document) => document.source_document_id === row.id && document.conversion_type === "final_invoice");
                  const canConvert = !row.source_document_id && (row.doc_type === "quotation" || row.doc_type === "invoice");
                  return <tr key={row.id}>
                    <td>{row.doc_number}{row.source_document_id && <span className="mt-1 block text-xs text-slate-500">{ar ? "محوّل من مستند آخر" : "Converted from another document"}</span>}</td>
                    <td>{row.client_data.name ?? "-"}</td>
                    <td><span className={row.status === "paid" ? "status-paid" : "status-pending"}>{row.status}</span></td>
                    <td>{row.total.toFixed(2)} {row.currency}</td>
                    <td><div className="flex min-w-64 flex-wrap gap-2">
                      <button onClick={() => editDocument(row)}>{ar ? "تعديل" : "Edit"}</button>
                      <button onClick={() => duplicate(row.id)}>{ar ? "نسخ" : "Duplicate"}</button>
                      <button onClick={() => downloadDocument(row)} aria-label={ar ? "تحميل PDF" : "Download PDF"}><Download size={15} /></button>
                      {row.status !== "paid" && schedule.length === 0 && !row.source_document_id && <button onClick={() => void markPaid(row.id)}>{ar ? "مدفوعة" : "Mark paid"}</button>}
                      {hasPro && canConvert && row.status !== "paid" && schedule.length === 0 && <button disabled={Boolean(busyAction)} onClick={() => void createPaymentSchedule(row.id)} className="secondary-button disabled:opacity-50">{busyAction === `schedule:${row.id}` ? (ar ? "جارٍ التقسيم..." : "Splitting...") : (ar ? "تقسيم 50/50" : "Split 50/50")}</button>}
                      {hasPro && canConvert && hasDepositPaid && !hasReceipt && <button disabled={Boolean(busyAction)} onClick={() => void convertDocument(row.id, "deposit_receipt")} className="secondary-button disabled:opacity-50">{ar ? "إنشاء إيصال عربون" : "Create deposit receipt"}</button>}
                      {hasPro && canConvert && row.doc_type === "quotation" && !hasFinalInvoice && <button disabled={Boolean(busyAction)} onClick={() => void convertDocument(row.id, "final_invoice")} className="secondary-button disabled:opacity-50">{ar ? "إنشاء فاتورة نهائية" : "Create final invoice"}</button>}
                    </div></td>
                  </tr>;
                })}
              </tbody></table></div>
            )}
          </section>
          <section hidden={activeTab !== "documents"} className="dashboard-section">
            <h2>{ar ? "الدفعات" : "Payments"}</h2>
            {!hasPro ? <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center dark:border-slate-600 dark:bg-slate-800">
              <p className="font-bold">{ar ? "تقسيم الدفعات وتتبعها من مزايا Pro" : "Payment schedules are a Pro feature"}</p>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{ar ? "تابع العربون والدفعة المتبقية، وحدّث حالة الدفع، وأنشئ الإيصالات والفواتير المرتبطة." : "Track deposits and balances, update payment status, and create linked receipts and invoices."}</p>
              <button onClick={() => window.dispatchEvent(new CustomEvent("qabdh-open-pro"))} className="primary-button mt-4">{ar ? "استكشف Pro" : "Explore Pro"}</button>
            </div> : payments.length === 0 ? <p className="text-sm text-slate-500">{ar ? "قسّم دفعات عرض سعر أو فاتورة لبدء تتبع العربون والمبلغ المتبقي." : "Split a quotation or invoice to track the deposit and remaining payment."}</p> : (
              <div className="overflow-x-auto"><table className="dashboard-table"><thead><tr><th>{ar ? "المستند" : "Document"}</th><th>{ar ? "الدفعة" : "Installment"}</th><th>{ar ? "المبلغ" : "Amount"}</th><th>{ar ? "الحالة" : "Status"}</th><th>{ar ? "الإجراء" : "Action"}</th></tr></thead><tbody>
                {payments.map((payment) => {
                  const document = documents.find((row) => row.id === payment.document_id);
                  const pendingForDocument = payments.filter((row) => row.document_id === payment.document_id && row.status === "pending").reduce((sum, row) => sum + row.amount, 0);
                  return <tr key={payment.id}>
                    <td>{document?.doc_number ?? "—"}</td>
                    <td>{payment.payment_kind === "deposit" ? (ar ? "عربون" : "Deposit") : (ar ? "دفعة متبقية" : "Final payment")}</td>
                    <td>{payment.amount.toFixed(2)} {payment.currency}</td>
                    <td><span className={payment.status === "paid" ? "status-paid" : "status-pending"}>{payment.status === "paid" ? (ar ? "مدفوعة" : "Paid") : (ar ? "مستحقة" : "Pending")}</span></td>
                    <td><div className="flex flex-wrap gap-2">
                      <button disabled={Boolean(busyAction)} onClick={() => void togglePayment(payment)} className="secondary-button disabled:opacity-50">
                        {busyAction === `payment:${payment.id}` ? (ar ? "جارٍ التحديث..." : "Updating...") : payment.status === "paid" ? (ar ? "إلغاء الدفع" : "Undo paid") : (ar ? "تسجيل كمدفوعة" : "Mark paid")}
                      </button>
                      {payment.status === "pending" && <button onClick={() => openPaymentReminder({ ...payment, amount: pendingForDocument || payment.amount })} className="secondary-button"><MessageCircle size={15} />{ar ? "تذكير واتساب" : "WhatsApp reminder"}</button>}
                    </div></td>
                  </tr>;
                })}
              </tbody></table></div>
            )}
          </section>
          <section id="whats-new" hidden={activeTab !== "overview"} className="dashboard-section scroll-mt-24">
            <h2>{ar ? "ما الجديد؟" : "What's new?"}</h2>
            {announcements.length === 0 ? <p className="text-sm text-slate-500">{ar ? "لا توجد تحديثات منشورة حالياً." : "No updates have been published yet."}</p> : <div className="grid gap-3">
              {[...announcements].reverse().map((announcement) => (
                <article key={announcement.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-bold">{ar ? announcement.title_ar : announcement.title_en}</h3>
                    <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{announcement.version}</span>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-600 dark:text-slate-300">{ar ? announcement.body_ar : announcement.body_en}</p>
                  {announcement.published_at && <time className="mt-2 block text-xs text-slate-500">{new Date(announcement.published_at).toLocaleDateString(ar ? "ar-SA" : "en-US")}</time>}
                </article>
              ))}
            </div>}
          </section>
          <section hidden={activeTab !== "documents"} className="dashboard-section">
            <h2>{ar ? "دليل العملاء" : "Address book"}</h2>
            {clients.length === 0 ? <p className="text-sm text-slate-500">{ar ? "لا يوجد عملاء محفوظون." : "No saved clients."}</p> : <div className="grid gap-3 sm:grid-cols-2">{clients.map((row) => <article key={row.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700"><strong>{row.name}</strong><p className="text-sm text-slate-500">{row.company}</p><button onClick={() => applyClient(row)} className="secondary-button mt-3">{ar ? "استخدام العميل" : "Use client"}</button></article>)}</div>}
          </section>
          <section hidden={activeTab !== "documents"} className="dashboard-section">
            <h2>{ar ? "ملف المُرسِل" : "Sender profile"}</h2>
            <p className="text-sm text-slate-500">{profile?.business_name || (ar ? "لم يتم إعداد ملف المُرسِل بعد." : "No sender profile configured.")}</p>
            {profile?.iban && <p className="mt-2 text-sm">{profile.iban}</p>}
          </section>
          {downloadData && <div className="fixed -left-[10000px] top-0"><DocumentPreview ref={previewRef} data={downloadData} locale={locale} plan={hasPro ? "pro" : "free"} /></div>}
          {feedbackOpen && <div className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="feedback-title">
            <form onSubmit={submitFeedback} className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
              <div className="flex items-center justify-between gap-3">
                <h2 id="feedback-title" className="text-xl font-black">{ar ? "اقتراحات وملاحظات" : "Feedback"}</h2>
                <button type="button" onClick={() => setFeedbackOpen(false)} className="icon-button" aria-label={ar ? "إغلاق" : "Close"}><X size={18} /></button>
              </div>
              <label className="field mt-4"><span>{ar ? "نوع الملاحظة" : "Category"}</span><select value={feedbackCategory} onChange={(event) => setFeedbackCategory(event.target.value as typeof feedbackCategory)} className="field-input">
                <option value="idea">{ar ? "اقتراح" : "Idea"}</option><option value="bug">{ar ? "مشكلة تقنية" : "Bug report"}</option><option value="other">{ar ? "أخرى" : "Other"}</option>
              </select></label>
              <label className="field mt-3"><span>{ar ? "اكتب ملاحظتك" : "Your message"}</span><textarea required minLength={5} maxLength={3000} value={feedbackMessage} onChange={(event) => setFeedbackMessage(event.target.value)} className="field-input min-h-32" /></label>
              {feedbackStatus && <p role="alert" className="mt-2 text-sm text-red-700">{feedbackStatus}</p>}
              <button className="primary-button mt-4 w-full justify-center">{ar ? "إرسال الملاحظة" : "Send feedback"}</button>
            </form>
          </div>}
          {announcementModal && <div className="fixed inset-0 z-[65] grid place-items-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="announcement-title">
            <article className="max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto rounded-3xl border border-emerald-200 bg-white p-6 shadow-2xl dark:border-emerald-900 dark:bg-slate-900">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><p className="section-eyebrow">{ar ? "تحديث جديد في قَـبْـض" : "What's new in Qabdh"}</p><h2 id="announcement-title" className="mt-2 text-2xl font-black">{ar ? announcementModal.title_ar : announcementModal.title_en}</h2></div>
                <span className="rounded-full bg-emerald-100 px-3 py-1 text-sm font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{announcementModal.version}</span>
              </div>
              <p className="mt-4 whitespace-pre-wrap leading-8 text-slate-600 dark:text-slate-300">{ar ? announcementModal.body_ar : announcementModal.body_en}</p>
              <button onClick={() => void dismissAnnouncement(announcementModal)} className="primary-button mt-6 w-full justify-center">{ar ? "رائع، فهمت" : "Got it"}</button>
            </article>
          </div>}
          <ProUpgradeModal locale={locale} pricing={proPricing} walletBalance={Number(profile?.wallet_balance ?? 0)} />
        </>
      )}
    </main>
  );
}

