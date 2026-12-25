"use client";

import { Mail, X } from "lucide-react";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type { Locale } from "@/types/document";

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
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState("");
  if (!open) return null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setStatus("");
    if (!isSupabaseConfigured()) {
      setStatus(locale === "ar" ? "خدمة الدخول غير مُعدة بعد." : "Authentication is not configured.");
      setLoading(false);
      return;
    }
    const supabase = createClient();
    const { error } = await supabase!.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        shouldCreateUser: true,
      },
    });
    setStatus(
      error
        ? error.message
        : locale === "ar"
          ? "تم إرسال رابط ورمز تحقق من 6 أرقام إلى بريدك."
          : "A sign-in link and 6-digit code were sent to your email.",
    );
    if (!error) setOtpSent(true);
    setLoading(false);
  }

  async function verifyCode(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{6}$/.test(otp)) {
      setStatus(locale === "ar" ? "اكتب رمز التحقق المكوّن من 6 أرقام." : "Enter the 6-digit verification code.");
      return;
    }
    setLoading(true);
    setStatus("");
    const supabase = createClient();
    if (!supabase) {
      setStatus(locale === "ar" ? "خدمة الدخول غير مُعدة بعد." : "Authentication is not configured.");
      setLoading(false);
      return;
    }
    const { error } = await supabase.auth.verifyOtp({
      email,
      token: otp,
      type: "email",
    });
    if (error) {
      setStatus(error.message);
      setLoading(false);
      return;
    }
    router.push("/dashboard");
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold">{locale === "ar" ? "دخول آمن" : "Secure sign in"}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {locale === "ar" ? "رابط سحري بدون كلمة مرور" : "Passwordless magic link"}
            </p>
          </div>
          <button onClick={onClose} className="icon-button" aria-label="Close"><X size={18} /></button>
        </div>
        <form onSubmit={submit} className="mt-6">
          <label className="field-label" htmlFor="auth-email">{locale === "ar" ? "البريد الإلكتروني" : "Email"}</label>
          <div className="relative mt-2">
            <Mail className="absolute start-3 top-3.5 text-slate-400" size={18} />
            <input id="auth-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="field-input ps-10" />
          </div>
          <button disabled={loading} className="primary-button mt-4 w-full justify-center">
            {loading ? "..." : locale === "ar" ? "إرسال رابط الدخول" : "Send sign-in link"}
          </button>
        </form>
        {otpSent && (
          <form onSubmit={verifyCode} className="mt-5 border-t border-slate-200 pt-5 dark:border-slate-700">
            <label className="field-label" htmlFor="auth-otp">
              {locale === "ar" ? "رمز التحقق من 6 أرقام" : "6-digit verification code"}
            </label>
            <input
              id="auth-otp"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={otp}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))}
              className="field-input mt-2 text-center text-lg tracking-[0.35em]"
              placeholder="000000"
            />
            <button disabled={loading} className="primary-button mt-3 w-full justify-center">
              {loading ? "..." : locale === "ar" ? "تأكيد الرمز" : "Verify code"}
            </button>
          </form>
        )}
        {status && <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{status}</p>}
      </div>
    </div>
  );
}

