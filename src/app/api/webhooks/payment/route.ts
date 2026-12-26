import { createHmac, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { sendProUpgradeEmail } from "@/lib/emails/send";

function verifyPaddle(raw: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const parts = Object.fromEntries(signature.split(";").map((item) => item.split("=")));
  const timestamp = parts.ts;
  const h1 = parts.h1;
  if (!timestamp || !h1) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}:${raw}`).digest("hex");
  return timingSafeEqual(Buffer.from(expected), Buffer.from(h1));
}

function verifyPolar(raw: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const signed = signature.split(",").find((item) => item.startsWith("v1,"))?.slice(3);
  if (!signed) return false;
  const expected = createHmac("sha256", secret).update(raw).digest("base64");
  return timingSafeEqual(Buffer.from(expected), Buffer.from(signed));
}

export async function POST(request: NextRequest) {
  const raw = await request.text();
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

  const event = JSON.parse(raw) as {
    event_type?: string;
    type?: string;
    data?: {
      status?: string;
      custom_data?: { user_id?: string; email?: string };
      metadata?: { user_id?: string; email?: string };
      customer?: { email?: string };
      customer_email?: string;
      subscription_end_date?: string;
      current_period_end?: string;
    };
  };
  const eventType = event.event_type ?? event.type ?? "";
  const successEvent =
    eventType.includes("subscription") ||
    eventType.includes("checkout") ||
    eventType.includes("order");
  const status = event.data?.status?.toLowerCase();
  if (!successEvent || (status && !["active", "paid", "completed", "succeeded"].includes(status))) {
    return NextResponse.json({ received: true });
  }

  const data = event.data;
  const userId = data?.custom_data?.user_id ?? data?.metadata?.user_id;
  const email = data?.custom_data?.email ?? data?.metadata?.email ?? data?.customer?.email ?? data?.customer_email;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return NextResponse.json({ error: "Supabase admin is not configured" }, { status: 503 });

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
  const subscriptionEnd = data?.subscription_end_date ?? data?.current_period_end;
  const update = {
    plan_tier: "pro",
    subscription_end_date: subscriptionEnd ?? null,
  };
  const query = userId
    ? supabase.from("profiles").select("id,email,plan_tier,subscription_end_date,preferred_locale").eq("id", userId).maybeSingle()
    : email
      ? supabase.from("profiles").select("id,email,plan_tier,subscription_end_date,preferred_locale").eq("email", email).maybeSingle()
      : null;
  if (!query) return NextResponse.json({ error: "No customer identity" }, { status: 400 });
  const { data: profile, error: lookupError } = await query;
  if (lookupError || !profile) {
    console.error("Payment profile lookup failed", lookupError);
    return NextResponse.json({ error: "Customer profile not found" }, { status: 404 });
  }
  const hadActivePro = profile.plan_tier === "pro" &&
    (!profile.subscription_end_date || new Date(profile.subscription_end_date).getTime() > Date.now());
  const { error: updateError } = await supabase.from("profiles").update(update).eq("id", profile.id);
  if (updateError) {
    console.error("Profile upgrade failed", updateError);
    return NextResponse.json({ error: "Profile upgrade failed" }, { status: 500 });
  }

  if (!hadActivePro) {
    try {
      const emailResult = await sendProUpgradeEmail(
        profile.id,
        profile.email,
        subscriptionEnd ?? null,
        profile.preferred_locale === "en" ? "en" : "ar",
      );
      if (!emailResult.sent && emailResult.error !== "Email event is already sent or being delivered") {
        console.error("Could not send payment-triggered Pro upgrade email", emailResult.error);
      }
    } catch (emailError) {
      console.error("Payment-triggered Pro upgrade email request failed", emailError);
    }
  }
  return NextResponse.json({ received: true });
}

