import { createHmac, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { sendMagicLinkEmail } from "@/lib/emails/send";
import type { Locale } from "@/types/document";

type SendLinkRequest = {
  email: string;
  locale: Locale;
  redirectTo: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSendLinkRequest(value: unknown): value is SendLinkRequest {
  return (
    isRecord(value) &&
    typeof value.email === "string" &&
    (value.locale === "ar" || value.locale === "en") &&
    typeof value.redirectTo === "string"
  );
}

function isEmail(value: string): boolean {
  return value.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function allowedOrigins(request: NextRequest): Set<string> {
  const isLocalRequest = ["localhost", "127.0.0.1", "::1"].includes(request.nextUrl.hostname);
  const configured = [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.NEXT_PUBLIC_SITE_URL,
    "https://qabdh.site",
    "https://www.qabdh.site",
    "https://qabdh.vercel.app",
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
  ];
  const origins = new Set(
    configured.flatMap((value) => {
      if (!value) return [];
      try {
        const url = new URL(value);
        const isLocalOrigin = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
        return isLocalOrigin && !isLocalRequest ? [] : [url.origin];
      } catch {
        return [];
      }
    }),
  );
  if (isLocalRequest) {
    origins.add(request.nextUrl.origin);
  }
  return origins;
}

function validatedRedirectTo(value: string, request: NextRequest, locale: Locale): URL | null {
  try {
    const parsed = new URL(value);
    if (
      !allowedOrigins(request).has(parsed.origin) ||
      parsed.pathname !== "/auth/callback" ||
      parsed.username ||
      parsed.password ||
      parsed.hash
    ) {
      return null;
    }

    const redirectTo = new URL("/auth/callback", parsed.origin);
    redirectTo.searchParams.set("locale", locale);
    const handoff = parsed.searchParams.get("handoff");
    if (handoff && /^[a-f0-9]{64}$/.test(handoff)) {
      redirectTo.searchParams.set("handoff", handoff);
    }
    const next = parsed.searchParams.get("next");
    if (next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\")) {
      const safeNext = new URL(next, parsed.origin);
      if (safeNext.origin === parsed.origin) redirectTo.searchParams.set("next", `${safeNext.pathname}${safeNext.search}${safeNext.hash}`);
    }
    return redirectTo;
  } catch {
    return null;
  }
}

function response(body: Record<string, unknown>, status: number, extraHeaders?: HeadersInit): NextResponse {
  const headers = new Headers(extraHeaders);
  headers.set("Cache-Control", "no-store, max-age=0");
  return NextResponse.json(body, { status, headers });
}

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin) {
    return response({ error: "invalid_origin" }, 403);
  }
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 8192) return response({ error: "invalid_request" }, 413);

  let body: unknown;
  try {
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 8192) {
      return response({ error: "invalid_request" }, 413);
    }
    body = JSON.parse(rawBody) as unknown;
  } catch {
    return response({ error: "invalid_request" }, 400);
  }
  if (!isSendLinkRequest(body)) return response({ error: "invalid_request" }, 400);

  const email = body.email.trim().toLowerCase();
  const redirectTo = validatedRedirectTo(body.redirectTo, request, body.locale);
  if (!isEmail(email) || !redirectTo) return response({ error: "invalid_request" }, 400);

  const admin = createAdminSupabase();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!admin || !serviceKey || !process.env.RESEND_API_KEY) {
    return response({ error: "auth_unavailable" }, 503);
  }

  const clientIp =
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  const emailHash = createHmac("sha256", serviceKey).update(email).digest("hex");
  const ipHash = createHmac("sha256", serviceKey).update(clientIp).digest("hex");
  const generationId = randomUUID();
  const { data: allowed, error: limitError } = await admin.rpc("reserve_auth_email_send", {
    p_email_hash: emailHash,
    p_ip_hash: ipHash,
    p_generation_id: generationId,
  });
  if (limitError) {
    console.error("Could not check magic-link rate limit", limitError.message);
    return response({ error: "auth_unavailable" }, 503);
  }
  if (!allowed) {
    return response({ error: "rate_limited", retryAfter: 60 }, 429, { "Retry-After": "60" });
  }

  redirectTo.searchParams.set("authRequestId", generationId);

  try {
    const { error: createError } = await admin.auth.admin.createUser({
      email,
      email_confirm: false,
    });
    const existingAccount =
      createError?.code === "email_exists" ||
      Boolean(createError && /already (registered|exists)|already been registered/i.test(createError.message));
    if (createError && !existingAccount) {
      console.error("Could not provision passwordless account", createError.message);
      return response({ error: "auth_unavailable" }, 503);
    }

    const { data, error: linkError } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email,
      options: { redirectTo: redirectTo.toString() },
    });
    if (linkError || !data.properties.action_link) {
      console.error("Could not generate magic link", linkError?.message ?? "Missing action link");
      return response({ error: "auth_unavailable" }, 503);
    }

    const delivery = await sendMagicLinkEmail(email, data.properties.action_link, body.locale, generationId);
    if (!delivery.sent) {
      console.error("Magic-link delivery failed", delivery.error);
      return response({ error: "email_delivery_failed" }, 502);
    }

    return response({ success: true }, 200);
  } catch (error) {
    console.error("Unexpected magic-link request failure", error);
    return response({ error: "auth_unavailable" }, 503);
  }
}
