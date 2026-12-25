import type { Locale } from "@/types/document";

export function BrandLogo({ locale, compact = false }: { locale: Locale; compact?: boolean }) {
  const arabic = locale === "ar";
  return (
    <span className="inline-flex items-center gap-2" aria-label={arabic ? "قَـبْـض" : "QABDH"}>
      <svg
        viewBox="0 0 48 48"
        className={compact ? "h-8 w-8" : "h-10 w-10"}
        aria-hidden="true"
      >
        <rect x="3" y="3" width="42" height="42" rx="13" fill="#059669" />
        <path d="M15 31V17h10c5 0 8 2.8 8 7s-3 7-8 7h-4" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" />
        <path d="M21 17v14" fill="none" stroke="#D97706" strokeWidth="3" strokeLinecap="round" />
        <circle cx="35" cy="12" r="3" fill="#D97706" />
      </svg>
      <span className={arabic ? "brand-arabic" : "brand-english"}>
        {arabic ? "قَـبْـض" : "QABDH"}
      </span>
    </span>
  );
}

