import { createHmac, randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Locale } from "@/types/document";

export function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
  extraHeaders?: HeadersInit,
): NextResponse {
  const headers = new Headers(extraHeaders);
  headers.set("Cache-Control", "no-store, max-age=0");
  return NextResponse.json(body, {
    status,
    headers,
  });
}

export async function readJson(request: NextRequest): Promise<unknown | null> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 8192) return null;
  try {
    const body = await request.text();
    if (new TextEncoder().encode(body).byteLength > 8192) return null;
    return JSON.parse(body) as unknown;
  } catch {
    return null;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  return value.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isValidPassword(value: string): boolean {
  return value.length >= 8 && value.length <= 128;
}

export function isLocale(value: unknown): value is Locale {
  return value === "ar" || value === "en";
}

export function hasSameOrigin(request: NextRequest): boolean {
  return request.headers.get("origin") === request.nextUrl.origin;
}

export function createSessionClient(request: NextRequest, response: NextResponse) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;

  return createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
}

export async function reserveEmailCooldown(
  request: NextRequest,
  email: string,
): Promise<{ allowed: true } | { allowed: false; cooldownRemaining: number } | { allowed: false; unavailable: true }> {
  const admin = createAdminSupabase();
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!admin || !secret) return { allowed: false, unavailable: true };

  const clientIp =
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  const emailHash = createHmac("sha256", secret).update(email).digest("hex");
  const ipHash = createHmac("sha256", secret).update(clientIp).digest("hex");
  const { data: allowed, error } = await admin.rpc("reserve_auth_email_send", {
    p_email_hash: emailHash,
    p_ip_hash: ipHash,
    p_generation_id: randomUUID(),
  });

  if (error) {
    console.error("Could not check auth email cooldown", error.message);
    return { allowed: false, unavailable: true };
  }
  return allowed
    ? { allowed: true }
    : { allowed: false, cooldownRemaining: 60 };
}

export async function ensureAuthProfile(
  user: User,
  locale: Locale,
  fullName?: string,
): Promise<{ ok: true } | { ok: false }> {
  const admin = createAdminSupabase();
  if (!admin || !user.email) return { ok: false };

  const { error: insertError } = await admin
    .from("profiles")
    .upsert(
      { id: user.id, email: user.email, preferred_locale: locale },
      { onConflict: "id", ignoreDuplicates: true },
    );
  if (insertError) {
    console.error("Could not ensure auth profile", insertError.message);
    return { ok: false };
  }

  const { error: localeError } = await admin
    .from("profiles")
    .update({ email: user.email, preferred_locale: locale })
    .eq("id", user.id);
  if (localeError) {
    console.error("Could not update auth profile locale", localeError.message);
    return { ok: false };
  }

  if (fullName?.trim()) {
    const { error } = await admin
      .from("profiles")
      .update({ business_name: fullName.trim().slice(0, 120) })
      .eq("id", user.id)
      .eq("business_name", "");
    if (error) {
      console.error("Could not save auth profile name", error.message);
      return { ok: false };
    }
  }

  const referralCode = user.app_metadata?.qabdh_referral_code;
  if (typeof referralCode === "string" && /^[A-F0-9]{6,32}$/i.test(referralCode)) {
    const { error } = await admin.rpc("register_referral", {
      p_user_id: user.id,
      p_code: referralCode.toUpperCase(),
    });
    if (error) {
      console.error("Could not register signup referral", error.message);
    }
  }

  const ownerEmail = normalizeEmail(process.env.SUPER_ADMIN_EMAIL ?? "qabdh.app@gmail.com");
  if (normalizeEmail(user.email) === ownerEmail) {
    const { error } = await admin.from("profiles").update({ role: "owner" }).eq("id", user.id);
    if (error) {
      console.error("Could not assign configured owner role", error.message);
      return { ok: false };
    }
  }

  return { ok: true };
}
