import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { sendWelcomeEmail } from "@/lib/emails/send";
import type { Locale } from "@/types/document";

function getLocale(value: string | null): Locale {
  return value === "en" ? "en" : "ar";
}

function homeUrl(request: NextRequest, locale: Locale, error: "expired" | "service"): URL {
  const destination = new URL(locale === "en" ? "/en" : "/", request.nextUrl.origin);
  destination.searchParams.set("auth_error", error);
  return destination;
}

function getSafeDestination(request: NextRequest, locale: Locale): URL {
  const requested = request.nextUrl.searchParams.get("next");
  if (requested && requested.startsWith("/") && !requested.startsWith("//") && !requested.includes("\\")) {
    const destination = new URL(requested, request.nextUrl.origin);
    if (destination.origin === request.nextUrl.origin && destination.pathname !== "/auth/callback") {
      return destination;
    }
  }
  return new URL(locale === "en" ? "/en/dashboard" : "/dashboard", request.nextUrl.origin);
}

async function completeHandoff(
  request: NextRequest,
  token: string,
  accessToken: string,
  refreshToken: string,
): Promise<void> {
  const response = await fetch(new URL("/api/auth/handoff", request.url), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: request.nextUrl.origin,
      Cookie: request.headers.get("cookie") ?? "",
    },
    body: JSON.stringify({ action: "complete", token, accessToken, refreshToken }),
    cache: "no-store",
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const error =
      typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
        ? body.error
        : `handoff_failed_${response.status}`;
    throw new Error(error);
  }
}

export async function GET(request: NextRequest) {
  const locale = getLocale(request.nextUrl.searchParams.get("locale"));
  const authError = request.nextUrl.searchParams.get("error");
  if (authError) {
    return NextResponse.redirect(homeUrl(request, locale, "expired"));
  }

  const admin = createAdminSupabase();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!admin || !supabaseUrl || !supabaseAnonKey) {
    return NextResponse.redirect(homeUrl(request, locale, "service"));
  }

  const authRequestId = request.nextUrl.searchParams.get("authRequestId");
  if (!authRequestId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(authRequestId)) {
    return NextResponse.redirect(homeUrl(request, locale, "expired"));
  }
  const { data: current, error: currentError } = await admin.rpc("is_auth_link_current", {
    p_generation_id: authRequestId,
  });
  if (currentError) {
    console.error("Could not verify magic-link generation", currentError.message);
    return NextResponse.redirect(homeUrl(request, locale, "service"));
  }
  if (!current) return NextResponse.redirect(homeUrl(request, locale, "expired"));

  const response = NextResponse.redirect(getSafeDestination(request, locale));
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const code = request.nextUrl.searchParams.get("code");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      console.error("Could not exchange magic-link code", error.message);
      return NextResponse.redirect(homeUrl(request, locale, "expired"));
    }
  } else if (tokenHash && (type === "magiclink" || type === "email")) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });
    if (error) {
      console.error("Could not verify magic-link token", error.message);
      return NextResponse.redirect(homeUrl(request, locale, "expired"));
    }
  } else {
    return NextResponse.redirect(homeUrl(request, locale, "expired"));
  }

  const { data: userData, error: userError } = await supabase.auth.getUser();
  const user = userData.user;
  if (userError || !user?.email) {
    console.error("Could not load authenticated user in callback", userError?.message ?? "Missing user email");
    return NextResponse.redirect(homeUrl(request, locale, "expired"));
  }

  const ownerEmail = (process.env.SUPER_ADMIN_EMAIL ?? "qabdh.app@gmail.com").trim().toLowerCase();
  const isOwner = user.email.toLowerCase() === ownerEmail;
  const { error: profileError } = await admin
    .from("profiles")
    .upsert(
      { id: user.id, email: user.email, preferred_locale: locale },
      { onConflict: "id" },
    );
  if (profileError) {
    console.error("Could not ensure auth profile", profileError.message);
    return NextResponse.redirect(homeUrl(request, locale, "service"));
  }

  if (isOwner) {
    const { error } = await admin.from("profiles").update({ role: "owner" }).eq("id", user.id);
    if (error) {
      console.error("Could not assign configured owner role", error.message);
      return NextResponse.redirect(homeUrl(request, locale, "service"));
    }
  }

  try {
    const welcome = await sendWelcomeEmail(user.id, user.email, locale);
    if (!welcome.sent && welcome.error !== "Email event is already sent or being delivered") {
      console.error("Welcome email could not be delivered", welcome.error);
    }
  } catch (error) {
    console.error("Welcome email request failed", error);
  }

  const handoffToken = request.nextUrl.searchParams.get("handoff");
  const { data: sessionResult } = await supabase.auth.getSession();
  if (handoffToken && /^[a-f0-9]{64}$/.test(handoffToken) && sessionResult.session) {
    try {
      await completeHandoff(
        request,
        handoffToken,
        sessionResult.session.access_token,
        sessionResult.session.refresh_token,
      );
    } catch (error) {
      console.error("Could not complete cross-device auth handoff", error);
    }
  }

  return response;
}
