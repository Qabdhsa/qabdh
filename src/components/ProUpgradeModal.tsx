"use client";

import { Check, Crown, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Locale } from "@/types/document";

export function ProUpgradeModal({ locale }: { locale: Locale }) {
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<"monthly" | "yearly">("monthly");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ plan?: "monthly" | "yearly" }>).detail;
      setPlan(detail?.plan ?? "monthly");
      setOpen(true);
      setError("");
    };
    window.addEventListener("qabdh-open-pro", handler);
    return () => window.removeEventListener("qabdh-open-pro", handler);
  }, []);

  async function checkout() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, locale }),
      });
      const result = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !result.url) throw new Error(result.error ?? "Checkout unavailable");
      window.location.assign(result.url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Checkout unavailable");
      setLoading(false);
    }
  }

  if (!open) return null;
  const ar = locale === "ar";
  const features = ar
    ? ["فواتير وعروض أسعار بلا حدود", "إزالة شعار قَـبْـض بالكامل", "حفظ بيانات عملائك وفواتيرك", "تخصيص هوية فاتورتك"]
    : ["Unlimited invoices and quotations", "Remove Qabdh watermark", "Cloud documents and clients", "Custom document identity"];
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-slate-950/70 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg rounded-3xl border border-white/10 bg-white p-6 shadow-2xl dark:bg-slate-950">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
              <Crown size={24} />
            </div>
            <h2 className="text-2xl font-black">{ar ? "ابدأ مع قَـبْـض احترافي" : "Go Pro with Qabdh"}</h2>
            <p className="mt-2 text-sm text-slate-500">
              {ar ? "وثائق أقوى، هوية متكاملة، وحفظ كل شيء في السحابة." : "Stronger documents, complete branding, and cloud storage."}
            </p>
          </div>
          <button onClick={() => setOpen(false)} className="icon-button" aria-label="Close"><X size={20} /></button>
        </div>
        <div className="mt-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
          <button onClick={() => setPlan("monthly")} className={`rounded-lg px-3 py-2 text-sm font-bold ${plan === "monthly" ? "bg-white shadow dark:bg-slate-800" : ""}`}>
            {ar ? "29 ر.س / شهرياً" : "29 SAR / month"}
          </button>
          <button onClick={() => setPlan("yearly")} className={`rounded-lg px-3 py-2 text-sm font-bold ${plan === "yearly" ? "bg-white shadow dark:bg-slate-800" : ""}`}>
            {ar ? "199 ر.س / سنوياً" : "199 SAR / year"}
          </button>
        </div>
        <ul className="mt-5 grid gap-3 text-sm">
          {features.map((feature) => (
            <li key={feature} className="flex items-center gap-2"><Check size={17} className="text-emerald-600" />{feature}</li>
          ))}
        </ul>
        <button onClick={checkout} disabled={loading} className="primary-button mt-6 w-full justify-center">
          {loading ? "..." : ar ? "متابعة إلى الدفع الآمن" : "Continue to secure checkout"}
        </button>
        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}

