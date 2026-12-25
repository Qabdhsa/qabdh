import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export async function POST(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return NextResponse.json({ error: "Template tracking is not configured" }, { status: 503 });
  }
  const body = (await request.json()) as {
    templateId?: string;
    categoryKey?: string;
    prompt?: string;
  };
  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
  let templateId = body.templateId;
  if (!templateId && body.categoryKey) {
    const { data } = await supabase
      .from("popular_templates")
      .select("id")
      .eq("category_key", body.categoryKey)
      .maybeSingle();
    templateId = data?.id;
  }
  if (!templateId && body.prompt) {
    const prompt = body.prompt.toLowerCase();
    const category =
      /هوية|brand|identity/.test(prompt)
        ? "brand_design"
        : /موقع|website|web|متجر/.test(prompt)
          ? "web_dev"
          : /تصوير|photograph|photo/.test(prompt)
            ? "photography"
            : null;
    if (category) {
      const { data } = await supabase
        .from("popular_templates")
        .select("id")
        .eq("category_key", category)
        .maybeSingle();
      templateId = data?.id;
    }
  }
  if (!templateId) return NextResponse.json({ updated: false });
  const { error } = await supabase.rpc("increment_template_usage", { target_id: templateId });
  if (error) {
    console.error("Template usage update failed", error);
    return NextResponse.json({ error: "Could not update template usage" }, { status: 500 });
  }
  return NextResponse.json({ updated: true });
}

