import { NextRequest, NextResponse } from "next/server";
import { hasSameOrigin } from "@/lib/auth/route";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "invalid_origin" }, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > 1024) {
    return NextResponse.json({ error: "Request is too large" }, { status: 413 });
  }
  let body: { code?: unknown };
  try {
    body = await request.json() as { code?: unknown };
  } catch {
    return NextResponse.json({ error: "promo_invalid" }, { status: 400 });
  }
  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
    return NextResponse.json({ error: "promo_invalid" }, { status: 400 });
  }

  const session = await createServerSupabase();
  if (!session) return NextResponse.json({ error: "promo_unavailable" }, { status: 503 });
  const { data: auth, error: authError } = await session.auth.getUser();
  if (authError || !auth.user) return NextResponse.json({ error: "sign_in_required" }, { status: 401 });
  const admin = createAdminSupabase();
  if (!admin) return NextResponse.json({ error: "promo_unavailable" }, { status: 503 });

  const { data, error } = await admin.rpc("redeem_trial_promo", {
    p_code: code,
    p_user_id: auth.user.id,
  });
  if (error) {
    const reason = error.message.includes("PROMO_ALREADY_REDEEMED")
      ? "promo_already_redeemed"
      : error.message.includes("PROMO_EXHAUSTED")
        ? "promo_exhausted"
        : error.message.includes("LIFETIME_PRO_ACTIVE")
          ? "lifetime_pro_active"
          : error.message.includes("PROMO_INVALID")
            ? "promo_invalid"
            : error.message.includes("PROFILE_NOT_FOUND")
              ? "profile_not_found"
              : "promo_unavailable";
    const status = reason === "promo_unavailable" || reason === "profile_not_found" ? 500 : 409;
    return NextResponse.json({ error: reason }, { status });
  }
  if (typeof data !== "object" || data === null || !("success" in data) || data.success !== true) {
    console.error("Trial promo RPC returned an invalid response", data);
    return NextResponse.json({ error: "promo_unavailable" }, { status: 500 });
  }
  return NextResponse.json(data);
}
