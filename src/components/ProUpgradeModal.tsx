"use client";

import { Check, Crown, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Locale } from "@/types/document";

export function ProUpgradeModal({ locale, pricing }: { locale: Locale; pricing: { monthly: number; yearly: number } }) {
  const ar = locale === "ar";
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<"monthly" | "yearly">("monthly");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [promoStatus, setPromoStatus] = useState("");
  const [appliedPromo, setAppliedPromo] = useState("");
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoSuccess, setPromoSuccess] = useState(false);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ plan?: "monthly" | "yearly" }>).detail;
      setPlan(detail?.plan ?? "monthly");
      setOpen(true);
      setError("");
      setPromoCode("");
      setPromoStatus("");
      setAppliedPromo("");
      setPromoLoading(false);
      setPromoSuccess(false);
    };
    window.addEventListener("qabdh-open-pro", handler);
    return () => window.removeEventListener("qabdh-open-pro", handler);
  }, []);

  async function checkout() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, locale, promoCode: appliedPromo || undefined }),
      });
      const result = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !result.url) throw new Error(result.error ?? "Checkout unavailable");
      window.location.assign(result.url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Checkout unavailable");
      setLoading(false);
    }
  }

  async function applyPromo() {
    if (promoLoading || !promoCode.trim()) return;
    setPromoLoading(true);
    setPromoStatus("");
    setAppliedPromo("");
    setPromoSuccess(false);
    try {
      const response = await fetch("/api/promo/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: promoCode }),
      });
      const result = (await response.json()) as { error?: string; type?: string; discountPercent?: number; trialDays?: number };
      if (!response.ok) {
        const message = result.error === "promo_not_configured"
          ? (ar ? "هذا الرمز لم يُربط بعد بخصم لدى مزود الدفع." : "This code has not been connected to a payment-provider discount.")
          : result.error === "sign_in_required"
            ? (ar ? "سجّل الدخول أولاً لاسترداد الرمز." : "Sign in first to redeem a code.")
            : result.error === "promo_already_redeemed"
              ? (ar ? "سبق استخدام هذا الرمز على حسابك." : "This code has already been used on your account.")
          : result.error === "promo_invalid"
            ? (ar ? "الرمز غير صالح أو انتهت صلاحيته." : "This code is invalid or expired.")
            : (ar ? "تعذر التحقق من الرمز. حاول مرة أخرى." : "Could not validate the code. Please try again.");
        throw new Error(message);
      }
      if (result.type === "trial" && result.trialDays) {
        const redemption = await fetch("/api/promo/redeem", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: promoCode.trim().toUpperCase() }),
        });
        const redeemed = await redemption.json() as { error?: string; trialDays?: number };
        if (!redemption.ok || !redeemed.trialDays) {
          const message = redeemed.error === "promo_already_redeemed"
            ? (ar ? "سبق استخدام هذا الرمز على حسابك." : "This code has already been used on your account.")
            : redeemed.error === "lifetime_pro_active"
              ? (ar ? "حسابك لديه اشتراك Pro مدى الحياة بالفعل." : "Your account already has lifetime Pro.")
              : (ar ? "تعذر استرداد رمز التجربة." : "Could not redeem the trial code.");
          throw new Error(message);
        }
        setPromoStatus(ar ? `تم تفعيل Pro لمدة ${redeemed.trialDays} يوم.` : `Pro activated for ${redeemed.trialDays} days.`);
        setPromoSuccess(true);
        window.setTimeout(() => window.location.reload(), 900);
        return;
      }
      if (result.type !== "discount" || !result.discountPercent) {
        throw new Error(ar ? "نوع الرمز غير مدعوم." : "Unsupported promo code type.");
      }
      setAppliedPromo(promoCode.trim().toUpperCase());
      setPromoStatus(ar ? `تم تفعيل خصم ${result.discountPercent}%` : `${result.discountPercent}% discount applied`);
      setPromoSuccess(true);
    } catch (caught) {
      setPromoStatus(caught instanceof Error ? caught.message : (ar ? "تعذر التحقق من الرمز." : "Could not validate code."));
    } finally {
      setPromoLoading(false);
    }
  }

  if (!open) return null;
  const features = ar
    ? ["صادرات PDF بلا حدود مع إزالة شعار قَـبْـض", "تخصيص هوية المستند وحفظ بيانات العملاء سحابياً", "حاسبة تسعير المشاريع والإيراد وصافي الربح", "مستشار قَـبْـض الذكي واقتراح الأسعار بالذكاء الاصطناعي", "تقسيم الدفعات وتتبعها وتحويل المستندات", "تذكيرات واتساب للدفعات المستحقة", "تحسين الشروط والأحكام بالذكاء الاصطناعي"]
    : ["Unlimited PDF exports with no Qabdh watermark", "Custom branding and cloud-saved clients", "Project pricing, revenue, and net profit analytics", "AI Business Advisor and AI-assisted price suggestions", "Split and track payments, then convert documents", "WhatsApp reminders for pending payments", "AI-powered terms enhancement"];
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-slate-950/70 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg rounded-3xl border border-white/10 bg-white p-6 shadow-2xl dark:bg-slate-950">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
              <Crown size={24} />
            </div>
            <h2 className="text-2xl font-black">{ar ? "ابدأ مع قَـبْـض احترافي" : "Go Pro with Qabdh"}</h2>
            <p className="mt-2 text-sm text-slate-500">
              {ar ? "وثائق أقوى، هوية متكاملة، وحفظ كل شيء في السحابة." : "Stronger documents, complete branding, and cloud storage."}
            </p>
          </div>
          <button onClick={() => setOpen(false)} className="icon-button" aria-label="Close"><X size={20} /></button>
        </div>
        <div className="mt-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
          <button onClick={() => setPlan("monthly")} className={`rounded-lg px-3 py-2 text-sm font-bold ${plan === "monthly" ? "bg-white shadow dark:bg-slate-800" : ""}`}>
            {ar ? `${pricing.monthly} ر.س / شهرياً` : `${pricing.monthly} SAR / month`}
          </button>
          <button onClick={() => setPlan("yearly")} className={`rounded-lg px-3 py-2 text-sm font-bold ${plan === "yearly" ? "bg-white shadow dark:bg-slate-800" : ""}`}>
            {ar ? `${pricing.yearly} ر.س / سنوياً` : `${pricing.yearly} SAR / year`}
          </button>
        </div>
        <ul className="mt-5 grid gap-3 text-sm">
          {features.map((feature) => (
            <li key={feature} className="flex items-center gap-2"><Check size={17} className="text-emerald-600" />{feature}</li>
          ))}
        </ul>
        <div className="mt-5 flex gap-2">
          <input value={promoCode} onChange={(event) => setPromoCode(event.target.value.toUpperCase())} className="field-input" placeholder={ar ? "رمز الخصم" : "Promo code"} aria-label={ar ? "رمز الخصم" : "Promo code"} />
          <button type="button" onClick={() => void applyPromo()} disabled={!promoCode.trim() || promoLoading} className="secondary-button shrink-0">{promoLoading ? "…" : ar ? "تطبيق" : "Apply"}</button>
        </div>
        {promoStatus && <p role="status" className={`mt-2 text-sm ${promoSuccess ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300"}`}>{promoStatus}</p>}
        <button onClick={checkout} disabled={loading} className="primary-button mt-6 w-full justify-center">
          {loading ? "..." : ar ? "متابعة إلى الدفع الآمن" : "Continue to secure checkout"}
        </button>
        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}

