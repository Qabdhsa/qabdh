import { createHmac, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { sendProUpgradeEmail } from "@/lib/emails/send";

type ProviderData = {
  id?: string;
  status?: string;
  paid?: boolean;
  total_amount?: number;
  details?: { totals?: { total?: string | number } };
  custom_data?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  customer?: { email?: string | null };
  customer_email?: string;
  subscription_end_date?: string;
  current_period_end?: string;
  billing_period?: { ends_at?: string | null } | null;
  current_billing_period?: { ends_at?: string | null } | null;
  subscription?: { current_period_end?: string | null } | null;
};

function safeEqual(expected: string, actual: string): boolean {
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(actual);
  return expectedBuffer.length === actualBuffer.length && timingSafeEqual(expectedBuffer, actualBuffer);
}

function verifyPaddle(raw: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const parts = Object.fromEntries(signature.split(";").map((item) => {
    const separator = item.indexOf("=");
    return separator < 0 ? [item, ""] : [item.slice(0, separator), item.slice(separator + 1)];
  }));
  const timestamp = parts.ts;
  const h1 = parts.h1;
  if (!timestamp || !h1 || !/^\d+$/.test(timestamp)) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}:${raw}`).digest("hex");
  return safeEqual(expected, h1);
}

function verifyPolar(raw: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const signed = signature.split(",").find((item) => item.startsWith("v1,"))?.slice(3);
  if (!signed) return false;
  const expected = createHmac("sha256", secret).update(raw).digest("base64");
  return safeEqual(expected, signed);
}

function metadataString(data: ProviderData, key: string): string | undefined {
  const value = data.custom_data?.[key] ?? data.metadata?.[key];
  return typeof value === "string" && value.length <= 320 ? value : undefined;
}

function isPositiveAmount(value: unknown): boolean {
  const amount = typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(amount) && amount > 0;
}

function isZeroAmount(value: unknown): boolean {
  const amount = typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(amount) && amount === 0;
}

export async function POST(request: NextRequest) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 1024 * 1024) return NextResponse.json({ error: "Webhook payload is too large" }, { status: 413 });
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > 1024 * 1024) {
    return NextResponse.json({ error: "Webhook payload is too large" }, { status: 413 });
  }
  const provider = process.env.PAYMENT_PROVIDER?.toLowerCase();
  const secret =
    provider === "paddle" ? process.env.PADDLE_WEBHOOK_SECRET : process.env.POLAR_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Webhook secret missing" }, { status: 503 });

  const valid =
    provider === "paddle"
      ? verifyPaddle(raw, request.headers.get("paddle-signature"), secret)
      : provider === "polar"
        ? verifyPolar(raw, request.headers.get("webhook-signature"), secret)
        : false;
  if (!valid) return NextResponse.json({ error: "Invalid signature" }, { status: 401 });

  let event: { event_type?: string; type?: string; event_id?: string; data?: ProviderData };
  try {
    event = JSON.parse(raw) as typeof event;
  } catch {
    return NextResponse.json({ error: "Invalid webhook JSON" }, { status: 400 });
  }
  const eventType = event.event_type ?? event.type ?? "";
  const data = event.data;
  const status = data?.status?.toLowerCase();
  if (!data) return NextResponse.json({ error: "Webhook data is missing" }, { status: 400 });

  const plan = metadataString(data, "plan");
  const isQabdhPlan = plan === "monthly" || plan === "yearly";
  const paddlePaidEvent = provider === "paddle" &&
    eventType === "transaction.completed" &&
    status === "completed" &&
    isPositiveAmount(data.details?.totals?.total);
  const polarPaidEvent = provider === "polar" &&
    eventType === "order.paid" &&
    data.paid === true &&
    status === "paid" &&
    isPositiveAmount(data.total_amount);
  const confirmedPaidEvent = isQabdhPlan && (paddlePaidEvent || polarPaidEvent);
  const paddleZeroWalletCheckout = provider === "paddle" &&
    eventType === "transaction.completed" &&
    status === "completed" &&
    isZeroAmount(data.details?.totals?.total);
  const polarZeroWalletCheckout = provider === "polar" &&
    eventType === "order.paid" &&
    data.paid === true &&
    status === "paid" &&
    isZeroAmount(data.total_amount);
  const zeroWalletCheckoutEvent = paddleZeroWalletCheckout || polarZeroWalletCheckout;
  const supportedAccessEvent = isQabdhPlan && (
    eventType.includes("subscription") ||
    eventType.includes("checkout") ||
    eventType.includes("order") ||
    eventType === "transaction.completed"
  );
  if (!supportedAccessEvent ||
    (status && !["active", "paid", "completed", "succeeded"].includes(status))) {
    return NextResponse.json({ received: true });
  }

  const userId = metadataString(data, "user_id");
  const email = metadataString(data, "email") ?? data.customer?.email ?? data.customer_email;
  const admin = createAdminSupabase();
  if (!admin) return NextResponse.json({ error: "Supabase admin is not configured" }, { status: 503 });

  const query = userId
    ? admin.from("profiles").select("id,email,plan_tier,subscription_end_date,preferred_locale").eq("id", userId).maybeSingle()
    : email
      ? admin.from("profiles").select("id,email,plan_tier,subscription_end_date,preferred_locale").eq("email", email).maybeSingle()
      : null;
  if (!query) return NextResponse.json({ error: "No customer identity" }, { status: 400 });
  const { data: profile, error: lookupError } = await query;
  if (lookupError || !profile) {
    console.error("Payment profile lookup failed", lookupError);
    return NextResponse.json({ error: "Customer profile not found" }, { status: 404 });
  }

  const endDateValue = data.subscription_end_date ??
    data.current_period_end ??
    data.current_billing_period?.ends_at ??
    data.billing_period?.ends_at ??
    data.subscription?.current_period_end;
  const endTimestamp = typeof endDateValue === "string" ? Date.parse(endDateValue) : NaN;
  const isLifetimePro = profile.plan_tier === "pro" && !profile.subscription_end_date;
  if (!isLifetimePro && Number.isFinite(endTimestamp) && endTimestamp > Date.now()) {
    const hadActivePro = profile.plan_tier === "pro" &&
      (!profile.subscription_end_date || new Date(profile.subscription_end_date).getTime() > Date.now());
    const previousEndTimestamp = profile.subscription_end_date ? Date.parse(profile.subscription_end_date) : NaN;
    const effectiveEndTimestamp = Number.isFinite(previousEndTimestamp)
      ? Math.max(endTimestamp, previousEndTimestamp)
      : endTimestamp;
    const effectiveEndDate = new Date(effectiveEndTimestamp).toISOString();
    const { error: updateError } = await admin.from("profiles").update({
      plan_tier: "pro",
      subscription_end_date: effectiveEndDate,
    }).eq("id", profile.id)
      .or(`subscription_end_date.is.null,subscription_end_date.lt.${effectiveEndDate}`);
    if (updateError) {
      console.error("Profile upgrade failed", updateError);
      return NextResponse.json({ error: "Profile upgrade failed" }, { status: 500 });
    }

    if (!hadActivePro) {
      try {
        const emailResult = await sendProUpgradeEmail(
          profile.id,
          profile.email,
          effectiveEndDate,
          profile.preferred_locale === "en" ? "en" : "ar",
        );
        if (!emailResult.sent && emailResult.error !== "Email event is already sent or being delivered") {
          console.error("Could not send payment-triggered Pro upgrade email", emailResult.error);
        }
      } catch (emailError) {
        console.error("Payment-triggered Pro upgrade email request failed", emailError);
      }
    }
  }

  if (confirmedPaidEvent) {
    const stablePaymentId = data.id ?? event.event_id;
    if (stablePaymentId) {
      const reference = `${provider ?? "payment"}:${stablePaymentId}`;
      const { error: rewardError } = await admin.rpc("reward_referral_on_paid_activation", {
        p_referred_user_id: profile.id,
        p_payment_reference: reference,
      });
      if (rewardError) {
        console.error("Could not process paid referral reward", rewardError.message);
        return NextResponse.json({ error: "Referral reward processing failed" }, { status: 500 });
      }

      const promoCodeId = metadataString(data, "promo_code_id");
      if (promoCodeId && isUuid(promoCodeId)) {
        const { error: promoError } = await admin.rpc("complete_discount_promo", {
          p_promo_id: promoCodeId,
          p_user_id: profile.id,
        });
        if (promoError) {
          console.error("Could not complete paid promo redemption", promoError.message);
          return NextResponse.json({ error: "Promo redemption processing failed" }, { status: 500 });
        }
      }
    } else {
      console.error("Confirmed payment webhook had no stable payment reference");
      return NextResponse.json({ error: "Payment reference is missing" }, { status: 400 });
    }
  }

  const walletReservationId = metadataString(data, "wallet_credit_reservation_id");
  if ((confirmedPaidEvent || zeroWalletCheckoutEvent) && walletReservationId && isUuid(walletReservationId)) {
    const stablePaymentId = data.id ?? event.event_id;
    if (!stablePaymentId) {
      console.error("Wallet checkout payment had no stable payment reference");
      return NextResponse.json({ error: "Payment reference is missing" }, { status: 400 });
    }
    const { error: walletError } = await admin.rpc("settle_wallet_credit_checkout", {
      p_user_id: profile.id,
      p_reservation_id: walletReservationId,
      p_payment_reference: `wallet:${provider ?? "payment"}:${stablePaymentId}`,
    });
    if (walletError) {
      console.error("Could not settle wallet credit checkout", walletError.message);
      return NextResponse.json({ error: "Wallet checkout settlement failed" }, { status: 500 });
    }
  }
  return NextResponse.json({ received: true });
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
