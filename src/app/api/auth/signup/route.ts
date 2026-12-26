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
    typeof body.fullName !== "string" ||
    (body.locale !== undefined && !isLocale(body.locale))
  ) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }

  const email = normalizeEmail(body.email);
  const fullName = body.fullName.trim();
  const locale = isLocale(body.locale) ? body.locale : "ar";
  if (!isValidEmail(email) || fullName.length < 2 || fullName.length > 120 || !isValidPassword(body.password)) {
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

  const { data, error } = await admin.auth.admin.generateLink({
    type: "signup",
    email,
    password: body.password,
    options: { data: { full_name: fullName, business_name: fullName } },
  });
  if (error || !data.properties.email_otp) {
    console.error("Could not generate signup OTP", error?.message ?? "Missing email OTP");
    const alreadyRegistered = error?.code === "email_exists";
    return jsonResponse(
      { error: alreadyRegistered ? "account_exists" : "auth_unavailable" },
      alreadyRegistered ? 409 : 503,
    );
  }

  const delivery = await sendOtpCodeEmail(email, data.properties.email_otp, locale, randomUUID(), "signup");
  if (!delivery.sent) {
    console.error("Signup OTP email could not be delivered", delivery.error);
    return jsonResponse({ error: "email_delivery_failed" }, 502);
  }

  return jsonResponse({ success: true, cooldownRemaining: 60 }, 200);
}
