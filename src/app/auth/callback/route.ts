import { NextRequest, NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const supabase = await createServerSupabase();
  if (!supabase) return NextResponse.redirect(new URL("/", request.url));

  const code = request.nextUrl.searchParams.get("code");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");
  let errorMessage = "";

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    errorMessage = error?.message ?? "";
  } else if (tokenHash) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: type === "signup" ? "signup" : "email",
    });
    errorMessage = error?.message ?? "";
  }

  if (errorMessage) {
    const redirectUrl = new URL("/", request.url);
    redirectUrl.searchParams.set("auth_error", errorMessage);
    return NextResponse.redirect(redirectUrl);
  }
  return NextResponse.redirect(new URL("/dashboard", request.url));
}

