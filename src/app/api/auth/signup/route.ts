import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { sendOtpCodeEmail } from "@/lib/emails/send";
import {
  hasSameOrigin,
  isLocale,
  isRecord,
  isValidEmail,
  isValidPassword,
  jsonResponse,
  normalizeEmail,
  readJson,
  reserveEmailCooldown,
} from "@/lib/auth/route";
import { createAdminSupabase } from "@/lib/supabase/admin";

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) return jsonResponse({ error: "invalid_origin" }, 403);
  const body = await readJson(request);
  if (
    !isRecord(body) ||
    typeof body.email !== "string" ||
    typeof body.password !== "string" ||
    (body.fullName !== undefined && typeof body.fullName !== "string") ||
    (body.referralCode !== undefined && typeof body.referralCode !== "string") ||
    (body.resend !== undefined && typeof body.resend !== "boolean") ||
    (body.locale !== undefined && !isLocale(body.locale))
  ) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }

  const email = normalizeEmail(body.email);
  const password = body.password;
  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  const referralCode = typeof body.referralCode === "string" ? body.referralCode.trim().toUpperCase() : "";
  const isResend = body.resend === true;
  const locale = isLocale(body.locale) ? body.locale : "ar";
  if (
    !isValidEmail(email) ||
    fullName.length > 120 ||
    (referralCode !== "" && !/^[A-F0-9]{6,32}$/.test(referralCode)) ||
    (!isResend && fullName.length < 2) ||
    !isValidPassword(password)
  ) {
    return jsonResponse({ error: "invalid_credentials" }, 400);
  }

  const admin = createAdminSupabase();
  if (!admin || !process.env.RESEND_API_KEY) return jsonResponse({ error: "auth_unavailable" }, 503);

  const cooldown = await reserveEmailCooldown(request, email);
  if (!cooldown.allowed) {
    if ("unavailable" in cooldown) return jsonResponse({ error: "auth_unavailable" }, 503);
    return jsonResponse(
      { error: "rate_limited", cooldownRemaining: cooldown.cooldownRemaining },
      429,
      { "Retry-After": String(cooldown.cooldownRemaining) },
    );
  }

  const generateSignupLink = () =>
    admin.auth.admin.generateLink({
      type: "signup",
      email,
      password,
      ...(fullName ? { options: { data: { full_name: fullName, business_name: fullName } } } : {}),
    });

  let { data, error } = await generateSignupLink();
  let verificationType: "signup" | "magiclink" = "signup";
  if (error?.code === "email_exists") {
    const { data: signupState, error: stateError } = await admin.rpc("get_auth_email_status", {
      p_email: email,
    });
    if (stateError) {
      console.error("Could not resolve an existing signup", stateError.message);
      return jsonResponse({ error: "auth_unavailable" }, 503);
    }

    if (signupState === "confirmed") {
      return jsonResponse({ error: "account_exists" }, 409);
    }
    if (signupState === "unconfirmed") {
      if (!isResend) {
        return jsonResponse({ error: "account_pending", cooldownRemaining: 60 }, 409);
      }

      const { data: magicLinkData, error: magicLinkError } = await admin.auth.admin.generateLink({
        type: "magiclink",
        email,
      });
      if (magicLinkError || !magicLinkData.properties?.email_otp) {
        console.error("Could not generate an OTP for a pending signup", magicLinkError?.message ?? "Missing email OTP");
        return jsonResponse({ error: "auth_unavailable" }, 503);
      }
      data = magicLinkData;
      error = null;
      verificationType = "magiclink";
    }
    if (signupState === null) {
      ({ data, error } = await generateSignupLink());
    }
  }

  const emailOtp = data.properties?.email_otp;
  if (error || !emailOtp) {
    console.error("Could not generate signup OTP", error?.message ?? "Missing email OTP");
    const alreadyRegistered = error?.code === "email_exists";
    return jsonResponse(
      { error: alreadyRegistered ? "account_exists" : "auth_unavailable" },
      alreadyRegistered ? 409 : 503,
    );
  }

  if (referralCode) {
    const signupUser = data.user;
    if (!signupUser) {
      console.error("Signup link did not return a user ID for referral capture");
      return jsonResponse({ error: "auth_unavailable" }, 503);
    }
    const existingReferral = signupUser.app_metadata?.qabdh_referral_code;
    if (typeof existingReferral !== "string" || !/^[A-F0-9]{6,32}$/i.test(existingReferral)) {
      const { error: metadataError } = await admin.auth.admin.updateUserById(signupUser.id, {
        app_metadata: {
          ...signupUser.app_metadata,
          qabdh_referral_code: referralCode,
        },
      });
      if (metadataError) {
        console.error("Could not securely store signup referral", metadataError.message);
        return jsonResponse({ error: "auth_unavailable" }, 503);
      }
    }
  }

  const delivery = await sendOtpCodeEmail(email, emailOtp, locale, randomUUID(), "signup");
  if (!delivery.sent) {
    console.error("Signup OTP email could not be delivered", delivery.error);
    return jsonResponse(
      { error: "email_delivery_failed", cooldownRemaining: 60, verificationType },
      502,
    );
  }

  return jsonResponse({ success: true, cooldownRemaining: 60, verificationType }, 200);
}
