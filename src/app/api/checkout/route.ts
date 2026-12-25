import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createServerSupabase } from "@/lib/supabase/server";
import { getPaymentProvider } from "@/lib/payments";

export async function POST(request: NextRequest) {
  const provider = getPaymentProvider();
  if (!provider) return NextResponse.json({ error: "Payment provider is not configured" }, { status: 503 });

  let body: { plan?: "monthly" | "yearly"; locale?: "ar" | "en"; promoCode?: string };
  try {
    body = await request.json() as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (body.plan !== "monthly" && body.plan !== "yearly") {
    return NextResponse.json({ error: "Invalid plan" }, { status: 400 });
  }

  let promo: { id: string; usage_count: number; usage_limit: number | null; provider_discount_id: string } | null = null;
  let admin: SupabaseClient | null = null;
  if (body.promoCode) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const code = body.promoCode.trim().toUpperCase();
    if (!url || !serviceKey) return NextResponse.json({ error: "Promo validation is unavailable" }, { status: 503 });
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) return NextResponse.json({ error: "Invalid promo code" }, { status: 400 });
    admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data, error } = await admin.from("promo_codes")
      .select("id,usage_count,usage_limit,provider_discount_id,expires_at,is_active")
      .eq("code", code)
      .maybeSingle();
    if (error) return NextResponse.json({ error: "Promo validation failed" }, { status: 500 });
    if (!data?.is_active || (data.expires_at && new Date(data.expires_at).getTime() <= Date.now()) ||
      (data.usage_limit !== null && data.usage_count >= data.usage_limit)) {
      return NextResponse.json({ error: "Invalid or expired promo code" }, { status: 400 });
    }
    if (!data.provider_discount_id) return NextResponse.json({ error: "Promo is not connected to the payment provider" }, { status: 409 });
    promo = {
      id: data.id,
      usage_count: data.usage_count,
      usage_limit: data.usage_limit,
      provider_discount_id: data.provider_discount_id,
    };
  }

  const supabase = await createServerSupabase();
  const { data: auth } = supabase ? await supabase.auth.getUser() : { data: { user: null } };
  const origin = request.headers.get("origin") ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const metadata = {
    plan: body.plan,
    locale: body.locale ?? "ar",
    user_id: auth.user?.id,
    email: auth.user?.email,
  };

  if (provider === "paddle") {
    const priceId = body.plan === "monthly" ? process.env.PADDLE_MONTHLY_PRICE_ID : process.env.PADDLE_YEARLY_PRICE_ID;
    if (!priceId || !process.env.PADDLE_API_KEY) {
      return NextResponse.json({ error: "Paddle credentials are incomplete" }, { status: 503 });
    }
    const response = await fetch("https://api.paddle.com/checkouts", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.PADDLE_API_KEY}`,
        "Content-Type": "application/json",
        "Paddle-Version": "1",
      },
      body: JSON.stringify({
        items: [{ price_id: priceId, quantity: 1 }],
        ...(promo ? { discount_id: promo.provider_discount_id } : {}),
        custom_data: metadata,
        customer_email: auth.user?.email,
        success_url: `${origin}/${body.locale === "en" ? "en/" : ""}dashboard`,
      }),
    });
    const result = (await response.json()) as { data?: { url?: string }; error?: { detail?: string } };
    if (!response.ok || !result.data?.url) {
      return NextResponse.json({ error: result.error?.detail ?? "Paddle checkout failed" }, { status: 502 });
    }
    if (promo && admin) {
      const { data: claimed, error: claimError } = await admin.from("promo_codes")
        .update({ usage_count: promo.usage_count + 1 })
        .eq("id", promo.id)
        .eq("usage_count", promo.usage_count)
        .select("id")
        .maybeSingle();
      if (claimError || !claimed) return NextResponse.json({ error: "Promo code usage limit was reached. Please try again." }, { status: 409 });
    }
    return NextResponse.json({ url: result.data.url });
  }

  const productId = body.plan === "monthly" ? process.env.POLAR_MONTHLY_PRODUCT_ID : process.env.POLAR_YEARLY_PRODUCT_ID;
  if (!productId || !process.env.POLAR_ACCESS_TOKEN) {
    return NextResponse.json({ error: "Polar credentials are incomplete" }, { status: 503 });
  }
  const response = await fetch("https://api.polar.sh/v1/checkouts/", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.POLAR_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      products: [productId],
      ...(promo ? { discount_id: promo.provider_discount_id } : {}),
      success_url: `${origin}/${body.locale === "en" ? "en/" : ""}dashboard`,
      metadata,
      customer_email: auth.user?.email,
    }),
  });
  const result = (await response.json()) as { url?: string; detail?: string };
  if (!response.ok || !result.url) {
    return NextResponse.json({ error: result.detail ?? "Polar checkout failed" }, { status: 502 });
  }
  if (promo && admin) {
    const { data: claimed, error: claimError } = await admin.from("promo_codes")
      .update({ usage_count: promo.usage_count + 1 })
      .eq("id", promo.id)
      .eq("usage_count", promo.usage_count)
      .select("id")
      .maybeSingle();
    if (claimError || !claimed) return NextResponse.json({ error: "Promo code usage limit was reached. Please try again." }, { status: 409 });
  }
  return NextResponse.json({ url: result.url });
}

