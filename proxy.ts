import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

const allowedRoles = new Set(["owner", "support", "marketer", "developer"]);

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.redirect(new URL("/", request.url));

  const response = NextResponse.next();
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.redirect(new URL("/", request.url));

  const ownerEmail = (process.env.SUPER_ADMIN_EMAIL ?? "qabdh.app@gmail.com").trim().toLowerCase();
  if (auth.user.email?.trim().toLowerCase() === ownerEmail) return response;

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", auth.user.id)
    .maybeSingle();
  if (error) {
    console.error("Failed to verify admin role", error);
    return NextResponse.json({ error: "Could not verify admin access" }, { status: 503 });
  }
  if (!profile || !allowedRoles.has(profile.role)) {
    return NextResponse.redirect(new URL("/", request.url));
  }
  return response;
}

export const config = {
  matcher: ["/admin/:path*"],
};

