"use client";

import { Mail, X } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { decryptAuthHandoff, type EncryptedAuthHandoff } from "@/lib/auth-handoff-crypto";
import { createClient, createEmailLinkClient } from "@/lib/supabase/client";
import type { Locale } from "@/types/document";

type AuthStatus = {
  kind: "success" | "error";
  message: string;
};

type HandoffPollResponse =
  | { status: "pending" }
  | { status: "ready"; encryptedSession: EncryptedAuthHandoff };

function createHandoffToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function isHandoffPollResponse(value: unknown): value is HandoffPollResponse {
  if (typeof value !== "object" || value === null || !("status" in value)) return false;
  if (value.status === "pending") return true;
  return (
    value.status === "ready" &&
    "encryptedSession" in value &&
    typeof value.encryptedSession === "object" &&
    value.encryptedSession !== null &&
    "iv" in value.encryptedSession &&
    typeof value.encryptedSession.iv === "string" &&
    "ciphertext" in value.encryptedSession &&
    typeof value.encryptedSession.ciphertext === "string"
  );
}

async function cancelHandoff(token: string): Promise<void> {
  try {
    const response = await fetch("/api/auth/handoff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel", token }),
    });
    if (!response.ok) console.error("Could not cancel auth handoff");
  } catch (error) {
    console.error("Could not reach auth handoff cancellation endpoint", error);
  }
}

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
  const [handoffToken, setHandoffToken] = useState<string | null>(null);
  const [waitingForHandoff, setWaitingForHandoff] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (!open || !waitingForHandoff || !handoffToken) return;

    const token = handoffToken;
    let cancelled = false;

    async function pollForHandoff() {
      const expiresAt = Date.now() + 30 * 60 * 1000;
      let pollDelay = 2000;
      try {
        while (!cancelled && Date.now() < expiresAt) {
          const response = await fetch("/api/auth/handoff", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "poll", token }),
          });

          if (response.status === 410) {
            setStatus({
              kind: "error",
              message:
                locale === "ar"
                  ? "انتهت صلاحية طلب الدخول. ارجع إلى الجهاز الذي طلبت منه الرابط وأرسل رابطاً جديداً. يفتح الرابط الحساب على الجهاز الذي تستخدمه، أو يكمل الدخول على الجهاز الآخر إذا أبقيت صفحة الدخول مفتوحة."
                  : "This sign-in request expired. Return to the device where you requested the link and send a new one. The link signs in the device where you open it, or completes sign-in on the other device if its sign-in page is still open.",
            });
            setWaitingForHandoff(false);
            setHandoffToken(null);
            await cancelHandoff(token);
            return;
          }
          if (!response.ok) throw new Error(`Auth handoff polling failed (${response.status})`);

          const result: unknown = await response.json();
          if (!isHandoffPollResponse(result)) throw new Error("Invalid auth handoff response");
          if (result.status === "ready") {
            const payload = await decryptAuthHandoff(token, result.encryptedSession);
            if (payload.email.toLowerCase() !== email.trim().toLowerCase()) {
              throw new Error("The sign-in link belongs to a different email");
            }

            const supabase = createClient();
            if (!supabase) throw new Error("Authentication is not configured");
            const { data: userData, error: userError } = await supabase.auth.getUser(payload.accessToken);
            if (userError) throw userError;
            if (
              !userData.user ||
              userData.user?.email?.toLowerCase() !== email.trim().toLowerCase() ||
              userData.user.id !== payload.userId
            ) {
              throw new Error("The verified email does not match the sign-in request");
            }

            const { error: sessionError } = await supabase.auth.setSession({
              access_token: payload.accessToken,
              refresh_token: payload.refreshToken,
            });
            if (sessionError) throw sessionError;

            try {
              const consumeResponse = await fetch("/api/auth/handoff", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "consume", token }),
              });
              if (!consumeResponse.ok) console.error("Could not clear completed auth handoff");
            } catch (error) {
              console.error("Could not reach auth handoff cleanup endpoint", error);
            }

            if (cancelled) return;
            setWaitingForHandoff(false);
            setHandoffToken(null);
            onClose();
            router.replace(locale === "en" ? "/en/dashboard" : "/dashboard");
            router.refresh();
            return;
          }

          await new Promise((resolve) => setTimeout(resolve, pollDelay));
          pollDelay = Math.min(Math.round(pollDelay * 1.5), 10000);
        }

        if (!cancelled) {
          setStatus({
            kind: "error",
            message:
              locale === "ar"
                ? "ما وصلنا تأكيد الدخول خلال 30 دقيقة. افتح الرابط على الجهاز الذي تفضّله؛ ولإكمال الدخول على جهاز آخر، اترك صفحة الدخول عليه مفتوحة."
                : "We haven't received confirmation within 30 minutes. Open the link on your preferred device; to finish sign-in on another device, keep its sign-in page open.",
          });
          setWaitingForHandoff(false);
          setHandoffToken(null);
          await cancelHandoff(token);
        }
      } catch (error) {
        if (cancelled) return;
        console.error("Could not complete cross-device sign-in", error);
        setStatus({
          kind: "error",
          message:
            locale === "ar"
              ? "تعذر إكمال الدخول على الكمبيوتر. أرسل رابطاً جديداً وحاول مرة أخرى."
              : "We couldn't finish sign-in on this computer. Send a new link and try again.",
        });
        setWaitingForHandoff(false);
        setHandoffToken(null);
        await cancelHandoff(token);
      }
    }

    void pollForHandoff();
    return () => {
      cancelled = true;
    };
  }, [email, handoffToken, locale, onClose, open, router, waitingForHandoff]);

  if (!open) return null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setStatus(null);
    setWaitingForHandoff(false);
    if (handoffToken) await cancelHandoff(handoffToken);
    setHandoffToken(null);
    let pendingToken: string | null = null;

    try {
      const supabase = createEmailLinkClient();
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
      const token = createHandoffToken();
      pendingToken = token;
      callbackUrl.searchParams.set("handoff", token);

      const startResponse = await fetch("/api/auth/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start", token, email: normalizedEmail }),
      });
      if (!startResponse.ok) {
        const message =
          startResponse.status === 429
            ? locale === "ar"
              ? "أرسلت طلبات دخول كثيرة. انتظر قليلاً ثم حاول مرة أخرى."
              : "Too many sign-in requests. Wait a moment and try again."
            : locale === "ar"
              ? "خدمة تسجيل الدخول غير متاحة الآن. حاول مرة أخرى بعد قليل."
              : "Sign-in is temporarily unavailable. Please try again shortly.";
        setStatus({ kind: "error", message });
        return;
      }

      const { error } = await supabase.auth.signInWithOtp({
        email: normalizedEmail,
        options: {
          emailRedirectTo: callbackUrl.toString(),
          shouldCreateUser: true,
        },
      });

      if (error) {
        await cancelHandoff(token);
        const redirectError = /redirect.*(not allowed|allow list)/i.test(error.message);
        const rateLimitError = /rate.?limit/i.test(error.message);
        setStatus({
          kind: "error",
          message:
            locale === "ar"
              ? redirectError
                ? "رابط العودة غير مسموح في إعدادات تسجيل الدخول. تواصل مع الدعم."
                : rateLimitError
                  ? "ما قدرنا نرسل لك رابط الدخول الآن. جرّب مرة ثانية لاحقاً."
                  : `تعذر إرسال رابط الدخول: ${error.message}`
              : redirectError
                ? "The sign-in redirect URL is not allowed. Please contact support."
                : rateLimitError
                  ? "We couldn't send your sign-in link just now. Please try again later."
                  : `Could not send the sign-in link: ${error.message}`,
        });
        return;
      }

      setEmail(normalizedEmail);
      setHandoffToken(token);
      setWaitingForHandoff(true);
      setStatus({
        kind: "success",
        message:
          locale === "ar"
            ? "أرسلنا رابط الدخول إلى بريدك. افتحه على نفس الجهاز لتسجيل الدخول عليه مباشرة. أو افتحه على جهاز آخر، واترك صفحة الدخول هذه مفتوحة ليكتمل الدخول هنا تلقائياً. صلاحية الطلب 30 دقيقة."
            : "We sent a sign-in link to your email. Open it on this device to sign in here, or open it on another device and keep this page open to finish signing in here automatically. This request is valid for 30 minutes.",
      });
    } catch (error) {
      console.error("Could not send the sign-in link", error);
      if (pendingToken) await cancelHandoff(pendingToken);
      setStatus({
        kind: "error",
        message:
          locale === "ar"
            ? "تعذر الاتصال بخدمة الدخول. حاول مرة أخرى."
            : "Could not reach the authentication service. Please try again.",
      });
    } finally {
      setLoading(false);
    }
  }

  function closeModal() {
    if (handoffToken) void cancelHandoff(handoffToken);
    setWaitingForHandoff(false);
    setHandoffToken(null);
    onClose();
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
          <button onClick={closeModal} className="icon-button" aria-label="Close"><X size={18} /></button>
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

