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
    ? ["معاينة فورية بلا حدود", `تحميل ${pricing.freeMonthlyExports} فواتير أو عروض أسعار شهرياً`, "شعار قَـبْـض أسفل المستند", "تعبئة تلقائية محدودة"]
    : ["Unlimited preview", `${pricing.freeMonthlyExports} PDF exports/month`, "Qabdh watermark", "Limited AI smart fill"];
  const pro = locale === "ar"
    ? ["فواتير وعروض أسعار بلا حدود", "إزالة شعار قَـبْـض (هويتك بالكامل)", "تعبئة تلقائية بلا حدود", "حفظ بيانات عملائك وفواتيرك في السحابة", "حاسبة تسعير المشاريع ومتابعة صافي الأرباح", "تتبع حالة الدفع", "تخصيص ألوان وهوية فاتورتك"]
    : ["Unlimited PDF exports", "No watermark", "Unlimited AI smart fill", "Cloud documents & clients", "Project pricing and net profit tracker", "Payment status tracking", "Custom brand colors"];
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

