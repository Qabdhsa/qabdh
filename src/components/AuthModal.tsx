"use client";

import { LoaderCircle, Mail, X } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { decryptAuthHandoff, type EncryptedAuthHandoff } from "@/lib/auth-handoff-crypto";
import { createClient } from "@/lib/supabase/client";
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
  const [handoffEmail, setHandoffEmail] = useState<string | null>(null);
  const [waitingForHandoff, setWaitingForHandoff] = useState(false);
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState<number | null>(null);
  const [resendReady, setResendReady] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const router = useRouter();

  useEffect(() => {
    if (!open || resendAt === null) return;

    const updateCountdown = () => {
      const remaining = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
      setRemainingSeconds(remaining);
      setResendReady(remaining === 0);
    };
    updateCountdown();
    const interval = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(interval);
  }, [open, resendAt]);

  useEffect(() => {
    if (!open || !waitingForHandoff || !handoffToken || !handoffEmail) return;

    const token = handoffToken;
    const expectedEmail = handoffEmail;
    let cancelled = false;

    async function pollForHandoff() {
      const expiresAt = Date.now() + 8 * 60 * 1000;
      let pollDelay = 2000;
      try {
        while (!cancelled && Date.now() < expiresAt) {
          const response = await fetch("/api/auth/handoff", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "poll", token }),
          });

          if (cancelled) return;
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
            setHandoffEmail(null);
            await cancelHandoff(token);
            return;
          }
          if (!response.ok) throw new Error(`Auth handoff polling failed (${response.status})`);

          const result: unknown = await response.json();
          if (!isHandoffPollResponse(result)) throw new Error("Invalid auth handoff response");
          if (result.status === "ready") {
            const payload = await decryptAuthHandoff(token, result.encryptedSession);
            if (payload.email.toLowerCase() !== expectedEmail) {
              throw new Error("The sign-in link belongs to a different email");
            }

            const supabase = createClient();
            if (!supabase) throw new Error("Authentication is not configured");
            const { data: userData, error: userError } = await supabase.auth.getUser(payload.accessToken);
            if (userError) throw userError;
            if (
              !userData.user ||
              userData.user.email?.toLowerCase() !== expectedEmail ||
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
            setHandoffEmail(null);
            setSentEmail(null);
            setResendAt(null);
            setResendReady(false);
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
                ? "انتهت صلاحية رابط الدخول. أرسل رابطاً جديداً لمتابعة الدخول. وإذا فتحته على جهاز آخر، اترك هذه الصفحة مفتوحة ليكتمل الدخول هنا."
                : "The sign-in link expired. Send a new link to continue. If you open it on another device, keep this page open to finish signing in here.",
          });
          setWaitingForHandoff(false);
          setHandoffToken(null);
          setHandoffEmail(null);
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
        setHandoffEmail(null);
        await cancelHandoff(token);
      }
    }

    void pollForHandoff();
    return () => {
      cancelled = true;
    };
  }, [handoffEmail, handoffToken, locale, onClose, open, router, waitingForHandoff]);

  if (!open) return null;

  async function sendSignInLink() {
    setLoading(true);
    setStatus(null);
    let pendingToken: string | null = null;

    try {
      const hostname = window.location.hostname.toLowerCase();
      const isLocalhost = hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
      const origin = isLocalhost
        ? process.env.NEXT_PUBLIC_SITE_URL ?? window.location.origin
        : window.location.origin;
      const callbackUrl = new URL("/auth/callback", origin);
      callbackUrl.searchParams.set("locale", locale);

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
        await cancelHandoff(token);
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

      const sendResponse = await fetch("/api/auth/send-magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: normalizedEmail,
          locale,
          redirectTo: callbackUrl.toString(),
        }),
      });
      if (!sendResponse.ok) {
        await cancelHandoff(token);
        const result: unknown = await sendResponse.json().catch(() => null);
        const errorCode =
          typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
            ? result.error
            : "";
        const message =
          sendResponse.status === 429
            ? locale === "ar"
              ? "أرسلت رابطاً قبل قليل. تقدر تطلب رابطاً جديداً بعد انتهاء العدّ التنازلي."
              : "A link was sent recently. You can request another when the countdown ends."
            : errorCode === "email_delivery_failed"
              ? locale === "ar"
                ? "تعذر تسليم الرسالة الآن. تحقق من البريد وحاول مرة أخرى بعد قليل."
                : "We couldn't deliver the email right now. Check the address and try again shortly."
              : locale === "ar"
                ? "خدمة تسجيل الدخول غير متاحة الآن. حاول مرة أخرى بعد قليل."
                : "Sign-in is temporarily unavailable. Please try again shortly.";
        setStatus({ kind: "error", message });
        return;
      }

      setEmail(email.trim());
      setHandoffToken(token);
      setHandoffEmail(normalizedEmail);
      setWaitingForHandoff(true);
      setSentEmail(email.trim());
      setResendReady(false);
      setResendAt(Date.now() + 60 * 1000);
      if (handoffToken) await cancelHandoff(handoffToken);
      setStatus({
        kind: "success",
        message:
          locale === "ar"
            ? "أرسلنا رابط الدخول الآمن إلى:"
            : "Your secure sign-in link was sent to:",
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

  function submit(event: FormEvent) {
    event.preventDefault();
    void sendSignInLink();
  }

  function closeModal() {
    if (handoffToken) void cancelHandoff(handoffToken);
    setWaitingForHandoff(false);
    setHandoffToken(null);
    setHandoffEmail(null);
    setSentEmail(null);
    setResendAt(null);
    setResendReady(false);
    setRemainingSeconds(0);
    setStatus(null);
    onClose();
  }

  function changeEmail() {
    if (handoffToken) void cancelHandoff(handoffToken);
    setWaitingForHandoff(false);
    setHandoffToken(null);
    setHandoffEmail(null);
    setSentEmail(null);
    setResendAt(null);
    setResendReady(false);
    setRemainingSeconds(0);
    setStatus(null);
    setEmail("");
  }

  const normalizedEmail = email.trim().toLowerCase();
  const sentEmailNormalized = sentEmail?.trim().toLowerCase();
  const canSendNewEmail = !sentEmail || normalizedEmail !== sentEmailNormalized;
  const canResend = sentEmailNormalized === normalizedEmail && resendReady;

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
              disabled={loading}
            />
          </div>
          {canSendNewEmail && (
            <button type="submit" disabled={loading} className="primary-button mt-4 w-full justify-center">
              {loading && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}
              {loading
                ? locale === "ar" ? "جاري إرسال الرابط الآمن..." : "Sending your secure link..."
                : locale === "ar" ? "إرسال رابط الدخول" : "Send sign-in link"}
            </button>
          )}
          <p className="mt-3 text-center text-xs text-slate-500">
            {locale === "ar" ? "بدون كلمة مرور — سنرسل لك رابط دخول فوري وآمن" : "No password — we’ll email you a secure sign-in link"}
          </p>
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
        {sentEmail && sentEmailNormalized === normalizedEmail && (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
            <p className="font-bold" dir="ltr">{sentEmail}</p>
            <p className="mt-1 text-xs">
              {locale === "ar" ? "افتح بريدك واضغط رابط الدخول. يمكنك فتح:" : "Open your inbox and use the sign-in link. Open:"}
            </p>
            <div className="mt-2 flex justify-center gap-3 text-xs font-semibold">
              <a href="https://mail.google.com" target="_blank" rel="noreferrer" className="underline">Gmail</a>
              <a href="https://outlook.live.com/mail" target="_blank" rel="noreferrer" className="underline">Outlook</a>
              <a href={`mailto:${encodeURIComponent(sentEmail)}`} className="underline">{locale === "ar" ? "تطبيق البريد" : "Mail app"}</a>
            </div>
          </div>
        )}
        {sentEmail && sentEmailNormalized === normalizedEmail && !resendReady && (
          <p className="mt-3 text-center text-xs text-slate-500" role="status">
            {locale === "ar"
              ? `يمكنك إعادة إرسال الرابط بعد ${remainingSeconds} ثانية`
              : `You can resend the link in ${remainingSeconds}s`}
          </p>
        )}
        {canResend && (
          <button
            type="button"
            onClick={() => void sendSignInLink()}
            disabled={loading}
            className="secondary-button mt-3 w-full justify-center"
          >
            {loading
              ? locale === "ar"
                ? "جارٍ الإرسال..."
                : "Sending..."
              : locale === "ar"
                ? "إعادة إرسال الرابط"
                : "Resend link"}
          </button>
        )}
        {sentEmail && sentEmailNormalized === normalizedEmail && (
          <button type="button" onClick={changeEmail} className="mt-3 w-full text-center text-sm font-semibold text-slate-600 underline dark:text-slate-300">
            {locale === "ar" ? "تعديل البريد الإلكتروني" : "Change email"}
          </button>
        )}
      </div>
    </div>
  );
}

