import { NextRequest, NextResponse } from "next/server";
import { hasSameOrigin } from "@/lib/auth/route";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "invalid_origin" }, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > 1024) {
    return NextResponse.json({ error: "promo_invalid" }, { status: 413 });
  }
  let body: { code?: unknown };
  try {
    body = await request.json() as { code?: unknown };
  } catch {
    return NextResponse.json({ error: "promo_invalid" }, { status: 400 });
  }

  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  if (!code || !/^[A-Z0-9_-]{3,32}$/.test(code)) {
    return NextResponse.json({ error: "promo_invalid" }, { status: 400 });
  }
  const session = await createServerSupabase();
  if (!session) return NextResponse.json({ error: "promo_unavailable" }, { status: 503 });
  const { data: auth, error: authError } = await session.auth.getUser();
  if (authError || !auth.user) return NextResponse.json({ error: "sign_in_required" }, { status: 401 });
  const admin = createAdminSupabase();
  if (!admin) return NextResponse.json({ error: "promo_unavailable" }, { status: 503 });

  const { data, error } = await admin
    .from("promo_codes")
    .select("id,promo_type,discount_percent,trial_days,expires_at,max_uses,usage_limit,usage_count,provider_discount_id,is_active")
    .eq("code", code)
    .maybeSingle();
  if (error) {
    console.error("Promo code lookup failed", error);
    return NextResponse.json({ error: "promo_unavailable" }, { status: 500 });
  }
  const expired = data?.expires_at && new Date(data.expires_at).getTime() <= Date.now();
  const maxUses = data?.max_uses ?? data?.usage_limit ?? null;
  const exhausted = maxUses !== null && data !== null && data.usage_count >= maxUses;
  if (!data?.is_active || expired || exhausted) {
    return NextResponse.json({ error: "promo_invalid" }, { status: 400 });
  }
  const { data: redemption, error: redemptionError } = await admin.from("promo_redemptions")
    .select("status")
    .eq("promo_code_id", data.id)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (redemptionError) {
    console.error("Promo redemption lookup failed", redemptionError);
    return NextResponse.json({ error: "promo_unavailable" }, { status: 500 });
  }
  if (redemption?.status === "redeemed") {
    return NextResponse.json({ error: "promo_already_redeemed" }, { status: 409 });
  }
  if (data.promo_type === "trial" && data.trial_days) {
    return NextResponse.json({ type: "trial", trialDays: data.trial_days });
  }
  if (data.promo_type !== "discount" || !data.provider_discount_id) {
    return NextResponse.json({ error: "promo_not_configured" }, { status: 409 });
  }
  return NextResponse.json({ type: "discount", discountPercent: data.discount_percent });
}
