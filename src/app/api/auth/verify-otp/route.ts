import { NextRequest } from "next/server";
import { sendWelcomeEmail } from "@/lib/emails/send";
import {
  createSessionClient,
  ensureAuthProfile,
  hasSameOrigin,
  isLocale,
  isRecord,
  isValidEmail,
  jsonResponse,
  normalizeEmail,
  readJson,
} from "@/lib/auth/route";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Locale } from "@/types/document";

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) return jsonResponse({ error: "invalid_origin" }, 403);
  const body = await readJson(request);
  if (
    !isRecord(body) ||
    typeof body.email !== "string" ||
    typeof body.token !== "string" ||
    !/^\d{6}$/.test(body.token) ||
    (body.type !== "signup" && body.type !== "recovery" && body.type !== "magiclink") ||
    (body.locale !== undefined && !isLocale(body.locale))
  ) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }

  const email = normalizeEmail(body.email);
  const locale: Locale = isLocale(body.locale) ? body.locale : "ar";
  if (!isValidEmail(email)) return jsonResponse({ error: "invalid_email" }, 400);

  const response = jsonResponse({ success: true });
  const supabase = createSessionClient(request, response);
  const admin = createAdminSupabase();
  if (!supabase || !admin) return jsonResponse({ error: "auth_unavailable" }, 503);

  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token: body.token,
    type: body.type,
  });
  if (error || !data.user?.email) {
    return jsonResponse({ error: "invalid_or_expired_code" }, 400);
  }

  const fullName =
    typeof data.user.user_metadata.full_name === "string"
      ? data.user.user_metadata.full_name
      : undefined;
  const profile = await ensureAuthProfile(data.user, locale, fullName);
  if (!profile.ok) {
    console.error("OTP verification succeeded, but profile repair failed", data.user.id);
  }

  if (body.type === "signup" || body.type === "magiclink") {
    try {
      const welcome = await sendWelcomeEmail(data.user.id, data.user.email, locale);
      if (!welcome.sent && welcome.error !== "Email event is already sent or being delivered") {
        console.error("Welcome email could not be delivered", welcome.error);
      }
    } catch (welcomeError) {
      console.error("Welcome email request failed", welcomeError);
    }
  }

  return response;
}
