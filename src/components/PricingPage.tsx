"use client";

import { Check } from "lucide-react";
import { CheckoutButton } from "@/components/CheckoutButton";
import { ProUpgradeModal } from "@/components/ProUpgradeModal";
import { getDictionary } from "@/lib/i18n";
import type { Locale } from "@/types/document";

export function PricingPage({ locale, pricing }: { locale: Locale; pricing: { monthly: number; yearly: number; freeMonthlyExports: number } }) {
  const t = getDictionary(locale);
  const annualSavings = pricing.monthly * 12 - pricing.yearly;
  const free = locale === "ar"
    ? ["إنشاء المستند الأساسي بمساعدة التعبئة الذكية بالذكاء الاصطناعي", "معاينة فورية بلا حدود", `تحميل ${pricing.freeMonthlyExports} فواتير أو عروض أسعار شهرياً`, "شعار قَـبْـض أسفل المستند"]
    : ["Core document creation with AI Smart Fill", "Unlimited preview", `${pricing.freeMonthlyExports} PDF exports/month`, "Qabdh watermark"];
  const pro = locale === "ar"
    ? ["كل مزايا المجاني مع صادرات PDF بلا حدود", "إزالة شعار قَـبْـض وتخصيص هوية المستند", "حفظ بيانات العملاء والمستندات سحابياً", "حاسبة تسعير المشاريع ومتابعة الإيراد وصافي الربح", "مستشار قَـبْـض الذكي واقتراح الأسعار بالذكاء الاصطناعي", "تقسيم الدفعات وتتبع العربون والدفعة المتبقية", "تحويل عرض السعر إلى إيصال عربون أو فاتورة نهائية", "تذكيرات واتساب للدفعات المستحقة", "تحسين الشروط والأحكام بالذكاء الاصطناعي"]
    : ["Everything in Free with unlimited PDF exports", "Remove Qabdh watermark and customize your branding", "Cloud-saved clients and documents", "Project pricing, collected revenue, and net profit analytics", "AI Business Advisor and AI-assisted price suggestions", "Split payments and track deposits and balances", "Convert quotations into deposit receipts or final invoices", "WhatsApp reminders for pending payments", "AI-powered terms enhancement"];
  return (
    <>
    <main className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
      <div className="text-center">
        <p className="section-eyebrow">{locale === "ar" ? "خطط بسيطة" : "Simple plans"}</p>
        <h1 className="section-title">{t.pricingTitle}</h1>
      </div>
      <div className="mt-12 grid gap-6 md:grid-cols-2">
        <article className="pricing-card">
          <h2>{t.free}</h2>
          <p className="price">0 <small>{locale === "ar" ? "ر.س / مجاناً" : "SAR"}</small></p>
          <ul>{free.map((item) => <li key={item}><Check size={16} />{item}</li>)}</ul>
          <a href={locale === "en" ? "/en#builder" : "/#builder"} className="secondary-button justify-center">{t.chooseFree}</a>
        </article>
        <article className="pricing-card featured">
          <span className="popular-badge">{locale === "ar" ? "الأفضل للمستقلين" : "Best for freelancers"}</span>
          <h2>{t.pro}</h2>
          <p className="price">{pricing.monthly} <small>{locale === "ar" ? "ر.س / شهرياً" : `SAR / ${t.perMonth}`}</small></p>
          <ul>{pro.map((item) => <li key={item}><Check size={16} />{item}</li>)}</ul>
          <CheckoutButton plan="monthly" locale={locale} className="primary-button w-full justify-center" />
          <div className="mt-4 rounded-xl bg-emerald-50 p-3 text-center text-sm dark:bg-emerald-950">
            {annualSavings > 0
              ? locale === "ar"
                ? `وفر ${annualSavings.toLocaleString("ar-SA")} ريالاً سنوياً`
                : `Save ${annualSavings.toLocaleString("en-US")} SAR annually`
              : locale === "ar" ? "سعر الباقة السنوية" : "Annual plan price"} · {pricing.yearly} SAR / {t.perYear}
          </div>
          <CheckoutButton plan="yearly" locale={locale} className="secondary-button mt-3 w-full justify-center" />
        </article>
      </div>
    </main>
    <ProUpgradeModal locale={locale} pricing={pricing} />
    </>
  );
}

