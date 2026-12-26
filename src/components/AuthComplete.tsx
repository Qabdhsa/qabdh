"use client";

import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type CompletionState = "processing" | "sent" | "error";

type HandoffResponse =
  | { status: "same_device"; email: string }
  | { status: "handoff_sent" };

const emailOtpTypes = ["signup", "invite", "magiclink", "recovery", "email_change", "email"] as const;
type EmailOtpType = (typeof emailOtpTypes)[number];

type AuthCompletion =
  | { locale: "ar" | "en"; destination: string }
  | { locale: "ar" | "en"; state: "sent"; message: string };

function callbackErrorMessage(locale: "ar" | "en", error: string): string {
  if (error === "handoff_expired") {
    return locale === "ar"
      ? "انتهت مهلة انتظار الكمبيوتر. ارجع إليه واطلب رابط دخول جديداً."
      : "The computer sign-in request expired. Return to it and request a new link.";
  }
  if (error === "email_mismatch") {
    return locale === "ar"
      ? "هذا الرابط لا يطابق البريد الذي طلب الدخول. ارجع للكمبيوتر واطلب رابطاً جديداً."
      : "This link does not match the email that requested sign-in. Request a new link from the computer.";
  }
  return locale === "ar"
    ? "ما قدرنا نكمل تسجيل الدخول. ارجع إلى قَـبْـض واطلب رابطاً جديداً."
    : "We couldn't finish signing in. Return to Qabdh and request a new link.";
}

function isEmailOtpType(type: string | null): type is EmailOtpType {
  return type !== null && emailOtpTypes.some((emailOtpType) => emailOtpType === type);
}

function isHandoffResponse(value: unknown): value is HandoffResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "status" in value &&
    (value.status === "same_device" || value.status === "handoff_sent")
  );
}

export function AuthComplete() {
  const router = useRouter();
  const [locale, setLocale] = useState<"ar" | "en">("ar");
  const [state, setState] = useState<CompletionState>("processing");
  const [message, setMessage] = useState("");
  const completionRef = useRef<Promise<AuthCompletion> | null>(null);
  const completionLocaleRef = useRef<"ar" | "en">("ar");

  useEffect(() => {
    let active = true;

    async function finishSignIn(): Promise<AuthCompletion> {
      const url = new URL(window.location.href);
      const currentLocale = url.searchParams.get("locale") === "en" ? "en" : "ar";
      completionLocaleRef.current = currentLocale;
      const handoffToken = url.searchParams.get("handoff");
      const fragment = new URLSearchParams(url.hash.slice(1));
      const accessToken = fragment.get("access_token");
      const refreshToken = fragment.get("refresh_token");
      const code = url.searchParams.get("code");
      const tokenHash = url.searchParams.get("token_hash");
      const type = url.searchParams.get("type");

      url.searchParams.delete("handoff");
      url.searchParams.delete("code");
      url.searchParams.delete("token_hash");
      url.searchParams.delete("type");
      url.hash = "";
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);

      const supabase = createClient();
      if (!supabase) throw new Error("Authentication is not configured");

      if (accessToken && refreshToken && handoffToken) {
        const response = await fetch("/api/auth/handoff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "complete",
            token: handoffToken,
            accessToken,
            refreshToken,
          }),
        });
        const result: unknown = await response.json();
        if (!response.ok) {
          const errorCode =
            typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
              ? result.error
              : "unknown";
          throw new Error(errorCode);
        }
        if (!isHandoffResponse(result)) throw new Error("invalid_handoff_response");

        if (result.status === "handoff_sent") {
          return {
            locale: currentLocale,
            state: "sent",
            message:
              currentLocale === "ar"
                ? "تم التحقق من بريدك. إذا طلبت رابط الدخول من جهاز آخر، ارجع إليه واترك صفحة الدخول مفتوحة ليكتمل الدخول تلقائياً. وإذا كنت تستخدم الجهاز نفسه، ارجع إلى الموقع وسيظهر حسابك مسجلاً."
                : "Your email is verified. If you requested the link on another device, return to it and keep its sign-in page open to finish signing in automatically. If you are on the device where you requested it, return to the site and your account should be signed in.",
          };
        }

        const { data, error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (error) throw error;
        if (!data.session?.user.email || data.session.user.email.toLowerCase() !== result.email.toLowerCase()) {
          await supabase.auth.signOut({ scope: "local" });
          throw new Error("email_mismatch");
        }

        const consumeResponse = await fetch("/api/auth/handoff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "consume", token: handoffToken }),
        });
        if (!consumeResponse.ok) console.error("Could not clear completed auth handoff");
        return {
          locale: currentLocale,
          destination: currentLocale === "en" ? "/en/dashboard" : "/dashboard",
        };
      }

      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) throw error;
      } else if (tokenHash && isEmailOtpType(type)) {
        const { error } = await supabase.auth.verifyOtp({
          token_hash: tokenHash,
          type,
        });
        if (error) throw error;
      } else {
        throw new Error("missing_auth_token");
      }

      return {
        locale: currentLocale,
        destination: currentLocale === "en" ? "/en/dashboard" : "/dashboard",
      };
    }

    if (!completionRef.current) completionRef.current = finishSignIn();
    void completionRef.current.then((result) => {
      if (!active) return;
      setLocale(result.locale);
      if ("destination" in result) {
        router.replace(result.destination);
        router.refresh();
      } else {
        setState(result.state);
        setMessage(result.message);
      }
    }).catch((error: unknown) => {
      console.error("Could not complete email sign-in", error);
      if (active) {
        const code = error instanceof Error ? error.message : "unknown";
        setState("error");
        setLocale(completionLocaleRef.current);
        setMessage(callbackErrorMessage(completionLocaleRef.current, code));
      }
    });

    return () => {
      active = false;
    };
  }, [router]);

  const isArabic = locale === "ar";

  return (
    <main
      className="grid min-h-screen place-items-center bg-slate-50 px-4 dark:bg-slate-950"
      dir={isArabic ? "rtl" : "ltr"}
      lang={locale}
    >
      <section className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl dark:border-slate-700 dark:bg-slate-900">
        {state === "processing" ? (
          <>
            <LoaderCircle className="mx-auto animate-spin text-emerald-600" size={36} aria-hidden="true" />
            <h1 className="mt-5 text-2xl font-bold text-slate-900 dark:text-white">
              {isArabic ? "جارٍ تأكيد تسجيل الدخول" : "Finishing sign in"}
            </h1>
            <p className="mt-3 text-slate-600 dark:text-slate-300">
              {isArabic ? "لحظات ونكمل لك الدخول..." : "Just a moment while we finish signing you in..."}
            </p>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              {state === "sent"
                ? isArabic
                  ? "تم التحقق بنجاح"
                  : "Email verified"
                : isArabic
                  ? "تعذر إكمال تسجيل الدخول"
                  : "Sign-in could not be completed"}
            </h1>
            <p className="mt-4 text-slate-600 dark:text-slate-300">{message}</p>
            <Link href={isArabic ? "/" : "/en"} className="primary-button mt-6">
              {isArabic ? "العودة إلى قَـبْـض" : "Back to Qabdh"}
            </Link>
          </>
        )}
      </section>
    </main>
  );
}
