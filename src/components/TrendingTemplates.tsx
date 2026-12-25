"use client";

import { Flame } from "lucide-react";
import { useEffect, useState } from "react";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type { Locale } from "@/types/document";

export interface TrendingTemplate {
  id: string;
  category_key: string;
  label_ar: string;
  label_en: string;
  prompt_ar: string;
  prompt_en: string;
  usage_count: number;
}

const fallbacks: TrendingTemplate[] = [
  {
    id: "brand_design",
    category_key: "brand_design",
    label_ar: "تصميم هوية بصرية",
    label_en: "Brand identity",
    prompt_ar: "عرض سعر لمتجر محمد لتصميم هوية بصرية بـ 1500 ريال وتعديلين مجانيين",
    prompt_en: "Quotation for Mohammed Store for visual identity design at 1500 SAR with two free revisions",
    usage_count: 0,
  },
  {
    id: "web_dev",
    category_key: "web_dev",
    label_ar: "تطوير موقع إلكتروني",
    label_en: "Website development",
    prompt_ar: "عرض سعر لمشروع متجر إلكتروني بتطوير موقع متجاوب بـ 4500 ريال والدفع على مرحلتين",
    prompt_en: "Quotation for ecommerce website development at 4500 SAR with two-stage payment",
    usage_count: 0,
  },
  {
    id: "photography",
    category_key: "photography",
    label_ar: "تصوير منتج",
    label_en: "Product photography",
    prompt_ar: "عرض سعر لتصوير 20 منتجاً بمبلغ 1800 ريال وتسليم الصور خلال 5 أيام",
    prompt_en: "Quotation for product photography of 20 items at 1800 SAR with delivery in 5 days",
    usage_count: 0,
  },
];

export function TrendingTemplates({
  locale,
  onSelect,
}: {
  locale: Locale;
  onSelect: (template: TrendingTemplate) => void;
}) {
  const [templates, setTemplates] = useState<TrendingTemplate[]>(fallbacks);

  useEffect(() => {
    async function load() {
      if (!isSupabaseConfigured()) return;
      const supabase = createClient();
      if (!supabase) return;
      const { data } = await supabase
        .from("popular_templates")
        .select("id, category_key, label_ar, label_en, prompt_ar, prompt_en, usage_count")
        .order("usage_count", { ascending: false })
        .limit(3);
      if (data?.length) setTemplates(data as TrendingTemplate[]);
    }
    load();
  }, []);

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <span className="trending-badge">
        <Flame size={14} />
        {locale === "ar" ? "الأكثر استخداماً" : "Trending"}
      </span>
      {templates.map((template) => (
        <button
          key={template.id}
          type="button"
          onClick={() => onSelect(template)}
          className="trend-chip"
          title={locale === "ar" ? template.label_ar : template.label_en}
        >
          {locale === "ar" ? template.label_ar : template.label_en}
        </button>
      ))}
    </div>
  );
}

