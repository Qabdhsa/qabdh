import { NextRequest, NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";

const categories = new Set(["idea", "bug", "other"]);

export async function POST(request: NextRequest) {
  if (Number(request.headers.get("content-length") ?? 0) > 5000) {
    return NextResponse.json({ error: "Request is too large" }, { status: 413 });
  }

  let body: { category?: unknown; message?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const category = typeof body.category === "string" ? body.category : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!categories.has(category) || message.length < 5 || message.length > 3000) {
    return NextResponse.json({ error: "Enter a valid category and a message between 5 and 3000 characters" }, { status: 400 });
  }

  const supabase = await createServerSupabase();
  if (!supabase) return NextResponse.json({ error: "Supabase is not configured" }, { status: 503 });
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return NextResponse.json({ error: "Sign in to send feedback" }, { status: 401 });

  const { error } = await supabase.from("feedbacks").insert({
    user_id: auth.user.id,
    user_email: auth.user.email ?? "",
    category,
    message,
  });
  if (error) {
    console.error("Could not save user feedback", error);
    return NextResponse.json({ error: "Could not save feedback. Please try again." }, { status: 500 });
  }
  return NextResponse.json({ success: true }, { status: 201 });
}
