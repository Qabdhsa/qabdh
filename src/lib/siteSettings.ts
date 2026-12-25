import { createClient } from "@supabase/supabase-js";

export interface PublicSiteSettings {
  content: {
    ar: { heroTitle: string; heroSubtitle: string; ctaText: string };
    en: { heroTitle: string; heroSubtitle: string; ctaText: string };
  };
  pricing: { monthly: number; yearly: number; freeMonthlyExports: number };
  promoBanner: { enabled: boolean; textAr: string; textEn: string };
  integrations: { googleAnalyticsId: string; tiktokPixelId: string; adsenseId: string; customCss: string };
  featureFlags: { aiSmartFill: boolean; maintenanceMode: boolean };
}

export const defaultSiteSettings: PublicSiteSettings = {
  content: {
    ar: {
      heroTitle: "سعّر شغلك وأرسل فاتورتك للعميل في 15 ثانية",
      heroSubtitle: "بدلاً من إرسال الأسعار برسالة نصية عادية؛ صمّم عرض سعر رسمي أو فاتورة بشعارك ورقم الآيبان وأرسلها واتساب بضغطة زر من جوالك.",
      ctaText: "ابدأ مجاناً",
    },
    en: {
      heroTitle: "Price your work and send an invoice in 15 seconds",
      heroSubtitle: "Create a professional quote or invoice with your branding and payment details, then share it on WhatsApp in one tap.",
      ctaText: "Start for free",
    },
  },
  pricing: { monthly: 29, yearly: 199, freeMonthlyExports: 3 },
  promoBanner: { enabled: false, textAr: "", textEn: "" },
  integrations: { googleAnalyticsId: "", tiktokPixelId: "", adsenseId: "", customCss: "" },
  featureFlags: { aiSmartFill: true, maintenanceMode: false },
};

function asObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}

function asText(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function mergeSettings(rows: Array<{ key: string; value: unknown }>): PublicSiteSettings {
  const values = new Map(rows.map((row) => [row.key, asObject(row.value)]));
  const content = values.get("content") ?? {};
  const ar = asObject(content.ar);
  const en = asObject(content.en);
  const pricing = values.get("pricing") ?? {};
  const promo = values.get("promo_banner") ?? {};
  const integrations = values.get("integrations") ?? {};
  const flags = values.get("feature_flags") ?? {};
  return {
    content: {
      ar: {
        heroTitle: asText(ar.heroTitle, defaultSiteSettings.content.ar.heroTitle),
        heroSubtitle: asText(ar.heroSubtitle, defaultSiteSettings.content.ar.heroSubtitle),
        ctaText: asText(ar.ctaText, defaultSiteSettings.content.ar.ctaText),
      },
      en: {
        heroTitle: asText(en.heroTitle, defaultSiteSettings.content.en.heroTitle),
        heroSubtitle: asText(en.heroSubtitle, defaultSiteSettings.content.en.heroSubtitle),
        ctaText: asText(en.ctaText, defaultSiteSettings.content.en.ctaText),
      },
    },
    pricing: {
      monthly: asNumber(pricing.monthly, defaultSiteSettings.pricing.monthly),
      yearly: asNumber(pricing.yearly, defaultSiteSettings.pricing.yearly),
      freeMonthlyExports: asNumber(pricing.freeMonthlyExports, defaultSiteSettings.pricing.freeMonthlyExports),
    },
    promoBanner: {
      enabled: promo.enabled === true,
      textAr: asText(promo.textAr, ""),
      textEn: asText(promo.textEn, ""),
    },
    integrations: {
      googleAnalyticsId: asText(integrations.googleAnalyticsId, ""),
      tiktokPixelId: asText(integrations.tiktokPixelId, ""),
      adsenseId: asText(integrations.adsenseId, ""),
      customCss: asText(integrations.customCss, "").replace(/<\/style/gi, ""),
    },
    featureFlags: {
      aiSmartFill: flags.aiSmartFill !== false,
      maintenanceMode: flags.maintenanceMode === true,
    },
  };
}

export async function getPublicSiteSettings(): Promise<PublicSiteSettings> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    console.error("Public site settings unavailable: Supabase service credentials are missing");
    return defaultSiteSettings;
  }

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data, error } = await supabase
    .from("site_settings")
    .select("key,value")
    .in("key", ["content", "pricing", "promo_banner", "integrations", "feature_flags"]);
  if (error) {
    console.error("Public site settings query failed", error);
    return defaultSiteSettings;
  }

  const rows = data as Array<{ key: string; value: unknown }>;
  const merged = mergeSettings(rows);
  merged.integrations.googleAnalyticsId = /^[A-Z0-9-]{5,32}$/.test(merged.integrations.googleAnalyticsId) ? merged.integrations.googleAnalyticsId : "";
  merged.integrations.tiktokPixelId = /^[A-Za-z0-9_-]{5,64}$/.test(merged.integrations.tiktokPixelId) ? merged.integrations.tiktokPixelId : "";
  merged.integrations.adsenseId = /^ca-pub-\d{8,20}$/.test(merged.integrations.adsenseId) ? merged.integrations.adsenseId : "";
  return merged;
}
