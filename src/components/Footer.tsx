import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";
import { getDictionary } from "@/lib/i18n";
import type { Locale } from "@/types/document";

export function Footer({ locale }: { locale: Locale }) {
  const t = getDictionary(locale);
  const prefix = locale === "en" ? "/en" : "";
  return (
    <footer className="border-t border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-3">
        <div>
          <BrandLogo locale={locale} />
          <p className="mt-4 max-w-sm text-sm leading-7 text-slate-600 dark:text-slate-400">{t.footerText}</p>
        </div>
        <div className="text-sm">
          <p className="mb-3 font-bold">{locale === "ar" ? "المنتج" : "Product"}</p>
          <div className="flex flex-col gap-2 text-slate-600 dark:text-slate-400">
            <a href={`${prefix}/#builder`}>{t.navBuilder}</a>
            <Link href={`${prefix}/pricing`}>{t.navPricing}</Link>
            <Link href={`${prefix}/dashboard`}>{t.navDashboard}</Link>
          </div>
        </div>
        <div className="text-sm">
          <p className="mb-3 font-bold">{locale === "ar" ? "قانوني" : "Legal"}</p>
          <div className="flex flex-col gap-2 text-slate-600 dark:text-slate-400">
            <Link href="/privacy-policy">{t.privacy}</Link>
            <Link href="/terms">{t.termsFooter}</Link>
            <Link href="/disclaimer">{t.disclaimer}</Link>
          </div>
        </div>
      </div>
      <div className="border-t border-slate-200 py-5 text-center text-xs text-slate-500 dark:border-slate-800">
        © 2026 Qabdh. All rights reserved.
      </div>
    </footer>
  );
}

