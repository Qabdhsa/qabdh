"use client";

/* eslint-disable react-hooks/set-state-in-effect */

import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LoaderCircle, LockKeyhole, Mail, UserRound, X } from "lucide-react";
import type { Locale } from "@/types/document";

type Step = "signin" | "signup" | "otp" | "forgot" | "reset";
type OtpType = "signup" | "recovery" | "magiclink";
type Feedback = { kind: "error" | "success"; message: string; action?: "signin" | "signup" };
type PendingAuth = { email: string; type: OtpType; resendAt: number };

const pendingStorageKey = "qabdh_pending_auth_otp";

function isPendingAuth(value: unknown): value is PendingAuth {
  if (typeof value !== "object" || value === null) return false;
  return (
    "email" in value && typeof value.email === "string" &&
    "type" in value && (value.type === "signup" || value.type === "recovery" || value.type === "magiclink") &&
    "resendAt" in value && typeof value.resendAt === "number"
  );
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
  const ar = locale === "ar";
  const router = useRouter();
  const [step, setStep] = useState<Step>("signin");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState("");
  const [otpType, setOtpType] = useState<OtpType>("signup");
  const [resendAt, setResendAt] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const verificationInFlight = useRef(false);

  useEffect(() => {
    const referralCode = new URLSearchParams(window.location.search).get("ref")?.trim().toUpperCase();
    if (referralCode && /^[A-F0-9]{6,32}$/.test(referralCode)) {
      localStorage.setItem("qabdh_referral_code", referralCode);
    }
  }, []);

  useEffect(() => {
    if (!open || step === "otp" || step === "reset") return;
    try {
      const saved = localStorage.getItem(pendingStorageKey);
      if (!saved) return;
      const pending: unknown = JSON.parse(saved);
      if (!isPendingAuth(pending)) {
        localStorage.removeItem(pendingStorageKey);
        return;
      }
      setEmail(pending.email);
      setOtpType(pending.type);
      setResendAt(pending.resendAt);
      setStep("otp");
      setFeedback(null);
    } catch (error) {
      console.error("Could not restore pending auth verification", error);
    }
  }, [open, step]);

  useEffect(() => {
    if (!resendAt) {
      setRemainingSeconds(0);
      return;
    }
    const updateCountdown = () => {
      setRemainingSeconds(Math.max(0, Math.ceil((resendAt - Date.now()) / 1000)));
    };
    updateCountdown();
    const interval = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(interval);
  }, [resendAt]);

  if (!open) return null;

  function setPendingOtp(nextEmail: string, type: OtpType, seconds: number) {
    const normalizedEmail = nextEmail.trim().toLowerCase();
    const nextResendAt = Date.now() + Math.max(0, seconds) * 1000;
    const pending = { email: normalizedEmail, type, resendAt: nextResendAt } satisfies PendingAuth;
    localStorage.setItem(pendingStorageKey, JSON.stringify(pending));
    setEmail(normalizedEmail);
    setOtpType(type);
    setResendAt(nextResendAt);
  }

  async function postJson(path: string, payload: Record<string, unknown>) {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, locale }),
    });
    const result: unknown = await response.json().catch(() => null);
    return { response, result };
  }

  function getErrorCode(result: unknown): string {
    return typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
      ? result.error
      : "";
  }

  function messageForError(errorCode: string): string {
    if (errorCode === "rate_limited") {
      return ar ? "انتظر انتهاء العداد قبل طلب رمز جديد." : "Wait for the countdown before requesting another code.";
    }
    if (errorCode === "account_exists") {
      return ar ? "هذا البريد مسجل مسبقاً. سجّل الدخول بدلاً من إنشاء حساب جديد." : "This email is already registered. Sign in instead.";
    }
    if (errorCode === "account_pending") {
      return ar ? "لديك طلب تسجيل غير مكتمل. أدخل الرمز السابق أو أعد إرساله بعد انتهاء العداد." : "A signup is already pending. Enter the existing code or resend it when the countdown ends.";
    }
    if (errorCode === "email_not_confirmed") {
      return ar ? "لم يتم تأكيد البريد بعد. أكمل التحقق أو أعد إرسال رمز التسجيل." : "This email is not confirmed yet. Verify it or request a new signup code.";
    }
    if (errorCode === "invalid_or_expired_code") {
      return ar ? "الرمز غير صحيح أو انتهت صلاحيته. تحقق منه وحاول مجدداً." : "That code is invalid or expired. Check it and try again.";
    }
    if (errorCode === "invalid_credentials") {
      return ar ? "البريد أو كلمة المرور غير صحيحة." : "The email or password is incorrect.";
    }
    if (errorCode === "email_delivery_failed") {
      return ar ? "تعذر إرسال الرسالة الآن. حاول مجدداً بعد قليل." : "We couldn't send the email. Please try again shortly.";
    }
    return ar ? "تعذر إكمال الطلب. حاول مرة أخرى بعد قليل." : "We couldn't complete that request. Please try again shortly.";
  }

  async function startOtpFlow(type: OtpType, isResend = false) {
    setLoading(true);
    setFeedback(null);
    try {
      const isSignupFlow = type !== "recovery";
      const path = isSignupFlow ? "/api/auth/signup" : "/api/auth/forgot-password";
      const referralCode = type === "signup" ? localStorage.getItem("qabdh_referral_code") : null;
      const payload = isSignupFlow
        ? { email, password, fullName: type === "signup" ? fullName : undefined, referralCode: referralCode ?? undefined, resend: isResend }
        : { email };
      const { response, result } = await postJson(path, payload);
      const errorCode = getErrorCode(result);
      const cooldownFromResponse =
        typeof result === "object" && result !== null && "cooldownRemaining" in result &&
        typeof result.cooldownRemaining === "number"
          ? result.cooldownRemaining
          : 60;
      const responseOtpType =
        typeof result === "object" && result !== null && "verificationType" in result &&
        result.verificationType === "magiclink"
          ? "magiclink"
          : type;

      if (response.status === 429) {
        setPendingOtp(email, responseOtpType, cooldownFromResponse);
        setStep("otp");
        setFeedback({ kind: "error", message: messageForError(errorCode) });
        return;
      }
      if (!response.ok) {
        if (errorCode === "account_pending" || errorCode === "email_delivery_failed") {
          setPendingOtp(email, responseOtpType, cooldownFromResponse);
          setCode("");
          setStep("otp");
        }
        setFeedback({
          kind: "error",
          message: messageForError(errorCode),
          action: errorCode === "account_exists" ? "signin" : undefined,
        });
        return;
      }

      setPendingOtp(email, responseOtpType, cooldownFromResponse);
      setCode("");
      setStep("otp");
      setFeedback({
        kind: "success",
        message: ar ? "أرسلنا رمز التحقق إلى بريدك الإلكتروني." : "We sent a verification code to your email.",
      });
    } catch (error) {
      console.error("Could not request an auth verification code", error);
      setFeedback({ kind: "error", message: ar ? "تعذر الاتصال بالخدمة. حاول مرة أخرى." : "Could not reach the service. Please try again." });
    } finally {
      setLoading(false);
    }
  }

  async function resendCode() {
    if (remainingSeconds > 0) return;
    if (otpType !== "recovery" && !password) {
      setFeedback({
        kind: "error",
        message: ar
          ? "أدخل كلمة المرور التي اخترتها عند التسجيل لإرسال رمز جديد."
          : "Enter the password you chose during signup to request a new code.",
      });
      return;
    }
    await startOtpFlow(otpType, otpType !== "recovery");
  }

  async function verifyCode(nextCode = code) {
    if (!/^\d{6}$/.test(nextCode) || loading || verificationInFlight.current) return;
    verificationInFlight.current = true;
    setLoading(true);
    setFeedback(null);
    try {
      const { response, result } = await postJson("/api/auth/verify-otp", {
        email,
        token: nextCode,
        type: otpType,
      });
      if (!response.ok) {
        setFeedback({ kind: "error", message: messageForError(getErrorCode(result)) });
        setCode("");
        return;
      }
      setCode("");
      if (otpType === "recovery") {
        setStep("reset");
        setPassword("");
        setFeedback({ kind: "success", message: ar ? "تم التحقق. أدخل كلمة المرور الجديدة." : "Verified. Set your new password." });
        return;
      }
      finishAuthentication();
    } catch (error) {
      console.error("Could not verify auth code", error);
      setFeedback({ kind: "error", message: ar ? "تعذر التحقق من الرمز. حاول مرة أخرى." : "Could not verify the code. Please try again." });
    } finally {
      verificationInFlight.current = false;
      setLoading(false);
    }
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setFeedback(null);
    try {
      const { response, result } = await postJson("/api/auth/login", { email, password });
      if (!response.ok) {
        const errorCode = getErrorCode(result);
        setFeedback({
          kind: "error",
          message: messageForError(errorCode),
          action: errorCode === "email_not_confirmed" ? "signup" : undefined,
        });
        return;
      }
      finishAuthentication();
    } catch (error) {
      console.error("Could not sign in", error);
      setFeedback({ kind: "error", message: ar ? "تعذر تسجيل الدخول. حاول مرة أخرى." : "Could not sign in. Please try again." });
    } finally {
      setLoading(false);
    }
  }

  async function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setFeedback(null);
    try {
      const { response, result } = await postJson("/api/auth/reset-password", { password });
      if (!response.ok) {
        setFeedback({ kind: "error", message: messageForError(getErrorCode(result)) });
        return;
      }
      finishAuthentication();
    } catch (error) {
      console.error("Could not reset password", error);
      setFeedback({ kind: "error", message: ar ? "تعذر تحديث كلمة المرور. حاول مرة أخرى." : "Could not update your password. Please try again." });
    } finally {
      setLoading(false);
    }
  }

  function finishAuthentication() {
    localStorage.removeItem(pendingStorageKey);
    localStorage.removeItem("qabdh_referral_code");
    setFeedback(null);
    onClose();
    const home = ar ? "/" : "/en";
    const dashboard = ar ? "/dashboard" : "/en/dashboard";
    const hasGuestDraft = Boolean(localStorage.getItem("qabdh_document"));
    const onBuilder = window.location.pathname === "/" || window.location.pathname === "/en";
    window.location.assign(onBuilder ? window.location.href : hasGuestDraft ? home : dashboard);
    router.refresh();
  }

  function closeModal() {
    setFeedback(null);
    onClose();
  }

  function switchStep(nextStep: Step) {
    if (nextStep === "signin" || nextStep === "signup") {
      localStorage.removeItem(pendingStorageKey);
      setCode("");
      setResendAt(0);
    }
    setStep(nextStep);
    setFeedback(null);
    setPassword("");
    setShowPassword(false);
  }

  const fieldClass = "field-input mt-2";
  const primaryClass = "primary-button mt-4 w-full justify-center text-white";
  const countdown = `${String(Math.floor(remainingSeconds / 60)).padStart(2, "0")}:${String(remainingSeconds % 60).padStart(2, "0")}`;
  const passwordInput = (
    <div className="relative">
      <LockKeyhole className="absolute start-3 top-5 text-slate-400" size={17} aria-hidden="true" />
      <input
        className={`${fieldClass} field-input-icon-start field-input-icon-end`}
        type={showPassword ? "text" : "password"}
        autoComplete={step === "signin" ? "current-password" : step === "reset" ? "new-password" : "new-password"}
        minLength={8}
        maxLength={128}
        required
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        disabled={loading}
      />
      <button
        type="button"
        aria-label={showPassword ? (ar ? "إخفاء كلمة المرور" : "Hide password") : (ar ? "إظهار كلمة المرور" : "Show password")}
        onClick={() => setShowPassword((value) => !value)}
        className="absolute end-3 top-5 text-slate-500 hover:text-emerald-700"
      >
        {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/60 p-4" role="dialog" aria-modal="true">
      <div className="my-auto w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl dark:bg-slate-900 sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {step === "otp"
                ? (ar ? "تحقق من بريدك" : "Verify your email")
                : step === "forgot"
                  ? (ar ? "استعادة كلمة المرور" : "Recover password")
                  : step === "reset"
                    ? (ar ? "كلمة مرور جديدة" : "New password")
                    : (ar ? "حسابك في قَـبْـض" : "Your Qabdh account")}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {step === "otp"
                ? (ar ? "أدخل رمز التحقق المكوّن من 6 أرقام" : "Enter the 6-digit verification code")
                : step === "reset"
                  ? (ar ? "اختر كلمة مرور آمنة من 8 أحرف على الأقل" : "Choose a secure password with at least 8 characters")
                  : (ar ? "دخول سريع وآمن ببريدك وكلمة المرور" : "Secure sign-in with your email and password")}
            </p>
          </div>
          <button onClick={closeModal} className="icon-button shrink-0" aria-label={ar ? "إغلاق" : "Close"}>
            <X size={18} />
          </button>
        </div>

        {(step === "signin" || step === "signup") && (
          <div className="mt-6 grid grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-800" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={step === "signin"}
              onClick={() => switchStep("signin")}
              className={`rounded-lg px-3 py-2 text-sm font-bold transition ${step === "signin" ? "bg-white text-emerald-800 shadow-sm dark:bg-slate-700 dark:text-emerald-200" : "text-slate-500"}`}
            >
              {ar ? "تسجيل الدخول" : "Sign in"}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={step === "signup"}
              onClick={() => switchStep("signup")}
              className={`rounded-lg px-3 py-2 text-sm font-bold transition ${step === "signup" ? "bg-white text-emerald-800 shadow-sm dark:bg-slate-700 dark:text-emerald-200" : "text-slate-500"}`}
            >
              {ar ? "إنشاء حساب" : "Create account"}
            </button>
          </div>
        )}

        {(step === "signin" || step === "signup") && (
          <form
            className="mt-5"
            onSubmit={(event) => {
              if (step === "signin") void signIn(event);
              else {
                event.preventDefault();
                void startOtpFlow("signup");
              }
            }}
          >
            {step === "signup" && (
              <label className="field-label block">
                {ar ? "الاسم أو اسم النشاط" : "Your name or business"}
                <span className="relative block">
                  <UserRound className="absolute start-3 top-5 text-slate-400" size={17} aria-hidden="true" />
                  <input
                    className={`${fieldClass} field-input-icon-start`}
                    autoComplete="name"
                    minLength={2}
                    maxLength={120}
                    required
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    disabled={loading}
                  />
                </span>
              </label>
            )}
            <label className="field-label mt-4 block">
              {ar ? "البريد الإلكتروني" : "Email"}
              <span className="relative block" dir="ltr">
                <Mail className="absolute start-3 top-5 text-slate-400" size={17} aria-hidden="true" />
                <input
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  dir="ltr"
                  className={`${fieldClass} field-input-icon-start`}
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={loading}
                />
              </span>
            </label>
            <label className="field-label mt-4 block">
              {ar ? "كلمة المرور" : "Password"}
              {passwordInput}
            </label>
            {step === "signin" && (
              <button
                type="button"
                onClick={() => switchStep("forgot")}
                className="mt-3 text-sm font-semibold text-emerald-700 underline dark:text-emerald-300"
              >
                {ar ? "نسيت كلمة المرور؟" : "Forgot password?"}
              </button>
            )}
            {step === "signup" && (
              <p className="mt-2 text-xs text-slate-500">
                {ar ? "يجب أن تتكون كلمة المرور من 8 أحرف على الأقل." : "Password must be at least 8 characters."}
              </p>
            )}
            <button type="submit" disabled={loading} className={primaryClass}>
              {loading && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}
              {loading
                ? (ar ? "جارٍ المعالجة..." : "Please wait...")
                : step === "signup"
                  ? (ar ? "إنشاء حساب" : "Create account")
                  : (ar ? "تسجيل الدخول" : "Sign in")}
            </button>
          </form>
        )}

        {step === "forgot" && (
          <form
            className="mt-6"
            onSubmit={(event) => {
              event.preventDefault();
              void startOtpFlow("recovery");
            }}
          >
            <label className="field-label block">
              {ar ? "البريد الإلكتروني" : "Email"}
              <span className="relative block" dir="ltr">
                <Mail className="absolute start-3 top-5 text-slate-400" size={17} aria-hidden="true" />
                <input
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  dir="ltr"
                  className={`${fieldClass} field-input-icon-start`}
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={loading}
                />
              </span>
            </label>
            <button type="submit" disabled={loading} className={primaryClass}>
              {loading && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}
              {ar ? "إرسال رمز الاستعادة" : "Send recovery code"}
            </button>
            <button type="button" onClick={() => switchStep("signin")} className="mt-4 w-full text-center text-sm font-semibold text-slate-600 underline dark:text-slate-300">
              {ar ? "العودة لتسجيل الدخول" : "Back to sign in"}
            </button>
          </form>
        )}

        {step === "otp" && (
          <form
            className="mt-6"
            onSubmit={(event) => {
              event.preventDefault();
              void verifyCode();
            }}
          >
            <p className="mb-4 text-center text-sm font-semibold text-slate-700 dark:text-slate-200" dir="ltr">{email}</p>
            <label className="field-label block text-center">
              {ar ? "رمز التحقق" : "Verification code"}
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                dir="ltr"
                aria-label={ar ? "رمز التحقق المكون من 6 أرقام" : "6-digit verification code"}
                className="field-input mt-2 text-center font-mono text-2xl font-extrabold tracking-[0.35em]"
                value={code}
                onChange={(event) => {
                  const nextCode = event.target.value.replace(/\D/g, "").slice(0, 6);
                  setCode(nextCode);
                  if (nextCode.length === 6) void verifyCode(nextCode);
                }}
                disabled={loading}
              />
            </label>
            <div className="mt-4 text-center text-sm text-slate-500" role="status" aria-live="polite">
              {remainingSeconds > 0
                ? (ar
                    ? `إعادة إرسال الرمز بعد ${countdown}`
                    : `Resend code in ${countdown}`)
                : null}
            </div>
            {remainingSeconds === 0 && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void resendCode()}
                className={`${primaryClass} mt-3`}
              >
                {loading && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}
                {ar ? "إعادة إرسال الرمز" : "Resend code"}
              </button>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                localStorage.removeItem(pendingStorageKey);
                setCode("");
                switchStep(otpType === "signup" ? "signup" : "forgot");
              }}
              className="mt-4 w-full text-center text-sm font-semibold text-slate-600 underline dark:text-slate-300"
            >
              {ar ? "تغيير البريد الإلكتروني" : "Change email"}
            </button>
            {otpType !== "recovery" && (
              <>
                {!password && (
                  <label className="field-label mt-4 block">
                    {ar ? "كلمة المرور التي اخترتها" : "The password you chose"}
                    {passwordInput}
                  </label>
                )}
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => switchStep("signin")}
                  className="mt-4 w-full text-center text-sm font-semibold text-emerald-700 underline dark:text-emerald-300"
                >
                  {ar ? "لدي حساب بالفعل — تسجيل الدخول" : "I already have an account — sign in"}
                </button>
              </>
            )}
          </form>
        )}

        {step === "reset" && (
          <form className="mt-6" onSubmit={(event) => void resetPassword(event)}>
            <label className="field-label block">
              {ar ? "كلمة المرور الجديدة" : "New password"}
              {passwordInput}
            </label>
            <button type="submit" disabled={loading} className={primaryClass}>
              {loading && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}
              {ar ? "حفظ كلمة المرور" : "Save password"}
            </button>
          </form>
        )}

        {feedback && (
          <div
            role={feedback.kind === "error" ? "alert" : "status"}
            className={`mt-4 rounded-xl p-3 text-sm ${
              feedback.kind === "error"
                ? "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200"
                : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
            }`}
          >
            <p>{feedback.message}</p>
            {feedback.action && (
              <button
                type="button"
                className="mt-2 font-bold underline"
                onClick={() => {
                  if (feedback.action) switchStep(feedback.action);
                }}
              >
                {feedback.action === "signin"
                  ? (ar ? "الانتقال لتسجيل الدخول" : "Go to sign in")
                  : (ar ? "الانتقال لإنشاء الحساب والتحقق" : "Continue signup and verify")}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
