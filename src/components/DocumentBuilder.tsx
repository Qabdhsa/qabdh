"use client";

/* eslint-disable react-hooks/set-state-in-effect */

import {
  ArrowRightLeft,
  Bot,
  BookmarkCheck,
  Download,
  FileText,
  Loader2,
  Maximize2,
  Plus,
  Printer,
  Trash2,
  X,
} from "lucide-react";
import { ChangeEvent, useEffect, useRef, useState } from "react";
import { DocumentPreview } from "@/components/DocumentPreview";
import { A4PreviewScaler } from "@/components/A4PreviewScaler";
import { WhatsAppIcon } from "@/components/WhatsAppIcon";
import { TrendingTemplates, type TrendingTemplate } from "@/components/TrendingTemplates";
import { getDictionary } from "@/lib/i18n";
import { createDefaultDocument } from "@/lib/defaultDocument";
import {
  calculateTotals,
  createDocumentNumber,
  createId,
  currencies,
  getDeviceHash,
} from "@/lib/utils";
import { exportDocumentToPdf } from "@/lib/pdf";
import { createClient } from "@/lib/supabase/client";
import type {
  AIParsedDocument,
  CurrencyCode,
  DocumentData,
  DocumentType,
  Locale,
  PlanTier,
  TemplateType,
} from "@/types/document";

const STORAGE_KEY = "qabdh_document";
const SYNCED_DRAFT_KEY_PREFIX = "qabdh_synced_draft_";
const DRAFT_OWNER_KEY = "qabdh_document_owner";

function isMeaningfulDraft(data: DocumentData): boolean {
  const senderDefaults = ["اسم نشاطك", "Your Business"];
  const clientDefaults = ["اسم العميل", "Client name"];
  const itemDefaults = ["خدمة تصميم احترافية", "Professional design service"];
  const notesDefaults = ["شكراً لتعاملك معنا.", "Thank you for your business."];
  const termsDefaults = [
    "عرض السعر صالح لمدة 7 أيام. يُدفع 50% مقدم والباقي عند التسليم.",
    "Quotation valid for 7 days. 50% advance payment and balance upon delivery.",
  ];

  return (
    (!senderDefaults.includes(data.sender.name) && Boolean(data.sender.name.trim())) ||
    Boolean(data.sender.company || data.sender.phone || data.sender.email || data.sender.iban || data.sender.bank || data.sender.payment || data.sender.logo) ||
    (data.sender.city !== "الرياض" && data.sender.city !== "Riyadh") ||
    (!clientDefaults.includes(data.client.name) && Boolean(data.client.name.trim())) ||
    Boolean(data.client.company || data.client.phone || data.client.email || data.client.city) ||
    data.items.length !== 1 ||
    data.items.some((item) =>
      (Boolean(item.description.trim()) && !itemDefaults.includes(item.description)) ||
      item.quantity !== 1 ||
      item.unitPrice !== 1500,
    ) ||
    data.type !== "quotation" ||
    data.discount !== 0 ||
    data.vatEnabled ||
    (Boolean(data.notes.trim()) && !notesDefaults.includes(data.notes)) ||
    (Boolean(data.terms.trim()) && !termsDefaults.includes(data.terms)) ||
    data.template !== "emerald" ||
    data.accent !== "#059669"
  );
}

