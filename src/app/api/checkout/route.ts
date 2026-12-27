import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { hasSameOrigin } from "@/lib/auth/route";
import { getPaymentProvider } from "@/lib/payments";

type CheckoutBody = { plan?: unknown; locale?: unknown; promoCode?: unknown };
type ReservedPromo = { promo_id: string; discount_percent: number; provider_discount_id: string };

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > 2000) {
    return NextResponse.json({ error: "Request is too large" }, { status: 413 });
  }
  const provider = getPaymentProvider();
  if (!provider) return NextResponse.json({ error: "Payment provider is not configured" }, { status: 503 });

  let body: CheckoutBody;
  try {
    body = await request.json() as CheckoutBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (body.plan !== "monthly" && body.plan !== "yearly") {
    return NextResponse.json({ error: "Invalid plan" }, { status: 400 });
  }
  if (body.locale !== undefined && body.locale !== "ar" && body.locale !== "en") {
    return NextResponse.json({ error: "Invalid locale" }, { status: 400 });
  }
  const promoCode = typeof body.promoCode === "string" ? body.promoCode.trim().toUpperCase() : "";
  if (body.promoCode !== undefined && (!promoCode || !/^[A-Z0-9_-]{3,32}$/.test(promoCode))) {
    return NextResponse.json({ error: "Invalid promo code" }, { status: 400 });
  }

  const session = await createServerSupabase();
  const { data: auth, error: authError } = session
    ? await session.auth.getUser()
    : { data: { user: null }, error: null };
  if (authError) return NextResponse.json({ error: "Could not verify session" }, { status: 401 });
  if (promoCode && !auth.user) {
    return NextResponse.json({ error: "Sign in to use a promo code" }, { status: 401 });
  }

  let admin: ReturnType<typeof createAdminSupabase> = null;
  let reservedPromo: ReservedPromo | null = null;
  if (promoCode) {
    admin = createAdminSupabase();
    if (!admin || !auth.user) return NextResponse.json({ error: "Promo validation is unavailable" }, { status: 503 });
    const { data, error } = await admin.rpc("reserve_discount_promo", {
      p_code: promoCode,
      p_user_id: auth.user.id,
    });
    if (error) {
      const code = error.message.includes("PROMO_EXHAUSTED")
        ? "promo_exhausted"
        : error.message.includes("PROMO_ALREADY_REDEEMED")
          ? "promo_already_redeemed"
          : error.message.includes("PROMO_INVALID")
            ? "promo_invalid"
            : "promo_reservation_failed";
      return NextResponse.json({ error: code }, { status: code === "promo_reservation_failed" ? 500 : 409 });
    }
    const reservation = Array.isArray(data) ? data[0] : null;
    if (!reservation || typeof reservation !== "object" || !("promo_id" in reservation) ||
      typeof reservation.promo_id !== "string" || !("provider_discount_id" in reservation) ||
      typeof reservation.provider_discount_id !== "string" || !("discount_percent" in reservation) ||
      typeof reservation.discount_percent !== "number") {
      console.error("Discount reservation RPC returned an invalid response", data);
      return NextResponse.json({ error: "promo_reservation_failed" }, { status: 500 });
    }
    reservedPromo = reservation as ReservedPromo;
  }

  const locale = body.locale === "en" ? "en" : "ar";
  const origin = request.nextUrl.origin;
  const metadata = {
    plan: body.plan,
    locale,
    user_id: auth.user?.id,
    email: auth.user?.email,
    ...(reservedPromo ? { promo_code_id: reservedPromo.promo_id } : {}),
  };
  const releaseReservation = async () => {
    if (!reservedPromo || !admin || !auth.user) return;
    const { error } = await admin.rpc("release_discount_promo", {
      p_promo_id: reservedPromo.promo_id,
      p_user_id: auth.user.id,
    });
    if (error) console.error("Could not release unused promo reservation", error.message);
  };

  try {
    if (provider === "paddle") {
      const priceId = body.plan === "monthly" ? process.env.PADDLE_MONTHLY_PRICE_ID : process.env.PADDLE_YEARLY_PRICE_ID;
      if (!priceId || !process.env.PADDLE_API_KEY) {
        await releaseReservation();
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
          ...(reservedPromo ? { discount_id: reservedPromo.provider_discount_id } : {}),
          custom_data: metadata,
          customer_email: auth.user?.email,
          success_url: `${origin}/${locale === "en" ? "en/" : ""}dashboard`,
        }),
      });
      const result = await response.json() as { data?: { url?: string }; error?: { detail?: string } };
      if (!response.ok || !result.data?.url) {
        await releaseReservation();
        return NextResponse.json({ error: result.error?.detail ?? "Paddle checkout failed" }, { status: 502 });
      }
      return NextResponse.json({ url: result.data.url });
    }

    const productId = body.plan === "monthly" ? process.env.POLAR_MONTHLY_PRODUCT_ID : process.env.POLAR_YEARLY_PRODUCT_ID;
    if (!productId || !process.env.POLAR_ACCESS_TOKEN) {
      await releaseReservation();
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
        ...(reservedPromo ? { discount_id: reservedPromo.provider_discount_id } : {}),
        success_url: `${origin}/${locale === "en" ? "en/" : ""}dashboard`,
        metadata,
        customer_email: auth.user?.email,
      }),
    });
    const result = await response.json() as { url?: string; detail?: string };
    if (!response.ok || !result.url) {
      await releaseReservation();
      return NextResponse.json({ error: result.detail ?? "Polar checkout failed" }, { status: 502 });
    }
    return NextResponse.json({ url: result.url });
  } catch (error) {
    await releaseReservation();
    console.error("Could not create hosted checkout", error);
    return NextResponse.json({ error: "Checkout provider is temporarily unavailable" }, { status: 502 });
  }
}
