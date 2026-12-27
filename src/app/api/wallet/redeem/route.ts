import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { hasSameOrigin } from "@/lib/auth/route";

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "invalid_origin" }, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > 1024) {
    return NextResponse.json({ error: "Request is too large" }, { status: 413 });
  }
  let body: { idempotencyKey?: unknown };
  try {
    body = await request.json() as { idempotencyKey?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (typeof body.idempotencyKey !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.idempotencyKey)) {
    return NextResponse.json({ error: "Invalid redemption request" }, { status: 400 });
  }

  const session = await createServerSupabase();
  if (!session) return NextResponse.json({ error: "Supabase is not configured" }, { status: 503 });
  const { data: auth, error: authError } = await session.auth.getUser();
  if (authError || !auth.user) return NextResponse.json({ error: "Sign in to redeem rewards" }, { status: 401 });
  const admin = createAdminSupabase();
  if (!admin) return NextResponse.json({ error: "Wallet service is not configured" }, { status: 503 });

  const { data, error } = await admin.rpc("redeem_wallet_for_pro", {
    p_user_id: auth.user.id,
    p_idempotency_key: body.idempotencyKey,
  });
  if (error) {
    const message = error.message.includes("Insufficient wallet balance")
      ? "insufficient_balance"
      : error.message.includes("reserved for a pending checkout")
        ? "wallet_credit_reserved"
      : error.message.includes("Lifetime Pro")
        ? "lifetime_pro_active"
        : "wallet_redemption_failed";
    return NextResponse.json({ error: message }, { status: message === "wallet_redemption_failed" ? 500 : 409 });
  }
  if (typeof data !== "object" || data === null || !("success" in data) || data.success !== true) {
    console.error("Wallet redemption RPC returned an invalid response", data);
    return NextResponse.json({ error: "wallet_redemption_failed" }, { status: 500 });
  }
  return NextResponse.json(data);
}
