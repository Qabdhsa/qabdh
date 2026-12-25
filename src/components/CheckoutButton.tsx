"use client";

import type { Locale } from "@/types/document";

export function CheckoutButton({
  plan,
  locale,
  className = "primary-button",
}: {
  plan: "monthly" | "yearly";
  locale: Locale;
  className?: string;
}) {
  function openUpgrade() {
    window.dispatchEvent(new CustomEvent("qabdh-open-pro", { detail: { plan } }));
  }

  return (
    <div>
      <button onClick={openUpgrade} className={className}>
        {locale === "ar" ? "ترقية إلى احترافي" : "Upgrade to Pro"}
      </button>
    </div>
  );
}

