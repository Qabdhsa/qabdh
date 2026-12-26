import { NextRequest } from "next/server";
import {
  createSessionClient,
  hasSameOrigin,
  isRecord,
  isValidPassword,
  jsonResponse,
  readJson,
} from "@/lib/auth/route";

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) return jsonResponse({ error: "invalid_origin" }, 403);
  const body = await readJson(request);
  if (!isRecord(body) || typeof body.password !== "string" || !isValidPassword(body.password)) {
    return jsonResponse({ error: "invalid_password" }, 400);
  }

  const response = jsonResponse({ success: true });
  const supabase = createSessionClient(request, response);
  if (!supabase) return jsonResponse({ error: "auth_unavailable" }, 503);
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return jsonResponse({ error: "recovery_session_required" }, 401);

  const { error: updateError } = await supabase.auth.updateUser({ password: body.password });
  if (updateError) {
    console.error("Could not update account password", updateError.message);
    return jsonResponse({ error: "password_update_failed" }, 400);
  }
  return response;
}
