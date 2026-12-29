import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { hasSameOrigin } from "@/lib/auth/route";

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  if (Number(request.headers.get("content-length") ?? 0) > 3 * 1024 * 1024) {
    return NextResponse.json({ error: "Request is too large" }, { status: 413 });
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (new TextEncoder().encode(rawBody).byteLength > 3 * 1024 * 1024) {
    return NextResponse.json({ error: "Request is too large" }, { status: 413 });
  }

  let body: { name?: unknown; logo?: unknown; iban?: unknown };
  try {
    body = JSON.parse(rawBody) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (
    typeof body.name !== "string" ||
    !body.name.trim() ||
    body.name.length > 120 ||
    (body.logo !== null && typeof body.logo !== "string") ||
    (typeof body.logo === "string" && body.logo.length > 2_900_000) ||
    typeof body.iban !== "string" ||
    body.iban.length > 100
  ) {
    return NextResponse.json({ error: "Invalid sender profile" }, { status: 400 });
  }

  const session = await createServerSupabase();
  if (!session) return NextResponse.json({ error: "Supabase is not configured" }, { status: 503 });
  const { data: auth, error: authError } = await session.auth.getUser();
  if (authError || !auth.user) return NextResponse.json({ error: "Sign in to save your sender profile" }, { status: 401 });

  const admin = createAdminSupabase();
  if (!admin) return NextResponse.json({ error: "Sender profile service is not configured" }, { status: 503 });
  const { error } = await admin.from("profiles").update({
    business_name: body.name.trim(),
    logo_url: body.logo || null,
    iban: body.iban.trim() || null,
  }).eq("id", auth.user.id);
  if (error) {
    console.error("Could not save sender profile", error);
    return NextResponse.json({ error: "Could not save sender profile" }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
