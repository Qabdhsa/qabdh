import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createServerSupabase } from "@/lib/supabase/server";

function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

function hashIp(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as { deviceHash?: string };
  const deviceHash = body.deviceHash?.trim();
  if (!deviceHash || !/^[a-f0-9]{64}$/i.test(deviceHash)) {
    return NextResponse.json({ error: "A valid device identifier is required" }, { status: 400 });
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return NextResponse.json({ error: "Export tracking is not configured" }, { status: 503 });
  }

  const serverSupabase = await createServerSupabase();
  const { data: auth } = serverSupabase ? await serverSupabase.auth.getUser() : { data: { user: null } };
  const month = currentMonth();
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || request.headers.get("x-real-ip") || "unknown";
  const ipHash = hashIp(ip);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  if (auth.user) {
    const { data: profile, error } = await admin
      .from("profiles")
      .select("plan_tier, monthly_docs_count, usage_month")
      .eq("id", auth.user.id)
      .maybeSingle();
    if (error) {
      console.error("Profile export limit lookup failed", error);
      return NextResponse.json({ error: "Could not verify export limit" }, { status: 500 });
    }
    if (!profile) {
      return NextResponse.json({ error: "Profile not found" }, { status: 404 });
    }
    if (profile.plan_tier === "pro") {
      return NextResponse.json({ allowed: true, scope: "pro" });
    }

    const count = profile.usage_month === month ? profile.monthly_docs_count : 0;
    if (count >= 3) {
      return NextResponse.json({ allowed: false, reason: "monthly_limit", scope: "user" });
    }
    const { data: deviceAllowed, error: deviceError } = await admin.rpc("reserve_device_export_limit", {
      p_device_hash: deviceHash,
      p_ip_hash: ipHash,
      p_usage_month: month,
    });
    if (deviceError) {
      console.error("Device export limit failed", deviceError);
      return NextResponse.json({ error: "Could not verify device limit" }, { status: 500 });
    }
    if (!deviceAllowed) {
      return NextResponse.json({ allowed: false, reason: "device_limit", scope: "user" });
    }
    const { error: updateError } = await admin
      .from("profiles")
      .update({ monthly_docs_count: count + 1, usage_month: month })
      .eq("id", auth.user.id);
    if (updateError) {
      console.error("Profile export count update failed", updateError);
      return NextResponse.json({ error: "Could not update export count" }, { status: 500 });
    }
    return NextResponse.json({ allowed: true, scope: "user" });
  }

  if (request.cookies.get("qabdh_guest_export")) {
    return NextResponse.json({ allowed: false, reason: "guest_limit", scope: "guest" });
  }
  const { data: deviceAllowed, error: deviceError } = await admin.rpc("reserve_device_export_limit", {
    p_device_hash: deviceHash,
    p_ip_hash: ipHash,
    p_usage_month: month,
  });
  if (deviceError) {
    console.error("Guest device export limit failed", deviceError);
    return NextResponse.json({ error: "Could not verify device limit" }, { status: 500 });
  }
  if (!deviceAllowed) {
    return NextResponse.json({ allowed: false, reason: "device_limit", scope: "guest" });
  }
  const response = NextResponse.json({ allowed: true, scope: "guest" });
  response.cookies.set("qabdh_guest_export", "1", {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 31,
  });
  return response;
}

