"use client";

/* eslint-disable react-hooks/set-state-in-effect */

import Link from "next/link";
import { CalendarDays, Crown, Menu, Moon, Sun, X } from "lucide-react";
import { useEffect, useState } from "react";
import { BrandLogo } from "@/components/BrandLogo";
import { AuthModal } from "@/components/AuthModal";
import { getDictionary } from "@/lib/i18n";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type { Locale } from "@/types/document";

export function Navbar({ locale }: { locale: Locale }) {
  const t = getDictionary(locale);
  const [open, setOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [subscription, setSubscription] = useState<{
    plan_tier: "free" | "pro";
    monthly_docs_count: number;
    usage_month: string;
    subscription_end_date: string | null;
  } | null>(null);
  const [currentMonth, setCurrentMonth] = useState("");
  const [freeLimit, setFreeLimit] = useState(3);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const timestamp = Date.now();
    setCurrentMonth(new Date(timestamp).toISOString().slice(0, 7));
    setNow(timestamp);
    const saved = localStorage.getItem("qabdh_theme");
    const value = saved ? saved === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    setDark(value);
    document.documentElement.classList.toggle("dark", value);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const supabase = createClient();
    if (!supabase) return;
    let active = true;

    async function loadProfile(userId: string) {
      const [profileResult, pricingResult] = await Promise.all([
        supabase!.from("profiles")
          .select("plan_tier, monthly_docs_count, usage_month, subscription_end_date")
          .eq("id", userId)
          .maybeSingle(),
        supabase!.from("site_settings").select("value").eq("key", "pricing").maybeSingle(),
      ]);
      if (pricingResult.error) console.error("Could not load published pricing limits", pricingResult.error);
      const pricing = pricingResult.data?.value as { freeMonthlyExports?: unknown } | null;
      if (typeof pricing?.freeMonthlyExports === "number" && Number.isInteger(pricing.freeMonthlyExports) && pricing.freeMonthlyExports >= 0) {
        setFreeLimit(pricing.freeMonthlyExports);
      }
      if (profileResult.error) console.error("Could not load navbar subscription", profileResult.error);
      if (active) setSubscription(profileResult.data as typeof subscription);
    }

    supabase.auth.getUser().then(({ data }) => {
      if (data.user) loadProfile(data.user.id);
      else if (active) setSubscription(null);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) loadProfile(session.user.id);
      else if (active) setSubscription(null);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const openAuth = () => setAuthOpen(true);
    window.addEventListener("qabdh-open-auth", openAuth);
    return () => window.removeEventListener("qabdh-open-auth", openAuth);
  }, []);

  function toggleTheme() {
    const value = !dark;
    setDark(value);
    document.documentElement.classList.toggle("dark", value);
    localStorage.setItem("qabdh_theme", value ? "dark" : "light");
  }

  const prefix = locale === "en" ? "/en" : "";
  const usageCount =
    subscription?.usage_month === currentMonth ? subscription.monthly_docs_count : 0;
  const isPro = subscription?.plan_tier === "pro" &&
    (!subscription.subscription_end_date || new Date(subscription.subscription_end_date).getTime() > now);

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/90 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <Link href={prefix || "/"}><BrandLogo locale={locale} /></Link>
          <nav className="hidden items-center gap-7 text-sm font-semibold md:flex">
            <a href={`${prefix}/#builder`} className="nav-link">{t.navBuilder}</a>
            <Link href={`${prefix}/pricing`} className="nav-link">{t.navPricing}</Link>
            <Link href={`${prefix}/dashboard`} className="nav-link">{t.navDashboard}</Link>
          </nav>
          <div className="flex items-center gap-2">
            <Link
              href={locale === "ar" ? "/en" : "/"}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold dark:border-slate-700"
            >
              {locale === "ar" ? "English" : "العربية"}
            </Link>
            <button onClick={toggleTheme} className="icon-button" aria-label="Toggle theme">
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            {subscription ? (
              <Link
                href={`${prefix}/pricing`}
                className="subscription-pill hidden items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200 sm:flex"
              >
                {isPro ? <Crown size={15} /> : null}
                <span>{locale === "ar" ? (isPro ? "احترافي • PRO 👑" : "مجاني • FREE") : (isPro ? "PRO 👑" : "FREE")}</span>
                <span className="text-slate-500 dark:text-slate-400">
                  {isPro
                    ? locale === "ar" ? "فواتير بلا حدود" : "Unlimited"
                    : `${usageCount}/${freeLimit}`}
                </span>
              </Link>
            ) : (
              <button onClick={() => setAuthOpen(true)} className="primary-button hidden sm:inline-flex">
                {t.login}
              </button>
            )}
            <button onClick={() => setOpen(!open)} className="icon-button md:hidden" aria-label="Menu">
              {open ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>
        {open && (
          <div className="border-t border-slate-200 px-4 py-4 md:hidden dark:border-slate-800">
            <div className="flex flex-col gap-3">
              <a href={`${prefix}/#builder`} onClick={() => setOpen(false)}>{t.navBuilder}</a>
              <Link href={`${prefix}/pricing`}>{t.navPricing}</Link>
              <Link href={`${prefix}/dashboard`}>{t.navDashboard}</Link>
              {subscription && (
                <Link href={`${prefix}/pricing`} className="rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                  {isPro ? "احترافي • PRO 👑" : "مجاني • FREE"} · {isPro ? "فواتير بلا حدود" : `${usageCount}/${freeLimit}`}
                  {subscription.subscription_end_date && (
                    <span className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                      <CalendarDays size={13} />
                      {new Date(subscription.subscription_end_date).toLocaleDateString(locale === "ar" ? "ar-SA" : "en-US")}
                    </span>
                  )}
                </Link>
              )}
              <button onClick={() => setAuthOpen(true)} className="primary-button">{t.login}</button>
            </div>
          </div>
        )}
      </header>
      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} locale={locale} />
    </>
  );
}

