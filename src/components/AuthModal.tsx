"use client";

import { Mail, X } from "lucide-react";
import { FormEvent, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Locale } from "@/types/document";

type AuthStatus = {
  kind: "success" | "error";
  message: string;
};

export function AuthModal({
  open,
  onClose,
  locale,
}: {
  open: boolean;
  onClose: () => void;
  locale: Locale;
}) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [loading, setLoading] = useState(false);
  if (!open) return null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setStatus(null);

    try {
      const supabase = createClient();
      if (!supabase) {
        setStatus({
          kind: "error",
          message: locale === "ar" ? "خدمة الدخول غير مُعدة بعد." : "Authentication is not configured.",
        });
        return;
      }

      const hostname = window.location.hostname.toLowerCase();
      const isLocalhost = hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
      const origin = isLocalhost ? "https://qabdh.vercel.app" : window.location.origin;
      const callbackUrl = new URL("/auth/callback", origin);
      if (locale === "en") callbackUrl.searchParams.set("locale", "en");

      const normalizedEmail = email.trim().toLowerCase();
      const { error } = await supabase.auth.signInWithOtp({
        email: normalizedEmail,
        options: {
          emailRedirectTo: callbackUrl.toString(),
          shouldCreateUser: true,
        },
      });

      if (error) {
        const redirectError = /redirect.*(not allowed|allow list)/i.test(error.message);
        const rateLimitError = /rate.?limit/i.test(error.message);
        setStatus({
          kind: "error",
          message:
            locale === "ar"
              ? redirectError
                ? "رابط العودة غير مسموح في إعدادات تسجيل الدخول. تواصل مع الدعم."
                : rateLimitError
                  ? "وصلنا الحد المؤقت لرسائل الدخول. انتظر قليلاً ثم حاول مرة أخرى."
                  : `تعذر إرسال رابط الدخول: ${error.message}`
              : redirectError
                ? "The sign-in redirect URL is not allowed. Please contact support."
                : rateLimitError
                  ? "The temporary email sending limit was reached. Please wait a while and try again."
                  : `Could not send the sign-in link: ${error.message}`,
        });
        return;
      }

      setEmail(normalizedEmail);
      setStatus({
        kind: "success",
        message:
          locale === "ar"
            ? "أرسلنا رابط الدخول إلى بريدك. افتح الرسالة واضغط «تسجيل الدخول»؛ سيعيدك الرابط إلى قَـبْـض."
            : "We sent a sign-in link to your email. Open the message and select “Sign in” to return to Qabdh.",
      });
    } catch (error) {
      setStatus({
        kind: "error",
        message:
          error instanceof Error
            ? error.message
            : locale === "ar"
              ? "تعذر الاتصال بخدمة الدخول. حاول مرة أخرى."
              : "Could not reach the authentication service. Please try again.",
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold">{locale === "ar" ? "دخول آمن" : "Secure sign in"}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {locale === "ar" ? "رابط آمن يصلك على بريدك الإلكتروني" : "A secure link sent to your email"}
            </p>
          </div>
          <button onClick={onClose} className="icon-button" aria-label="Close"><X size={18} /></button>
        </div>
        <form onSubmit={submit} className="mt-6">
          <label className="field-label" htmlFor="auth-email">{locale === "ar" ? "البريد الإلكتروني" : "Email"}</label>
          <div className="relative mt-2">
            <Mail className="absolute start-3 top-3.5 text-slate-400" size={18} />
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              autoCapitalize="none"
              dir="ltr"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="field-input ps-10"
            />
          </div>
          <button type="submit" disabled={loading} className="primary-button mt-4 w-full justify-center">
            {loading ? (locale === "ar" ? "جارٍ الإرسال..." : "Sending...") : locale === "ar" ? "إرسال رابط الدخول" : "Send sign-in link"}
          </button>
        </form>
        {status && (
          <p
            role={status.kind === "error" ? "alert" : "status"}
            className={`mt-4 rounded-xl p-3 text-sm ${
              status.kind === "error"
                ? "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200"
                : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
            }`}
          >
            {status.message}
          </p>
        )}
      </div>
    </div>
  );
}

