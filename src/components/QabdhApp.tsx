"use client";

/* eslint-disable react-hooks/set-state-in-effect */

import { useEffect, useState } from "react";
import Script from "next/script";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { DocumentBuilder } from "@/components/DocumentBuilder";
import { LandingSections } from "@/components/LandingSections";
import { ProUpgradeModal } from "@/components/ProUpgradeModal";
import { getDictionary } from "@/lib/i18n";
import type { PublicSiteSettings } from "@/lib/siteSettings";
import type { Locale } from "@/types/document";

export function QabdhApp({ locale, settings }: { locale: Locale; settings: PublicSiteSettings }) {
  const [authError, setAuthError] = useState<"expired" | "service" | null>(null);
  const t = getDictionary(locale);
  const content = settings.content[locale];
  const analyticsId = settings.integrations.googleAnalyticsId;
  const tiktokId = settings.integrations.tiktokPixelId;
  const adsenseId = settings.integrations.adsenseId;
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
  }, [locale]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const error = url.searchParams.get("auth_error");
    if (error !== "expired" && error !== "service") return;
    setAuthError(error);
    url.searchParams.delete("auth_error");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);

  return (
    <div className="min-h-screen">
      {settings.integrations.customCss && <style>{settings.integrations.customCss}</style>}
      {analyticsId && <>
        <Script src={`https://www.googletagmanager.com/gtag/js?id=${analyticsId}`} strategy="afterInteractive" />
        <Script id="qabdh-google-analytics" strategy="afterInteractive">{`window.dataLayer = window.dataLayer || []; function gtag(){window.dataLayer.push(arguments);} gtag('js', new Date()); gtag('config', '${analyticsId}');`}</Script>
      </>}
      {tiktokId && <Script src={`https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${tiktokId}&lib=ttq`} strategy="afterInteractive" />}
      {adsenseId && <Script async src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adsenseId}`} crossOrigin="anonymous" strategy="afterInteractive" />}
      <Navbar locale={locale} />
      {authError && (
        <div role="alert" className="flex flex-wrap items-center justify-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-3 text-center text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
          <span>
            {authError === "expired"
              ? locale === "ar"
                ? "انتهت صلاحية الرابط أو سبق استخدامه. أرسل رابط دخول جديداً للمتابعة."
                : "That link expired or was already used. Request a new sign-in link to continue."
              : locale === "ar"
                ? "تعذر إكمال تسجيل الدخول الآن. حاول مجدداً بعد قليل."
                : "We couldn't complete sign-in right now. Please try again shortly."}
          </span>
          <button
            type="button"
            className="font-bold underline"
            onClick={() => window.dispatchEvent(new Event("qabdh-open-auth"))}
          >
            {locale === "ar" ? "إرسال رابط جديد" : "Request new link"}
          </button>
        </div>
      )}
      {settings.featureFlags.maintenanceMode ? <main className="grid min-h-[70vh] place-items-center px-4 py-16 text-center">
        <section className="max-w-xl rounded-3xl border border-amber-300 bg-amber-50 p-8 dark:border-amber-800 dark:bg-slate-900">
          <h1 className="text-3xl font-black">{locale === "ar" ? "قَـبْـض في صيانة قصيرة" : "Qabdh is taking a short break"}</h1>
          <p className="mt-4 leading-8 text-slate-700 dark:text-slate-200">{locale === "ar" ? "نعمل على تحسين المنصة. ارجع لنا بعد قليل." : "We’re improving the platform. Please check back soon."}</p>
        </section>
      </main> : <main>
        {settings.promoBanner.enabled && (locale === "ar" ? settings.promoBanner.textAr : settings.promoBanner.textEn) && <div className="bg-emerald-800 px-4 py-2 text-center font-bold text-white">{locale === "ar" ? settings.promoBanner.textAr : settings.promoBanner.textEn}</div>}
        <section className="hero-section">
          <div className="hero-glow" />
          <div className="mx-auto max-w-7xl px-4 py-16 text-center sm:px-6 sm:py-24">
            <p className="section-eyebrow">{t.heroEyebrow}</p>
            <h1>{content.heroTitle || t.heroTitle}</h1>
            <p className="hero-subtitle">{content.heroSubtitle || t.heroSubtitle}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <a href="#builder" className="primary-button text-base">{content.ctaText || t.startNow}</a>
              <span className="secondary-button text-base">{t.noSignup}</span>
            </div>
          </div>
        </section>
        <DocumentBuilder locale={locale} aiEnabled={settings.featureFlags.aiSmartFill} freeMonthlyExports={settings.pricing.freeMonthlyExports} />
        <LandingSections locale={locale} pricing={settings.pricing} />
      </main>}
      <Footer locale={locale} />
      <ProUpgradeModal locale={locale} pricing={settings.pricing} />
    </div>
  );
}

