import { NextRequest, NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";

const emailOtpTypes = ["signup", "invite", "magiclink", "recovery", "email_change", "email"] as const;
type EmailOtpType = (typeof emailOtpTypes)[number];

function isEmailOtpType(type: string | null): type is EmailOtpType {
  return type !== null && emailOtpTypes.some((emailOtpType) => emailOtpType === type);
}

export async function GET(request: NextRequest) {
  const locale = request.nextUrl.searchParams.get("locale") === "en" ? "en" : "ar";
  const code = request.nextUrl.searchParams.get("code");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");
  const supabase = await createServerSupabase();
  if (!supabase) return NextResponse.redirect(new URL("/auth/error", request.url));

  try {
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) return NextResponse.redirect(new URL("/auth/error", request.url));
    } else if (tokenHash && isEmailOtpType(type)) {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type,
      });
      if (error) return NextResponse.redirect(new URL("/auth/error", request.url));
    } else {
      return NextResponse.redirect(new URL("/auth/error", request.url));
    }
  } catch (error) {
    console.error("Supabase auth callback failed", error);
    return NextResponse.redirect(new URL("/auth/error", request.url));
  }

  return NextResponse.redirect(new URL(locale === "en" ? "/en/dashboard" : "/dashboard", request.url));
}

