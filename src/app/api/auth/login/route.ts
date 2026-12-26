import { NextRequest } from "next/server";
import {
  createSessionClient,
  ensureAuthProfile,
  hasSameOrigin,
  isLocale,
  isRecord,
  isValidEmail,
  isValidPassword,
  jsonResponse,
  normalizeEmail,
  readJson,
} from "@/lib/auth/route";

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) return jsonResponse({ error: "invalid_origin" }, 403);
  const body = await readJson(request);
  if (
    !isRecord(body) ||
    typeof body.email !== "string" ||
    typeof body.password !== "string" ||
    (body.locale !== undefined && !isLocale(body.locale))
  ) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }

  const email = normalizeEmail(body.email);
  if (!isValidEmail(email) || !isValidPassword(body.password)) {
    return jsonResponse({ error: "invalid_credentials" }, 400);
  }

  const response = jsonResponse({ success: true });
  const supabase = createSessionClient(request, response);
  if (!supabase) return jsonResponse({ error: "auth_unavailable" }, 503);

  const { data, error } = await supabase.auth.signInWithPassword({ email, password: body.password });
  if (error || !data.user?.email) {
    if (error?.code === "email_not_confirmed") {
      return jsonResponse({ error: "email_not_confirmed" }, 403);
    }
    return jsonResponse({ error: "invalid_credentials" }, 401);
  }

  const profile = await ensureAuthProfile(data.user, isLocale(body.locale) ? body.locale : "ar");
  if (!profile.ok) {
    console.error("Password sign-in succeeded, but profile repair failed", data.user.id);
  }
  return response;
}