async function hashDraft(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function DocumentBuilder({ locale, aiEnabled = true, freeMonthlyExports = 3 }: { locale: Locale; aiEnabled?: boolean; freeMonthlyExports?: number }) {
  const t = getDictionary(locale);
  const [data, setData] = useState<DocumentData>(() =>
    createDefaultDocument(locale, new Date("2026-01-01T00:00:00Z")),
  );
  const [hydrated, setHydrated] = useState(false);
  const [mobileTab, setMobileTab] = useState<"edit" | "preview">("edit");
  const [aiPrompt, setAiPrompt] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>();
  const [selectedTemplateCategory, setSelectedTemplateCategory] = useState<string>();
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const [termsLoading, setTermsLoading] = useState(false);
  const [termsError, setTermsError] = useState("");
  const [termsSuggestion, setTermsSuggestion] = useState("");
  const [termsFallback, setTermsFallback] = useState(false);
  const [saveStatus, setSaveStatus] = useState("");
  const [fullscreen, setFullscreen] = useState(false);
  const [plan, setPlan] = useState<PlanTier>("free");
  const [authenticatedUserId, setAuthenticatedUserId] = useState<string | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        setData(JSON.parse(saved) as DocumentData);
      } catch {
        localStorage.removeItem(STORAGE_KEY);
      }
    } else {
      setData(createDefaultDocument(locale));
    }
    setPlan((localStorage.getItem("qabdh_plan_tier") as PlanTier) === "pro" ? "pro" : "free");
    setHydrated(true);
  }, [locale]);

  useEffect(() => {
    const configuredSupabase = createClient();
    if (!configuredSupabase) return;
    const supabase = configuredSupabase;
    let active = true;
    let authEventReceived = false;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      authEventReceived = true;
      if (active) setAuthenticatedUserId(session?.user.id ?? null);
    });

    const refreshAuthState = () => {
      if (document.visibilityState === "hidden") return;
      void supabase.auth.getSession().then(({ data, error }) => {
        if (error) {
          console.error("Could not refresh document-builder session", error);
          return;
        }
        if (active) setAuthenticatedUserId(data.session?.user.id ?? null);
      }).catch((error: unknown) => {
        console.error("Could not refresh document-builder auth state", error);
      });
    };
    window.addEventListener("focus", refreshAuthState);
    document.addEventListener("visibilitychange", refreshAuthState);

    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) console.error("Could not load document-builder session", error);
      if (active && !authEventReceived) setAuthenticatedUserId(data.session?.user.id ?? null);
    }).catch((error: unknown) => {
      console.error("Could not load document-builder auth state", error);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
      window.removeEventListener("focus", refreshAuthState);
      document.removeEventListener("visibilitychange", refreshAuthState);
    };
  }, []);

  useEffect(() => {
    if (!authenticatedUserId) {
      setPlan("free");
      return;
    }
    const configuredSupabase = createClient();
    if (!configuredSupabase) return;
    const supabase = configuredSupabase;
    let active = true;

    async function loadProfile() {
      const { data: profile, error } = await supabase
        .from("profiles")
        .select("business_name, logo_url, iban, plan_tier, subscription_end_date")
        .eq("id", authenticatedUserId)
        .maybeSingle();
      if (error) {
        console.error("Could not load document-builder profile", error);
        return;
      }
      if (!active || !profile) return;
      const isPro = profile.plan_tier === "pro" &&
        (!profile.subscription_end_date || new Date(profile.subscription_end_date).getTime() > Date.now());
      setPlan(isPro ? "pro" : "free");
      localStorage.setItem("qabdh_plan_tier", isPro ? "pro" : "free");
      setData((current) => ({
        ...current,
        sender: {
          ...current.sender,
          name: profile.business_name || current.sender.name,
          logo: profile.logo_url || current.sender.logo,
          iban: profile.iban || current.sender.iban,
        },
      }));
    }

    void loadProfile().catch((error: unknown) => {
      console.error("Could not load document-builder profile", error);
    });
    return () => {
      active = false;
    };
  }, [authenticatedUserId]);

  useEffect(() => {
    if (hydrated) localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }, [data, hydrated]);

  useEffect(() => {
    if (
      !hydrated ||
      !authenticatedUserId ||
      new URLSearchParams(window.location.search).get("edit") ||
      !isMeaningfulDraft(data)
    ) return;
    const configuredSupabase = createClient();
    if (!configuredSupabase) return;
    const supabase = configuredSupabase;
    let active = true;
    const snapshot = JSON.stringify(data);
    const markerKey = `${SYNCED_DRAFT_KEY_PREFIX}${authenticatedUserId}`;

    async function syncGuestDraft() {
      const currentOwner = localStorage.getItem(DRAFT_OWNER_KEY);
      if (currentOwner && currentOwner !== authenticatedUserId) return;
      const fingerprint = await hashDraft(snapshot);
      if (!active || localStorage.getItem(markerKey) === fingerprint) return;
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user || auth.user.id !== authenticatedUserId) return;

      const totals = calculateTotals(data);
      const { error } = await supabase.from("documents").upsert(
        {
          user_id: authenticatedUserId,
          doc_type: data.type,
          doc_number: data.number,
          client_data: data.client,
          items: data.items,
          document_data: data,
          guest_draft_key: "qabdh_document",
          subtotal: totals.subtotal,
          vat_amount: totals.vatAmount,
          total: totals.total,
          currency: data.currency,
          status: "draft",
        },
        { onConflict: "user_id,guest_draft_key" },
      );
      if (error) throw error;
      if (active) {
        localStorage.setItem(markerKey, fingerprint);
        localStorage.setItem(DRAFT_OWNER_KEY, authenticatedUserId);
      }
    }

    void syncGuestDraft().catch((error: unknown) => {
      console.error("Could not sync guest draft to the account", error);
    });
    return () => {
      active = false;
    };
  }, [authenticatedUserId, data, hydrated]);

  function updateData<K extends keyof DocumentData>(key: K, value: DocumentData[K]) {
    setData((current) => ({ ...current, [key]: value }));
  }

  function updateSender(key: keyof DocumentData["sender"], value: string) {
    setData((current) => ({ ...current, sender: { ...current.sender, [key]: value } }));
  }

  function updateClient(key: keyof DocumentData["client"], value: string) {
    setData((current) => ({ ...current, client: { ...current.client, [key]: value } }));
  }

  function updateItem(id: string, key: "description" | "quantity" | "unitPrice", value: string | number) {
    setData((current) => ({
      ...current,
      items: current.items.map((item) => (item.id === id ? { ...item, [key]: value } : item)),
    }));
  }

  function addItem() {
    setData((current) => ({
      ...current,
      items: [...current.items, { id: createId(), description: "", quantity: 1, unitPrice: 0 }],
    }));
  }

  function removeItem(id: string) {
    setData((current) => ({
      ...current,
      items: current.items.filter((item) => item.id !== id),
    }));
  }

  function handleLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => updateSender("logo", String(reader.result ?? ""));
    reader.readAsDataURL(file);
  }

  async function smartFill() {
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    setAiError("");
    try {
      const response = await fetch("/api/ai-fill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: aiPrompt, locale }),
      });
      if (!response.ok) throw new Error((await response.json()).error ?? "AI unavailable");
      const parsed = (await response.json()) as AIParsedDocument;
      setData((current) => ({
        ...current,
        type: parsed.documentType ?? current.type,
        currency: parsed.currency ?? current.currency,
        client: {
          ...current.client,
          name: parsed.clientName ?? current.client.name,
          company: parsed.clientCompany ?? current.client.company,
          phone: parsed.clientPhone ?? current.client.phone,
        },
        items:
          parsed.items?.length
            ? parsed.items.map((item) => ({
                id: createId(),
                description: item.description ?? "",
                quantity: item.quantity ?? 1,
                unitPrice: item.unitPrice ?? 0,
              }))
            : current.items,
        discount: parsed.discount ?? current.discount,
        discountType: parsed.discountType ?? current.discountType,
        vatEnabled: parsed.vatEnabled ?? current.vatEnabled,
        notes: parsed.notes ?? current.notes,
        terms: parsed.terms ?? current.terms,
      }));
      await fetch("/api/templates/use", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templateId: selectedTemplateId,
          categoryKey: selectedTemplateCategory,
          prompt: aiPrompt,
        }),
      });
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "AI unavailable");
    } finally {
      setAiLoading(false);
    }
  }

  async function enhanceTerms() {
    if (plan !== "pro") {
      window.dispatchEvent(new CustomEvent("qabdh-open-pro"));
      return;
    }
    if (!data.terms.trim()) {
      setTermsError(locale === "ar" ? "أضف الشروط أولاً حتى نتمكن من تحسين صياغتها." : "Add your terms first so they can be improved.");
      return;
    }
    setTermsLoading(true);
    setTermsError("");
    setTermsSuggestion("");
    setTermsFallback(false);
    try {
      const response = await fetch("/api/ai-enhance-terms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: data.terms, locale }),
      });
      const result = await response.json() as { suggestion?: string; fallbackSuggestion?: string; error?: string; code?: string };
      if (response.status === 403) {
        window.dispatchEvent(new CustomEvent("qabdh-open-pro"));
        return;
      }
      if (result.fallbackSuggestion) {
        setTermsSuggestion(result.fallbackSuggestion);
        setTermsFallback(true);
        return;
      }
      if (!response.ok || !result.suggestion) {
        const message = result.code === "ai_unavailable" || result.code === "ai_not_configured"
          ? locale === "ar" ? "خدمة الذكاء الاصطناعي غير متاحة حالياً. عدّل الشروط يدوياً وحاول لاحقاً." : "AI is temporarily unavailable. Edit the terms manually and try again later."
          : result.error ?? "Could not enhance terms";
        throw new Error(message);
      }
      setTermsSuggestion(result.suggestion);
    } catch (error) {
      setTermsError(error instanceof Error ? error.message : "Could not enhance terms");
    } finally {
      setTermsLoading(false);
    }
  }

  function selectTemplate(template: TrendingTemplate) {
    setSelectedTemplateId(template.id);
    setSelectedTemplateCategory(template.category_key);
    setAiPrompt(locale === "ar" ? template.prompt_ar : template.prompt_en);
  }

  async function downloadPdf() {
    if (!previewRef.current) return;
    if (plan === "free") {
      const supabase = createClient();
      const { data: auth } = supabase ? await supabase.auth.getUser() : { data: { user: null } };
      if (!auth.user && localStorage.getItem("qabdh_guest_export")) {
        setAiError(locale === "ar" ? "استخدمت التحميل المجاني على هذا الجهاز." : "You have used the free export on this device.");
        return;
      }
      try {
        const deviceHash = await getDeviceHash();
        const response = await fetch("/api/check-export-limit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deviceHash }),
        });
        const result = (await response.json()) as {
          allowed?: boolean;
          scope?: "guest" | "user" | "pro";
          reason?: string;
          error?: string;
        };
        if (!response.ok || !result.allowed) {
          throw new Error(
            result.error ??
              (locale === "ar"
                ? "تم استنفاد الحد المجاني لهذا الشهر."
                : "The free monthly limit has been reached."),
          );
        }
        if (result.scope === "guest") localStorage.setItem("qabdh_guest_export", "1");
      } catch (error) {
        setAiError(error instanceof Error ? error.message : "Export limit check failed");
        return;
      }
    }
    await exportDocumentToPdf(previewRef.current, data, locale);
  }

  async function saveDocument() {
    setSaveStatus("");
    const supabase = createClient();
    if (!supabase) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      setSaveStatus(
        locale === "ar"
          ? "تم حفظ مسودتك على جهازك — سجّل الدخول لحفظها في السحابة"
          : "Your draft was saved on this device — sign in to save it to the cloud.",
      );
      window.dispatchEvent(new Event("qabdh-open-auth"));
      return;
    }
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      setSaveStatus(
        locale === "ar"
          ? "تم حفظ مسودتك على جهازك — سجّل الدخول لحفظها في السحابة"
          : "Your draft was saved on this device — sign in to save it to the cloud.",
      );
      window.dispatchEvent(new Event("qabdh-open-auth"));
      return;
    }
    const totals = calculateTotals(data);
    const documentValues = {
      doc_type: data.type,
      doc_number: data.number,
      client_data: data.client,
      items: data.items,
      document_data: data,
      subtotal: totals.subtotal,
      vat_amount: totals.vatAmount,
      total: totals.total,
      currency: data.currency,
    };
    const editingDocumentId = new URLSearchParams(window.location.search).get("edit");
    if (editingDocumentId) {
      const { data: updatedDocument, error } = await supabase
        .from("documents")
        .update(documentValues)
        .eq("id", editingDocumentId)
        .eq("user_id", auth.user.id)
        .select("id")
        .maybeSingle();
      if (error || !updatedDocument) {
        setSaveStatus(
          error?.message ??
            (locale === "ar" ? "تعذر العثور على المستند المراد تعديله." : "The document to edit could not be found."),
        );
        return;
      }
    } else {
      const { error } = await supabase.from("documents").upsert({
        ...documentValues,
        user_id: auth.user.id,
        guest_draft_key: "qabdh_document",
        status: "draft",
      }, { onConflict: "user_id,guest_draft_key" });
      if (error) {
        setSaveStatus(error.message);
        return;
      }
    }
    localStorage.setItem(DRAFT_OWNER_KEY, auth.user.id);

    let profileSaveFailed = false;
    try {
      const profileResponse = await fetch("/api/profile/sender", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: data.sender.name.trim(),
          logo: data.sender.logo || null,
          iban: data.sender.iban.trim(),
        }),
      });
      if (!profileResponse.ok) {
        profileSaveFailed = true;
        console.error("Could not save sender profile", profileResponse.status);
      }
    } catch (error) {
      profileSaveFailed = true;
      console.error("Could not save sender profile", error);
    }

    let clientError: Error | null = null;
    const clientName = data.client.name.trim();
    if (clientName) {
      let existingClientQuery = supabase
        .from("clients")
        .select("id")
        .eq("user_id", auth.user.id)
        .eq("name", clientName);
      if (data.client.phone.trim()) {
        existingClientQuery = existingClientQuery.eq("phone", data.client.phone.trim());
      } else if (data.client.email.trim()) {
        existingClientQuery = existingClientQuery.eq("email", data.client.email.trim());
      } else {
        existingClientQuery = existingClientQuery.eq("company", data.client.company.trim());
      }
      const { data: existingClient, error: clientLookupError } = await existingClientQuery
        .limit(1)
        .maybeSingle();
      if (clientLookupError) {
        clientError = clientLookupError;
      } else {
        const clientDetails = {
          name: clientName,
          company: data.client.company.trim(),
          phone: data.client.phone.trim(),
          email: data.client.email.trim(),
        };
        const { error: clientSaveError } = existingClient
          ? await supabase.from("clients").update(clientDetails).eq("id", existingClient.id)
          : await supabase.from("clients").insert({ user_id: auth.user.id, ...clientDetails });
        if (clientSaveError) clientError = clientSaveError;
      }
    }
    if (profileSaveFailed || clientError) {
      if (clientError) console.error("Could not save client to address book", clientError);
      setSaveStatus(
        locale === "ar"
          ? "تم حفظ المستند، لكن تعذر حفظ ملف المُرسِل أو بيانات العميل."
          : "Document saved, but the sender profile or client details could not be saved.",
      );
      return;
    }
    setSaveStatus(
      locale === "ar"
        ? "تم حفظ المستند وبيانات المُرسِل والعميل في حسابك بنجاح!"
        : "Document, sender profile, and client details saved to your account.",
    );
  }

  function shareWhatsApp() {
    const totals = calculateTotals(data);
    const type = data.type === "quotation" ? t.quotation : data.type === "receipt" ? t.receipt : t.invoice;
    const payment = [data.sender.iban, data.sender.payment].filter(Boolean).join(" · ");
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://qabdh.vercel.app";
    const message = [
      `${type} · ${data.number}`,
      `${locale === "ar" ? "العميل" : "Client"}: ${data.client.name}`,
      `${t.total}: ${totals.total.toFixed(2)} ${currencies[data.currency].symbol}`,
      payment ? `${locale === "ar" ? "بيانات الدفع" : "Payment"}: ${payment}` : "",
      `${locale === "ar" ? "عرض المستند" : "View document"}: ${siteUrl}`,
    ].filter(Boolean).join("\n");
    const phone = data.client.phone.replace(/\D/g, "");
    const destination = phone
      ? `https://api.whatsapp.com/send?phone=${phone}`
      : "https://api.whatsapp.com/send";
    window.open(`${destination}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
  }

  function convertToInvoice() {
    setData((current) => ({
      ...current,
      type: "invoice",
      number: createDocumentNumber(),
    }));
  }

  function generateNumber() {
    updateData("number", createDocumentNumber());
  }

  const inputClass = "field-input";

  return (
    <section id="builder" className="mx-auto max-w-[1500px] px-3 py-12 sm:px-6 lg:px-8">
      <div className="mb-8 text-center">
        <p className="section-eyebrow">{t.heroEyebrow}</p>
        <h2 className="section-title">{t.builderTitle}</h2>
      </div>
      <TrendingTemplates locale={locale} onSelect={selectTemplate} />

      <div className="ai-bar">
        <Bot className="text-emerald-600" size={22} />
        <div className="flex-1">
          <p className="text-sm font-bold">{t.aiTitle}</p>
          <label htmlFor="ai-smart-fill" className="mb-1 block text-sm font-bold">
            {locale === "ar" ? "اكتب تفاصيل اتفاقك هنا للذكاء الاصطناعي" : "Describe your deal for AI"}
          </label>
          <textarea
            id="ai-smart-fill"
            rows={2}
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder={t.aiPlaceholder}
            className="ai-prompt-input mt-1 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-900"
          />
        </div>
        <button onClick={smartFill} disabled={aiLoading || !aiEnabled} className="primary-button shrink-0">
          {aiLoading ? <Loader2 className="animate-spin" size={17} /> : <Bot size={17} />}
          <span className="text-xs sm:text-sm">{aiLoading ? t.aiThinking : t.aiButton}</span>
        </button>
      </div>
      {!aiEnabled && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{locale === "ar" ? "التعبئة الذكية متوقفة مؤقتاً." : "AI smart fill is temporarily disabled."}</p>}
      {aiError && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">{aiError}</p>}

      <div className="mt-6 flex rounded-2xl bg-slate-100 p-1 lg:hidden dark:bg-slate-800">
        <button onClick={() => setMobileTab("edit")} className={`tab-button ${mobileTab === "edit" ? "active" : ""}`}>{t.editTab}</button>
        <button onClick={() => setMobileTab("preview")} className={`tab-button ${mobileTab === "preview" ? "active" : ""}`}>{t.previewTab}</button>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(420px,0.82fr)_minmax(560px,1.18fr)]">
        <div className={`builder-panel ${mobileTab === "preview" ? "hidden lg:block" : ""}`}>
          <div className="document-type-grid">
            {(["quotation", "receipt", "invoice"] as DocumentType[]).map((type) => (
              <button
                key={type}
                onClick={() => updateData("type", type)}
                className={`type-button ${data.type === type ? "active" : ""}`}
              >
                <FileText size={17} />
                {type === "quotation" ? t.quotation : type === "receipt" ? t.receipt : t.invoice}
              </button>
            ))}
          </div>

          <FormSection title={t.sender}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="field"><span>{t.businessName}</span><input value={data.sender.name} onChange={(e) => updateSender("name", e.target.value)} className={inputClass} /></label>
              <label className="field"><span>{t.phone}</span><input value={data.sender.phone} onChange={(e) => updateSender("phone", e.target.value)} className={inputClass} /></label>
              <label className="field"><span>{t.email}</span><input type="email" value={data.sender.email} onChange={(e) => updateSender("email", e.target.value)} className={inputClass} /></label>
              <label className="field"><span>{t.city}</span><input value={data.sender.city} onChange={(e) => updateSender("city", e.target.value)} className={inputClass} /></label>
              <label className="field"><span>{t.iban}</span><input value={data.sender.iban} onChange={(e) => updateSender("iban", e.target.value)} className={inputClass} /></label>
              <label className="field"><span>{t.bank}</span><input value={data.sender.bank} onChange={(e) => updateSender("bank", e.target.value)} className={inputClass} /></label>
              <label className="field sm:col-span-2"><span>{t.payment}</span><input value={data.sender.payment} onChange={(e) => updateSender("payment", e.target.value)} className={inputClass} /></label>
              <label className="field sm:col-span-2"><span>{locale === "ar" ? "شعار النشاط" : "Business logo"}</span><input type="file" accept="image/*" onChange={handleLogo} className="file-input" /></label>
            </div>
          </FormSection>

          <FormSection title={t.client}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="field"><span>{t.clientName}</span><input value={data.client.name} onChange={(e) => updateClient("name", e.target.value)} className={inputClass} /></label>
              <label className="field"><span>{t.clientCompany}</span><input value={data.client.company} onChange={(e) => updateClient("company", e.target.value)} className={inputClass} /></label>
              <label className="field"><span>{t.phone}</span><input value={data.client.phone} onChange={(e) => updateClient("phone", e.target.value)} className={inputClass} /></label>
              <label className="field"><span>{t.email}</span><input type="email" value={data.client.email} onChange={(e) => updateClient("email", e.target.value)} className={inputClass} /></label>
            </div>
          </FormSection>

          <FormSection title={t.metadata}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="field"><span>{t.documentNumber}</span><div className="flex gap-2"><input value={data.number} onChange={(e) => updateData("number", e.target.value)} className={inputClass} /><button onClick={generateNumber} className="secondary-button">↻</button></div></label>
              <label className="field"><span>{t.currency}</span><select value={data.currency} onChange={(e) => updateData("currency", e.target.value as CurrencyCode)} className={inputClass}>{Object.keys(currencies).map((code) => <option key={code} value={code}>{code} · {currencies[code as CurrencyCode].symbol}</option>)}</select></label>
              <label className="field"><span>{t.issueDate}</span><input type="date" value={data.issueDate} onChange={(e) => updateData("issueDate", e.target.value)} className={inputClass} /></label>
              <label className="field"><span>{data.type === "invoice" ? t.dueDate : t.validUntil}</span><input type="date" value={data.dueDate} onChange={(e) => updateData("dueDate", e.target.value)} className={inputClass} /></label>
            </div>
          </FormSection>

          <FormSection title={t.items}>
            <div className="space-y-3">
              {data.items.map((item) => (
                <div key={item.id} className="item-card">
                  <input value={item.description} onChange={(e) => updateItem(item.id, "description", e.target.value)} placeholder={t.description} className={`${inputClass} sm:col-span-2`} />
                  <input type="number" min="0" value={item.quantity} onChange={(e) => updateItem(item.id, "quantity", Number(e.target.value))} placeholder={t.quantity} className={inputClass} />
                  <input type="number" min="0" value={item.unitPrice} onChange={(e) => updateItem(item.id, "unitPrice", Number(e.target.value))} placeholder={t.unitPrice} className={inputClass} />
                  <button onClick={() => removeItem(item.id)} className="icon-button text-red-500" aria-label="Remove"><Trash2 size={17} /></button>
                </div>
              ))}
              <button onClick={addItem} className="secondary-button w-full justify-center"><Plus size={17} />{t.addItem}</button>
            </div>
          </FormSection>

          <FormSection title={t.total}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="field"><span>{t.discount}</span><div className="flex gap-2"><input type="number" min="0" value={data.discount} onChange={(e) => updateData("discount", Number(e.target.value))} className={inputClass} /><select value={data.discountType} onChange={(e) => updateData("discountType", e.target.value as "fixed" | "percent")} className={`${inputClass} w-24`}><option value="fixed">{currencies[data.currency].symbol}</option><option value="percent">%</option></select></div></label>
              <label className="field"><span>{t.vat}</span><div className="flex items-center gap-3"><input type="checkbox" checked={data.vatEnabled} onChange={(e) => updateData("vatEnabled", e.target.checked)} /><select disabled={!data.vatEnabled} value={data.vatRate} onChange={(e) => updateData("vatRate", Number(e.target.value))} className={inputClass}><option value="0">0%</option><option value="15">15%</option></select></div></label>
            </div>
          </FormSection>

          <FormSection title={t.terms}>
            <div className="grid gap-3">
              <label className="field"><span>{t.notes}</span><textarea value={data.notes} onChange={(e) => updateData("notes", e.target.value)} className={`${inputClass} min-h-20`} /></label>
              <label className="field"><span>{t.terms}</span><textarea value={data.terms} onChange={(e) => updateData("terms", e.target.value)} className={`${inputClass} min-h-24`} /></label>
              <button type="button" onClick={() => void enhanceTerms()} disabled={termsLoading} className="secondary-button w-fit disabled:opacity-60">
                {termsLoading ? <Loader2 className="animate-spin" size={16} /> : <Bot size={16} />}
                {termsLoading ? (locale === "ar" ? "جارٍ تحسين الصياغة..." : "Improving wording...") : (locale === "ar" ? `✨ تحسين الصياغة${plan === "pro" ? "" : " · Pro"}` : `✨ Improve wording${plan === "pro" ? "" : " · Pro"}`)}
              </button>
              {termsError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{termsError}</p>}
              {termsFallback && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">{locale === "ar" ? "تعذر الاتصال بالذكاء الاصطناعي. هذه صياغة إرشادية جاهزة وليست نتيجة ذكاء اصطناعي؛ راجعها وعدّلها قبل اعتمادها." : "AI is unavailable. This is a manual starter template, not an AI result; review and edit it before applying."}</p>}
              {termsSuggestion && (
                <div className="grid gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900 dark:bg-emerald-950/40">
                  <label className="field">
                    <span>{locale === "ar" ? "راجع الصياغة المقترحة وعدّلها قبل اعتمادها" : "Review and edit the suggestion before applying"}</span>
                    <textarea value={termsSuggestion} onChange={(event) => setTermsSuggestion(event.target.value)} className={`${inputClass} min-h-24`} />
                  </label>
                  <button type="button" onClick={() => { updateData("terms", termsSuggestion); setTermsSuggestion(""); setTermsFallback(false); }} className="primary-button w-fit">
                    {locale === "ar" ? "اعتماد الصياغة" : "Apply wording"}
                  </button>
                </div>
              )}
            </div>
          </FormSection>

          <FormSection title={t.template}>
            <div className="template-grid">
              {(["emerald", "classic", "executive"] as TemplateType[]).map((template) => (
                <button key={template} onClick={() => updateData("template", template)} className={`template-button ${data.template === template ? "active" : ""}`}>
                  <span className={`template-swatch ${template}`} />
                  {template === "emerald" ? t.modern : template === "classic" ? t.classic : t.executive}
                </button>
              ))}
            </div>
            <label className="field mt-4"><span>{t.accent}</span><input type="color" value={data.accent} onChange={(e) => updateData("accent", e.target.value)} className="h-12 w-full rounded-xl" /></label>
          </FormSection>
        </div>

        <div className={`preview-panel ${mobileTab === "edit" ? "hidden lg:flex" : "flex"}`}>
          <div className="preview-toolbar">
            <span className="text-sm font-bold">{t.previewTab}</span>
            <div className="preview-toolbar-actions grid grid-cols-2 gap-2 md:flex md:flex-wrap">
              <button onClick={saveDocument} className="secondary-button whitespace-nowrap"><BookmarkCheck className="h-4 w-4 shrink-0" />{t.save}</button>
              <button onClick={downloadPdf} className="primary-button whitespace-nowrap"><Download className="h-4 w-4 shrink-0" />{t.download}</button>
              <button onClick={() => window.print()} className="secondary-button whitespace-nowrap"><Printer className="h-4 w-4 shrink-0" />{t.print}</button>
              <button onClick={shareWhatsApp} className="secondary-button whitespace-nowrap"><WhatsAppIcon />{t.whatsapp}</button>
              {data.type === "quotation" && (
                <button onClick={convertToInvoice} className="secondary-button whitespace-nowrap">
                  <ArrowRightLeft className="h-4 w-4 shrink-0" />
                  {locale === "ar" ? "تحويل إلى فاتورة" : "Convert to Invoice"}
                </button>
              )}
              <button onClick={() => setFullscreen(true)} className="secondary-button whitespace-nowrap lg:hidden">
                <Maximize2 className="h-4 w-4 shrink-0" />
                {locale === "ar" ? "تكبير المعاينة" : "Full-Screen Preview"}
              </button>
            </div>
          </div>
          <div className="preview-stage">
            <A4PreviewScaler>
              <DocumentPreview data={data} locale={locale} plan={plan} previewWatermark={!authenticatedUserId} />
            </A4PreviewScaler>
          </div>
        </div>
      </div>
      {saveStatus && <p className="mt-3 text-center text-sm text-emerald-700 dark:text-emerald-300">{saveStatus}</p>}
      <p className="mt-4 text-center text-xs text-slate-500">
        {locale === "ar"
          ? `النسخة المجانية تتيح تحميل ${freeMonthlyExports} فواتير أو عروض أسعار شهرياً`
          : `Free plan includes ${freeMonthlyExports} PDF exports per month`}
      </p>
      <div className="fixed left-[-10000px] top-0">
        <DocumentPreview ref={previewRef} id="document-preview-export" data={data} locale={locale} plan={plan} />
      </div>
      {fullscreen && (
        <div className="fixed inset-0 z-50 overflow-auto bg-slate-950/95 p-3 lg:hidden" role="dialog" aria-modal="true">
          <div className="sticky top-0 z-10 mb-3 flex justify-end">
            <button onClick={() => setFullscreen(false)} className="icon-button bg-white text-slate-900">
              <X size={20} />
            </button>
          </div>
          <div className="flex justify-center">
            <A4PreviewScaler>
              <DocumentPreview id="document-preview-fullscreen" data={data} locale={locale} plan={plan} previewWatermark={!authenticatedUserId} />
            </A4PreviewScaler>
          </div>
        </div>
      )}
    </section>
  );
}

function FormSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="form-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

