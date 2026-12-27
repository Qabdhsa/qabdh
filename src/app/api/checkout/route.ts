import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { hasSameOrigin } from "@/lib/auth/route";
import { getPaymentProvider } from "@/lib/payments";

type CheckoutBody = { plan?: unknown; locale?: unknown; promoCode?: unknown; applyWalletCredit?: unknown };
type ReservedPromo = { promo_id: string; discount_percent: number; provider_discount_id: string };
type WalletReservation = { reservationId: string; amount: number; planPrice: number; discountBasisPoints: number };

async function createWalletProviderDiscount(
  provider: "paddle" | "polar",
  reservation: WalletReservation,
  productOrPriceId: string,
): Promise<string> {
  const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  if (provider === "paddle") {
    const apiKey = process.env.PADDLE_API_KEY;
    if (!apiKey) throw new Error("PADDLE_API_KEY is missing");
    const response = await fetch("https://api.paddle.com/discounts", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Paddle-Version": "1",
      },
      body: JSON.stringify({
        description: `Qabdh wallet checkout ${reservation.reservationId}`,
        enabled_for_checkout: true,
        type: "percentage",
        mode: "custom",
        amount: (reservation.discountBasisPoints / 100).toFixed(2),
        recur: false,
        usage_limit: 1,
        restrict_to: [productOrPriceId],
        expires_at: expiresAt,
      }),
    });
    const result = await response.json() as { data?: { id?: unknown }; error?: unknown };
    const id = result.data?.id;
    if (!response.ok || typeof id !== "string" || !/^dsc_[a-z\d]{26}$/i.test(id)) {
      console.error("Could not create Paddle wallet discount", { status: response.status, error: result.error });
      throw new Error("WALLET_DISCOUNT_UNAVAILABLE");
    }
    return id;
  }

  const accessToken = process.env.POLAR_ACCESS_TOKEN;
  if (!accessToken) throw new Error("POLAR_ACCESS_TOKEN is missing");
  const response = await fetch("https://api.polar.sh/v1/discounts/", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: "Qabdh Rewards Credit",
      type: "percentage",
      duration: "once",
      basis_points: reservation.discountBasisPoints,
      max_redemptions: 1,
      max_redemptions_per_customer: 1,
      products: [productOrPriceId],
      ends_at: expiresAt,
    }),
  });
  const result = await response.json() as { id?: unknown; detail?: unknown };
  if (!response.ok || typeof result.id !== "string" || !/^[0-9a-f-]{36}$/i.test(result.id)) {
    console.error("Could not create Polar wallet discount", { status: response.status, error: result.detail });
    throw new Error("WALLET_DISCOUNT_UNAVAILABLE");
  }
  return result.id;
}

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
  if (body.applyWalletCredit !== undefined && typeof body.applyWalletCredit !== "boolean") {
    return NextResponse.json({ error: "Invalid wallet credit selection" }, { status: 400 });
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
  let walletReservation: WalletReservation | null = null;
  const applyWalletCredit = !promoCode && body.applyWalletCredit !== false;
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

  if (auth.user && applyWalletCredit) {
    admin ??= createAdminSupabase();
    if (!admin) return NextResponse.json({ error: "Wallet checkout is not configured" }, { status: 503 });
    const { data: pricingSetting, error: pricingError } = await admin
      .from("site_settings")
      .select("value")
      .eq("key", "pricing")
      .maybeSingle();
    const pricing = typeof pricingSetting?.value === "object" && pricingSetting.value !== null
      ? pricingSetting.value as Record<string, unknown>
      : {};
    const planPrice = pricing[body.plan];
    if (pricingError || typeof planPrice !== "number" || !Number.isFinite(planPrice) || planPrice <= 0) {
      console.error("Could not read the configured plan price for wallet checkout", pricingError);
      return NextResponse.json({ error: "wallet_pricing_unavailable" }, { status: 503 });
    }
    const { data, error } = await admin.rpc("reserve_wallet_credit_for_checkout", {
      p_user_id: auth.user.id,
      p_plan: body.plan,
      p_plan_price: planPrice,
    });
    if (error) {
      if (error.message.includes("WALLET_CHECKOUT_PENDING")) {
        return NextResponse.json({ error: "wallet_checkout_pending" }, { status: 409 });
      }
      console.error("Could not reserve wallet credit for checkout", error.message);
      return NextResponse.json({ error: "wallet_reservation_failed" }, { status: 500 });
    }
    if (data !== null) {
      const reservation = typeof data === "object" && !Array.isArray(data)
        ? data as Record<string, unknown>
        : {};
      if (typeof reservation.reservationId !== "string" ||
        typeof reservation.amount !== "number" ||
        typeof reservation.planPrice !== "number" ||
        typeof reservation.discountBasisPoints !== "number" ||
        reservation.amount <= 0 || reservation.planPrice !== planPrice ||
        reservation.discountBasisPoints < 1 || reservation.discountBasisPoints > 10000) {
        console.error("Wallet reservation RPC returned an invalid response", data);
        return NextResponse.json({ error: "wallet_reservation_failed" }, { status: 500 });
      }
      walletReservation = {
        reservationId: reservation.reservationId,
        amount: reservation.amount,
        planPrice: reservation.planPrice,
        discountBasisPoints: reservation.discountBasisPoints,
      };
    }
  }

  const locale = body.locale === "en" ? "en" : "ar";
  const origin = request.nextUrl.origin;
  const metadata = {
    plan: body.plan,
    locale,
    user_id: auth.user?.id,
    email: auth.user?.email,
    ...(reservedPromo ? { promo_code_id: reservedPromo.promo_id } : {}),
    ...(walletReservation ? { wallet_credit_reservation_id: walletReservation.reservationId } : {}),
  };
  const releaseReservation = async () => {
    if (!reservedPromo || !admin || !auth.user) return;
    const { error } = await admin.rpc("release_discount_promo", {
      p_promo_id: reservedPromo.promo_id,
      p_user_id: auth.user.id,
    });
    if (error) console.error("Could not release unused promo reservation", error.message);
  };
  const releaseWalletReservation = async () => {
    if (!walletReservation || !admin || !auth.user) return;
    const { error } = await admin.rpc("release_wallet_credit_checkout", {
      p_user_id: auth.user.id,
      p_reservation_id: walletReservation.reservationId,
    });
    if (error) console.error("Could not release unused wallet checkout credit", error.message);
  };
  const releaseUnusedReservations = async () => {
    await Promise.all([releaseReservation(), releaseWalletReservation()]);
  };

  try {
    if (provider === "paddle") {
      const priceId = body.plan === "monthly" ? process.env.PADDLE_MONTHLY_PRICE_ID : process.env.PADDLE_YEARLY_PRICE_ID;
      if (!priceId || !process.env.PADDLE_API_KEY) {
        await releaseUnusedReservations();
        return NextResponse.json({ error: "Paddle credentials are incomplete" }, { status: 503 });
      }
      const walletDiscountId = walletReservation
        ? await createWalletProviderDiscount("paddle", walletReservation, priceId)
        : null;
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
          ...(walletDiscountId ? { discount_id: walletDiscountId } : {}),
          custom_data: metadata,
          customer_email: auth.user?.email,
          success_url: `${origin}/${locale === "en" ? "en/" : ""}dashboard`,
        }),
      });
      const result = await response.json() as { data?: { url?: string }; error?: { detail?: string } };
      if (!response.ok || !result.data?.url) {
        await releaseUnusedReservations();
        return NextResponse.json({ error: result.error?.detail ?? "Paddle checkout failed" }, { status: 502 });
      }
      return NextResponse.json({ url: result.data.url });
    }

    const productId = body.plan === "monthly" ? process.env.POLAR_MONTHLY_PRODUCT_ID : process.env.POLAR_YEARLY_PRODUCT_ID;
    if (!productId || !process.env.POLAR_ACCESS_TOKEN) {
      await releaseUnusedReservations();
      return NextResponse.json({ error: "Polar credentials are incomplete" }, { status: 503 });
    }
    const walletDiscountId = walletReservation
      ? await createWalletProviderDiscount("polar", walletReservation, productId)
      : null;
    const response = await fetch("https://api.polar.sh/v1/checkouts/", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.POLAR_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        products: [productId],
        ...(reservedPromo ? { discount_id: reservedPromo.provider_discount_id } : {}),
        ...(walletDiscountId ? { discount_id: walletDiscountId } : {}),
        success_url: `${origin}/${locale === "en" ? "en/" : ""}dashboard`,
        metadata,
        customer_email: auth.user?.email,
      }),
    });
    const result = await response.json() as { url?: string; detail?: string };
    if (!response.ok || !result.url) {
      await releaseUnusedReservations();
      return NextResponse.json({ error: result.detail ?? "Polar checkout failed" }, { status: 502 });
    }
    return NextResponse.json({ url: result.url });
  } catch (error) {
    await releaseUnusedReservations();
    console.error("Could not create hosted checkout", error);
    const walletDiscountUnavailable = error instanceof Error && error.message === "WALLET_DISCOUNT_UNAVAILABLE";
    return NextResponse.json({
      error: walletDiscountUnavailable ? "wallet_discount_unavailable" : "Checkout provider is temporarily unavailable",
    }, { status: walletDiscountUnavailable ? 503 : 502 });
  }
}
