"use client";

import { Bot, Clock3, MessageCircle, Sparkles } from "lucide-react";
import { useState } from "react";
import { getDictionary } from "@/lib/i18n";
import type { Locale } from "@/types/document";

export function LandingSections({ locale, pricing }: { locale: Locale; pricing: { monthly: number; yearly: number; freeMonthlyExports: number } }) {
  const t = getDictionary(locale);
  const [openFaq, setOpenFaq] = useState(0);
  const features = [
    { icon: Clock3, title: t.speedTitle, text: t.speedText },
    { icon: Bot, title: t.aiFeatureTitle, text: t.aiFeatureText },
    { icon: MessageCircle, title: t.whatsappTitle, text: t.whatsappText },
    { icon: Sparkles, title: t.designTitle, text: t.designText },
  ];
  const faqs = [
    [t.faq1, t.faq1Answer],
    [t.faq2, t.faq2Answer],
    [t.faq3, t.faq3Answer],
  ];
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: "Qabdh",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        offers: { "@type": "Offer", price: "0", priceCurrency: "SAR" },
        description: locale === "ar"
          ? "منصة لإنشاء عروض الأسعار وإيصالات الاستلام والفواتير للمستقلين في الخليج."
          : "A web app for creating quotations, payment receipts and freelance invoices in the GCC.",
      },
      {
        "@type": "FAQPage",
        mainEntity: faqs.map(([question, answer]) => ({
          "@type": "Question",
          name: question,
          acceptedAnswer: { "@type": "Answer", text: answer },
        })),
      },
    ],
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }} />
      <section className="bg-slate-50 py-16 dark:bg-slate-900">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {features.map(({ icon: Icon, title, text }) => (
              <article key={title} className="feature-card">
                <div className="feature-icon"><Icon size={22} /></div>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="text-center">
          <p className="section-eyebrow">{locale === "ar" ? "مقارنة الخطط" : "Compare plans"}</p>
          <h2 className="section-title">{t.pricingTitle}</h2>
        </div>
        <div className="mt-10 grid gap-5 md:grid-cols-2">
          <PricingCard locale={locale} plan="free" monthlyPrice={pricing.monthly} freeLimit={pricing.freeMonthlyExports} />
          <PricingCard locale={locale} plan="pro" featured monthlyPrice={pricing.monthly} freeLimit={pricing.freeMonthlyExports} />
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <h2 className="section-title text-center">{t.faqTitle}</h2>
        <div className="mt-8 space-y-3">
          {faqs.map(([question, answer], index) => (
            <article key={question} className="faq-card">
              <button onClick={() => setOpenFaq(openFaq === index ? -1 : index)} aria-expanded={openFaq === index}>
                {question}<span>{openFaq === index ? "−" : "+"}</span>
              </button>
              {openFaq === index && <p>{answer}</p>}
            </article>
          ))}
        </div>
      </section>
    </>
  );
}

function PricingCard({ locale, plan, featured = false, monthlyPrice, freeLimit }: { locale: Locale; plan: "free" | "pro"; featured?: boolean; monthlyPrice: number; freeLimit: number }) {
  const t = getDictionary(locale);
  const benefits =
    plan === "free"
      ? locale === "ar"
        ? ["إنشاء المستند الأساسي بمساعدة التعبئة الذكية بالذكاء الاصطناعي", "معاينة فورية بلا حدود", `تحميل ${freeLimit} فواتير أو عروض أسعار شهرياً`, "شعار قَـبْـض أسفل المستند"]
        : ["Core document creation with AI Smart Fill", "Unlimited preview", `${freeLimit} PDF exports/month`, "Qabdh watermark"]
      : locale === "ar"
        ? ["كل مزايا المجاني مع صادرات PDF بلا حدود", "إزالة شعار قَـبْـض وتخصيص هوية المستند", "حفظ بيانات العملاء والمستندات سحابياً", "حاسبة تسعير المشاريع ومتابعة الإيراد وصافي الربح", "مستشار قَـبْـض الذكي واقتراح الأسعار بالذكاء الاصطناعي", "تقسيم الدفعات وتتبع العربون والدفعة المتبقية", "تحويل عرض السعر إلى إيصال عربون أو فاتورة نهائية", "تذكيرات واتساب للدفعات المستحقة", "تحسين الشروط والأحكام بالذكاء الاصطناعي"]
        : ["Everything in Free with unlimited PDF exports", "Remove Qabdh watermark and customize your branding", "Cloud-saved clients and documents", "Project pricing, collected revenue, and net profit analytics", "AI Business Advisor and AI-assisted price suggestions", "Split payments and track deposits and balances", "Convert quotations into deposit receipts or final invoices", "WhatsApp reminders for pending payments", "AI-powered terms enhancement"];
  return (
    <article className={`pricing-card ${featured ? "featured" : ""}`}>
      {featured && <span className="popular-badge">{locale === "ar" ? "الأكثر طلباً" : "Most popular"}</span>}
      <h3>{plan === "free" ? t.free : t.pro}</h3>
      <p className="price">
        {plan === "free" ? "0" : monthlyPrice}{" "}
        <small>
          {locale === "ar"
            ? plan === "free"
              ? "ر.س / مجاناً"
              : "ر.س / شهرياً"
            : plan === "free"
              ? "SAR"
              : `SAR / ${t.perMonth}`}
        </small>
      </p>
      <ul>{benefits.map((benefit) => <li key={benefit}>✓ {benefit}</li>)}</ul>
      <button
        onClick={() => {
          if (plan === "free") {
            document.querySelector("#builder")?.scrollIntoView({ behavior: "smooth" });
          } else {
            window.dispatchEvent(new CustomEvent("qabdh-open-pro", { detail: { plan: "monthly" } }));
          }
        }}
        className={featured ? "primary-button justify-center" : "secondary-button justify-center"}
      >
        {plan === "free" ? t.chooseFree : t.choosePro}
      </button>
    </article>
  );
}

