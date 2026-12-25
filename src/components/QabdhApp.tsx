"use client";

import { useEffect } from "react";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { DocumentBuilder } from "@/components/DocumentBuilder";
import { LandingSections } from "@/components/LandingSections";
import { ProUpgradeModal } from "@/components/ProUpgradeModal";
import { getDictionary } from "@/lib/i18n";
import type { Locale } from "@/types/document";

export function QabdhApp({ locale }: { locale: Locale }) {
  const t = getDictionary(locale);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
  }, [locale]);

  return (
    <div className="min-h-screen">
      <Navbar locale={locale} />
      <main>
        <section className="hero-section">
          <div className="hero-glow" />
          <div className="mx-auto max-w-7xl px-4 py-16 text-center sm:px-6 sm:py-24">
            <p className="section-eyebrow">{t.heroEyebrow}</p>
            <h1>{t.heroTitle}</h1>
            <p className="hero-subtitle">{t.heroSubtitle}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <a href="#builder" className="primary-button text-base">{t.startNow}</a>
              <span className="secondary-button text-base">{t.noSignup}</span>
            </div>
          </div>
        </section>
        <DocumentBuilder locale={locale} />
        <LandingSections locale={locale} />
      </main>
      <Footer locale={locale} />
      <ProUpgradeModal locale={locale} />
    </div>
  );
}

