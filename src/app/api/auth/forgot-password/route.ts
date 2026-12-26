import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { sendPasswordResetEmail } from "@/lib/emails/send";
import {
  hasSameOrigin,
  isLocale,
  isRecord,
  isValidEmail,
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
    (body.locale !== undefined && !isLocale(body.locale))
  ) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }

  const email = normalizeEmail(body.email);
  const locale = isLocale(body.locale) ? body.locale : "ar";
  if (!isValidEmail(email)) return jsonResponse({ error: "invalid_email" }, 400);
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

  const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email });
  if (error || !data.properties.email_otp) {
    console.error("Could not generate password recovery OTP", error?.message ?? "Missing email OTP");
    // Keep account existence private; users receive the same confirmation either way.
    return jsonResponse({ success: true, cooldownRemaining: 60 });
  }

  const delivery = await sendPasswordResetEmail(email, data.properties.email_otp, locale, randomUUID());
  if (!delivery.sent) {
    console.error("Password reset OTP email could not be delivered", delivery.error);
    return jsonResponse({ error: "email_delivery_failed" }, 502);
  }
  return jsonResponse({ success: true, cooldownRemaining: 60 });
}
