import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export async function POST(request: NextRequest) {
  let body: { code?: string };
  try {
    body = await request.json() as { code?: string };
  } catch {
    return NextResponse.json({ error: "promo_invalid" }, { status: 400 });
  }

  const code = body.code?.trim().toUpperCase();
  if (!code || !/^[A-Z0-9_-]{3,32}$/.test(code)) {
    return NextResponse.json({ error: "promo_invalid" }, { status: 400 });
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return NextResponse.json({ error: "promo_unavailable" }, { status: 503 });

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data, error } = await supabase
    .from("promo_codes")
    .select("discount_percent,expires_at,usage_limit,usage_count,provider_discount_id,is_active")
    .eq("code", code)
    .maybeSingle();
  if (error) {
    console.error("Promo code lookup failed", error);
    return NextResponse.json({ error: "promo_unavailable" }, { status: 500 });
  }
  const expired = data?.expires_at && new Date(data.expires_at).getTime() <= Date.now();
  const exhausted = data?.usage_limit !== null && data?.usage_limit !== undefined && data.usage_count >= data.usage_limit;
  if (!data?.is_active || expired || exhausted) {
    return NextResponse.json({ error: "promo_invalid" }, { status: 400 });
  }
  if (!data.provider_discount_id) {
    return NextResponse.json({ error: "promo_not_configured" }, { status: 409 });
  }
  return NextResponse.json({ discountPercent: data.discount_percent });
}
