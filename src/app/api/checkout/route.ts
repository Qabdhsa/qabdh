import { NextRequest, NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { getPaymentProvider } from "@/lib/payments";

export async function POST(request: NextRequest) {
  const provider = getPaymentProvider();
  if (!provider) return NextResponse.json({ error: "Payment provider is not configured" }, { status: 503 });

  const body = (await request.json()) as { plan?: "monthly" | "yearly"; locale?: "ar" | "en" };
  if (body.plan !== "monthly" && body.plan !== "yearly") {
    return NextResponse.json({ error: "Invalid plan" }, { status: 400 });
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
        custom_data: metadata,
        customer_email: auth.user?.email,
        success_url: `${origin}/${body.locale === "en" ? "en/" : ""}dashboard`,
      }),
    });
    const result = (await response.json()) as { data?: { url?: string }; error?: { detail?: string } };
    if (!response.ok || !result.data?.url) {
      return NextResponse.json({ error: result.error?.detail ?? "Paddle checkout failed" }, { status: 502 });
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
      success_url: `${origin}/${body.locale === "en" ? "en/" : ""}dashboard`,
      metadata,
      customer_email: auth.user?.email,
    }),
  });
  const result = (await response.json()) as { url?: string; detail?: string };
  if (!response.ok || !result.url) {
    return NextResponse.json({ error: result.detail ?? "Polar checkout failed" }, { status: 502 });
  }
  return NextResponse.json({ url: result.url });
}

