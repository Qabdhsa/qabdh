import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { encryptAuthHandoff } from "@/lib/auth-handoff-crypto";

const cookieName = "qabdh_auth_handoff";
const handoffLifetimeSeconds = 30 * 60;
const handoffTokenPattern = /^[a-f0-9]{64}$/;
const noStoreHeaders = { "Cache-Control": "no-store, max-age=0" };

type HandoffAction = "start" | "complete" | "poll" | "consume" | "cancel";

function isHandoffAction(value: unknown): value is HandoffAction {
  return value === "start" || value === "complete" || value === "poll" || value === "consume" || value === "cancel";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function isValidToken(value: unknown): value is string {
  return typeof value === "string" && handoffTokenPattern.test(value);
}

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;

  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: noStoreHeaders });
}

function originIsAllowed(request: NextRequest): boolean {
  return request.headers.get("origin") === request.nextUrl.origin;
}

export async function POST(request: NextRequest) {
  if (!originIsAllowed(request)) return json({ error: "invalid_origin" }, 403);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_request" }, 400);
  }

  if (!isRecord(body) || !isHandoffAction(body.action)) {
    return json({ error: "invalid_request" }, 400);
  }

  const action = body.action;
  const token = body.token;
  if (!isValidToken(token)) return json({ error: "invalid_request" }, 400);

  const admin = getAdminClient();
  if (!admin) return json({ error: "handoff_unavailable" }, 503);

  const requestHash = hash(token);
  const now = new Date().toISOString();

  if (action === "start") {
    if (typeof body.email !== "string") return json({ error: "invalid_request" }, 400);
    const email = body.email.trim().toLowerCase();
    if (!email.includes("@") || email.length > 320) return json({ error: "invalid_email" }, 400);

    const forwardedFor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const clientIp = forwardedFor || request.headers.get("x-real-ip") || "unknown";
    const ipHash = hash(clientIp);

    const { error: cleanupError } = await admin
      .from("auth_handoffs")
      .delete()
      .lt("expires_at", now);
    if (cleanupError) {
      console.error("Could not clean expired auth handoffs", cleanupError);
      return json({ error: "handoff_unavailable" }, 503);
    }

    const { count, error: limitError } = await admin
      .from("auth_handoffs")
      .select("request_hash", { count: "exact", head: true })
      .eq("ip_hash", ipHash)
      .gt("expires_at", now);
    if (limitError) {
      console.error("Could not check auth handoff rate limit", limitError);
      return json({ error: "handoff_unavailable" }, 503);
    }
    if ((count ?? 0) >= 5) return json({ error: "rate_limited" }, 429);

    const { error } = await admin.from("auth_handoffs").insert({
      request_hash: requestHash,
      expected_email_hash: hash(email),
      ip_hash: ipHash,
      expires_at: new Date(Date.now() + handoffLifetimeSeconds * 1000).toISOString(),
    });
    if (error) {
      console.error("Could not start auth handoff", error);
      return json({ error: "handoff_unavailable" }, 503);
    }

    const response = json({ status: "pending" }, 201);
    response.cookies.set(cookieName, token, {
      httpOnly: true,
      secure: request.nextUrl.protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: handoffLifetimeSeconds,
    });
    return response;
  }

  const { data: handoff, error: lookupError } = await admin
    .from("auth_handoffs")
    .select("expected_email_hash, encrypted_session, expires_at")
    .eq("request_hash", requestHash)
    .maybeSingle();
  if (lookupError) {
    console.error("Could not load auth handoff", lookupError);
    return json({ error: "handoff_unavailable" }, 503);
  }
  if (!handoff || Date.parse(handoff.expires_at) <= Date.now()) {
    return json({ error: "handoff_expired" }, 410);
  }

  if (action === "complete") {
    if (
      typeof body.accessToken !== "string" ||
      body.accessToken.length > 8192 ||
      typeof body.refreshToken !== "string" ||
      body.refreshToken.length > 4096
    ) {
      return json({ error: "invalid_request" }, 400);
    }

    const { data, error } = await admin.auth.getUser(body.accessToken);
    if (error || !data.user?.email) return json({ error: "invalid_session" }, 401);

    const email = data.user.email.trim().toLowerCase();
    if (hash(email) !== handoff.expected_email_hash) {
      return json({ error: "email_mismatch" }, 403);
    }

    const sameDevice = request.cookies.get(cookieName)?.value === token;

    if (!handoff.encrypted_session) {
      const encryptedSession = await encryptAuthHandoff(token, {
        accessToken: body.accessToken,
        refreshToken: body.refreshToken,
        email,
        userId: data.user.id,
      });
      const { data: updated, error: updateError } = await admin
        .from("auth_handoffs")
        .update({ encrypted_session: JSON.stringify(encryptedSession) })
        .eq("request_hash", requestHash)
        .gt("expires_at", new Date().toISOString())
        .is("encrypted_session", null)
        .select("request_hash")
        .maybeSingle();

      if (updateError) {
        console.error("Could not complete auth handoff", updateError);
        return json({ error: "handoff_unavailable" }, 503);
      }
      if (!updated) {
        const { data: latestHandoff, error: latestLookupError } = await admin
          .from("auth_handoffs")
          .select("encrypted_session, expires_at")
          .eq("request_hash", requestHash)
          .maybeSingle();
        if (latestLookupError) {
          console.error("Could not verify auth handoff completion", latestLookupError);
          return json({ error: "handoff_unavailable" }, 503);
        }
        if (
          !latestHandoff?.encrypted_session ||
          Date.parse(latestHandoff.expires_at) <= Date.now()
        ) {
          return json({ error: "handoff_expired" }, 410);
        }
      }
    }

    return sameDevice ? json({ status: "same_device", email }) : json({ status: "handoff_sent" });
  }

  if (action === "poll") {
    if (!handoff.encrypted_session) return json({ status: "pending" });

    let encryptedSession: unknown;
    try {
      encryptedSession = JSON.parse(handoff.encrypted_session);
    } catch (error) {
      console.error("Stored auth handoff payload is invalid", error);
      return json({ error: "handoff_unavailable" }, 503);
    }
    if (
      !isRecord(encryptedSession) ||
      typeof encryptedSession.iv !== "string" ||
      typeof encryptedSession.ciphertext !== "string"
    ) {
      console.error("Stored auth handoff payload has an invalid shape");
      return json({ error: "handoff_unavailable" }, 503);
    }
    return json({ status: "ready", encryptedSession });
  }

  if (action === "consume" || action === "cancel") {
    const { error } = await admin
      .from("auth_handoffs")
      .delete()
      .eq("request_hash", requestHash);
    if (error) {
      console.error("Could not remove auth handoff", error);
      return json({ error: "handoff_unavailable" }, 503);
    }

    const response = json({ status: action === "consume" ? "consumed" : "cancelled" });
    response.cookies.set(cookieName, "", {
      httpOnly: true,
      secure: request.nextUrl.protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return response;
  }

  return json({ error: "invalid_action" }, 400);
}
