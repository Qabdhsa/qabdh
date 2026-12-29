"use client";

/* eslint-disable react-hooks/set-state-in-effect */

import Link from "next/link";
import { CalendarDays, Crown, Menu, Moon, ShieldCheck, Sun, X } from "lucide-react";
import { useEffect, useState } from "react";
import { BrandLogo } from "@/components/BrandLogo";
import { AuthModal } from "@/components/AuthModal";
import { getDictionary } from "@/lib/i18n";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type { Locale } from "@/types/document";

type AdminAccessRole = "owner" | "support" | "marketer" | "developer";

function isAdminAccessRole(role: string | null | undefined): role is AdminAccessRole {
  return role === "owner" || role === "support" || role === "marketer" || role === "developer";
}

function getDisplayName(metadata: Record<string, unknown> | undefined): string {
  if (!metadata) return "";
  const value = ["username", "user_name", "full_name", "name", "business_name"]
    .map((key) => metadata[key])
    .find((candidate): candidate is string => typeof candidate === "string" && Boolean(candidate.trim()));
  return value?.trim() ?? "";
}

export function Navbar({ locale }: { locale: Locale }) {
  const t = getDictionary(locale);
  const [open, setOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [authUserDisplayName, setAuthUserDisplayName] = useState("");
  const [authReady, setAuthReady] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const [subscription, setSubscription] = useState<{
    role: "user" | AdminAccessRole;
    plan_tier: "free" | "pro";
    business_name: string;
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
    if (!isSupabaseConfigured()) {
      setAuthReady(true);
      return;
    }
    const supabase = createClient();
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    let active = true;
    let authEventReceived = false;

    const updateAuthUser = (userId: string | null, displayName: string) => {
      authEventReceived = true;
      if (!active) return;
      setAuthUserId(userId);
      setAuthUserDisplayName(displayName);
      setAuthReady(true);
      if (!userId) setSubscription(null);
    };

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      updateAuthUser(session?.user.id ?? null, getDisplayName(session?.user.user_metadata));
    });

    const refreshAuthState = () => {
      if (document.visibilityState === "hidden") return;
      void supabase.auth.getSession().then(({ data, error }) => {
        if (error) {
          console.error("Could not refresh navbar session", error);
          return;
        }
        if (active) updateAuthUser(data.session?.user.id ?? null, getDisplayName(data.session?.user.user_metadata));
      }).catch((error: unknown) => {
        console.error("Could not refresh navbar auth state", error);
      });
    };
    window.addEventListener("focus", refreshAuthState);
    document.addEventListener("visibilitychange", refreshAuthState);

    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) console.error("Could not load navbar session", error);
      if (active && !authEventReceived) {
        setAuthUserId(data.session?.user.id ?? null);
        setAuthUserDisplayName(getDisplayName(data.session?.user.user_metadata));
        setAuthReady(true);
      }
    }).catch((error: unknown) => {
      console.error("Could not load navbar auth state", error);
      if (active && !authEventReceived) setAuthReady(true);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
      window.removeEventListener("focus", refreshAuthState);
      document.removeEventListener("visibilitychange", refreshAuthState);
    };
  }, []);

  useEffect(() => {
    if (!authUserId) {
      setSubscription(null);
      return;
    }
    const maybeSupabase = createClient();
    if (!maybeSupabase) {
      setSubscription(null);
      return;
    }
    const supabase = maybeSupabase;
    let active = true;

    async function loadProfile() {
      const [profileResult, pricingResult] = await Promise.all([
        supabase.from("profiles")
          .select("role, plan_tier, business_name, monthly_docs_count, usage_month, subscription_end_date")
          .eq("id", authUserId)
          .maybeSingle(),
        supabase.from("site_settings").select("value").eq("key", "pricing").maybeSingle(),
      ]);
      if (pricingResult.error) console.error("Could not load published pricing limits", pricingResult.error);
      const pricing = pricingResult.data?.value as { freeMonthlyExports?: unknown } | null;
      if (typeof pricing?.freeMonthlyExports === "number" && Number.isInteger(pricing.freeMonthlyExports) && pricing.freeMonthlyExports >= 0 && active) {
        setFreeLimit(pricing.freeMonthlyExports);
      }
      if (profileResult.error) {
        console.error("Could not load navbar subscription", profileResult.error);
        if (active) setSubscription(null);
        return;
      }
      if (active) setSubscription(profileResult.data as typeof subscription);
    }

    void loadProfile().catch((error: unknown) => {
      console.error("Could not load navbar profile", error);
      if (active) setSubscription(null);
    });
    return () => {
      active = false;
    };
  }, [authUserId]);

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

  async function handleSignOut() {
    const supabase = createClient();
    if (!supabase) return;
    setSigningOut(true);
    setSignOutError("");
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        console.error("Could not sign out", error);
        setSignOutError(locale === "ar" ? "تعذر تسجيل الخروج. حاول مرة أخرى." : "Could not sign out. Please try again.");
        return;
      }
      setOpen(false);
    } catch (error) {
      console.error("Could not sign out", error);
      setSignOutError(locale === "ar" ? "تعذر تسجيل الخروج. حاول مرة أخرى." : "Could not sign out. Please try again.");
    } finally {
      setSigningOut(false);
    }
  }

  const prefix = locale === "en" ? "/en" : "";
  const usageCount =
    subscription?.usage_month === currentMonth ? subscription.monthly_docs_count : 0;
  const isPro = subscription?.plan_tier === "pro" &&
    (!subscription.subscription_end_date || new Date(subscription.subscription_end_date).getTime() > now);
  const canAccessAdmin = authReady && Boolean(authUserId) && isAdminAccessRole(subscription?.role);

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/90 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <Link href={prefix || "/"}><BrandLogo locale={locale} /></Link>
          <nav className="hidden items-center gap-7 text-sm font-semibold md:flex">
            <a href={`${prefix}/#builder`} className="nav-link">{t.navBuilder}</a>
            <Link href={`${prefix}/pricing`} className="nav-link">{t.navPricing}</Link>
            <Link href={`${prefix}/dashboard`} className="nav-link">{t.navDashboard}</Link>
            {authUserId && <Link href={`${prefix}/dashboard#whats-new`} className="nav-link">{locale === "ar" ? "ما الجديد؟" : "What's new?"}</Link>}
          </nav>
          <div className="flex items-center gap-2">
            <Link
              href={locale === "ar" ? "/en" : "/"}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              {locale === "ar" ? "English" : "العربية"}
            </Link>
            <button onClick={toggleTheme} className="icon-button" aria-label="Toggle theme">
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            {canAccessAdmin && (
              <Link
                href="/admin"
                className="hidden items-center gap-2 rounded-xl border border-amber-300 bg-gradient-to-r from-amber-50 to-emerald-50 px-3 py-2 text-xs font-bold text-slate-800 shadow-sm transition hover:border-amber-400 dark:border-amber-700 dark:from-amber-950/60 dark:to-emerald-950/60 dark:text-slate-100 sm:inline-flex"
              >
                <ShieldCheck size={15} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <span>{locale === "ar" ? "لوحة الإدارة" : "Admin"}</span>
                <span className="rounded-md bg-white/80 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-emerald-800 dark:bg-slate-900/80 dark:text-emerald-200">
                  {subscription.role}
                </span>
              </Link>
            )}
            {authReady && authUserId && subscription && (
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
            )}
            {authReady && authUserId ? (
              <details className="relative hidden sm:block">
                <summary className="flex max-w-56 cursor-pointer list-none items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                  <span className="max-w-32 truncate">{subscription?.business_name || authUserDisplayName || (locale === "ar" ? "حسابي" : "My account")}</span>
                  <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[9px] font-black text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                    {isPro ? "PRO" : "FREE"}
                  </span>
                </summary>
                <div className="absolute end-0 top-full z-50 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                  <Link href={`${prefix}/dashboard`} className="block rounded-xl px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                    {locale === "ar" ? "لوحة التحكم" : "Dashboard"}
                  </Link>
                  {canAccessAdmin && (
                    <Link href="/admin" className="block rounded-xl px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                      {locale === "ar" ? "لوحة الإدارة" : "Admin"}
                    </Link>
                  )}
                  <button
                    onClick={() => void handleSignOut()}
                    disabled={signingOut}
                    className="block w-full rounded-xl px-3 py-2 text-start text-sm text-red-700 hover:bg-red-50 disabled:opacity-60 dark:text-red-300 dark:hover:bg-red-950"
                  >
                    {signingOut ? (locale === "ar" ? "جارٍ الخروج..." : "Signing out...") : locale === "ar" ? "تسجيل الخروج" : "Sign out"}
                  </button>
                </div>
              </details>
            ) : authReady ? (
              <button onClick={() => setAuthOpen(true)} className="primary-button hidden sm:inline-flex">
                {t.login}
              </button>
            ) : null}
            <button onClick={() => setOpen(!open)} className="icon-button md:hidden" aria-label="Menu">
              {open ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>
        {open && (
          <div className="border-t border-slate-200 bg-white px-4 py-4 md:hidden dark:border-slate-800 dark:bg-slate-950">
            <div className="flex flex-col gap-3">
              <a href={`${prefix}/#builder`} onClick={() => setOpen(false)} className="nav-link">{t.navBuilder}</a>
              <Link href={`${prefix}/pricing`} onClick={() => setOpen(false)} className="nav-link">{t.navPricing}</Link>
              <Link href={`${prefix}/dashboard`} onClick={() => setOpen(false)} className="nav-link">{t.navDashboard}</Link>
              {authUserId && <Link href={`${prefix}/dashboard#whats-new`} onClick={() => setOpen(false)} className="nav-link">{locale === "ar" ? "ما الجديد؟" : "What's new?"}</Link>}
              {canAccessAdmin && (
                <Link
                  href="/admin"
                  onClick={() => setOpen(false)}
                  className="flex items-center justify-between rounded-xl border border-amber-300 bg-gradient-to-r from-amber-50 to-emerald-50 p-3 text-sm font-bold text-slate-800 dark:border-amber-700 dark:from-amber-950/60 dark:to-emerald-950/60 dark:text-slate-100"
                >
                  <span className="flex items-center gap-2">
                    <ShieldCheck size={16} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    {locale === "ar" ? "لوحة الإدارة" : "Admin"}
                  </span>
                  <span className="rounded-md bg-white/80 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-emerald-800 dark:bg-slate-900/80 dark:text-emerald-200">
                    {subscription.role}
                  </span>
                </Link>
              )}
              {subscription && (
                <Link href={`${prefix}/pricing`} className="rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                  {isPro ? "احترافي • PRO 👑" : "مجاني • FREE"} · {isPro ? "فواتير بلا حدود" : `${usageCount}/${freeLimit}`}
                  {subscription.subscription_end_date && (
                    <span className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                      <CalendarDays size={13} />
                      {new Date(subscription.subscription_end_date).toLocaleDateString(locale === "ar" ? "ar-SA" : "en-US")}
                    </span>
                  )}
                  <p className="px-2 text-xs text-slate-500">{subscription.business_name || authUserDisplayName || (locale === "ar" ? "حسابي" : "My account")}</p>
                </Link>
              )}
              {authReady && (
                authUserId ? (
                  <button
                    onClick={handleSignOut}
                    disabled={signingOut}
                    className="secondary-button justify-center"
                  >
                    {signingOut ? (locale === "ar" ? "جارٍ الخروج..." : "Signing out...") : locale === "ar" ? "تسجيل الخروج" : "Sign out"}
                  </button>
                ) : (
                  <button onClick={() => { setAuthOpen(true); setOpen(false); }} className="primary-button justify-center">
                    {t.login}
                  </button>
                )
              )}
            </div>
          </div>
        )}
      </header>
      {signOutError && <p role="alert" className="border-b border-red-200 bg-red-50 px-4 py-2 text-center text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">{signOutError}</p>}
      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} locale={locale} />
    </>
  );
}

