import { NextRequest, NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { hasActiveProSubscription } from "@/lib/subscriptions";
import { generateGeminiText } from "@/lib/ai/gemini";
import { hasSameOrigin } from "@/lib/auth/route";

type CurrencyTotals = { currency: string; collected: number; pending: number; expenses: number };

function parseJson(text: string): unknown {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  return JSON.parse(cleaned) as unknown;
}

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > 1024) {
    return NextResponse.json({ error: "Request is too large" }, { status: 413 });
  }
  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (new TextEncoder().encode(rawBody).byteLength > 1024) {
    return NextResponse.json({ error: "Request is too large" }, { status: 413 });
  }
  let body: { locale?: unknown };
  try {
    body = JSON.parse(rawBody) as { locale?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (body.locale !== "ar" && body.locale !== "en") {
    return NextResponse.json({ error: "Unsupported locale" }, { status: 400 });
  }

  const supabase = await createServerSupabase();
  if (!supabase) return NextResponse.json({ error: "Supabase is not configured" }, { status: 503 });
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return NextResponse.json({ error: "Sign in to use the AI advisor" }, { status: 401 });
  const { data: profile, error: profileError } = await supabase.from("profiles")
    .select("plan_tier,subscription_end_date")
    .eq("id", auth.user.id)
    .maybeSingle();
  if (profileError) {
    console.error("Could not verify AI advisor subscription", profileError);
    return NextResponse.json({ error: "Could not verify your subscription" }, { status: 500 });
  }
  if (!hasActiveProSubscription(profile)) {
    return NextResponse.json({ error: "The AI business advisor requires Pro", code: "pro_required" }, { status: 403 });
  }

  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const month = monthStart.toISOString();
  const [documentsResult, paymentsResult, expensesResult] = await Promise.all([
    supabase.from("documents")
      .select("id,total,vat_amount,currency,status,source_document_id,created_at")
      .eq("user_id", auth.user.id),
    supabase.from("document_payments")
      .select("document_id,amount,currency,status,paid_at,created_at")
      .eq("user_id", auth.user.id),
    supabase.from("expenses")
      .select("amount,currency,expense_date")
      .eq("user_id", auth.user.id)
      .gte("expense_date", month.slice(0, 10)),
  ]);
  if (documentsResult.error || paymentsResult.error || expensesResult.error) {
    console.error("Could not load anonymized AI advisor totals", {
      documents: documentsResult.error?.message,
      payments: paymentsResult.error?.message,
      expenses: expensesResult.error?.message,
    });
    return NextResponse.json({ error: "Could not calculate business totals" }, { status: 500 });
  }

  const documents = documentsResult.data ?? [];
  const payments = paymentsResult.data ?? [];
  const totals = new Map<string, CurrencyTotals>();
  const getTotals = (currency: string) => {
    const existing = totals.get(currency);
    if (existing) return existing;
    const created = { currency, collected: 0, pending: 0, expenses: 0 };
    totals.set(currency, created);
    return created;
  };
  const scheduledDocuments = new Set(payments.map((payment) => payment.document_id));
  const documentsById = new Map(documents.map((document) => [document.id, document]));

  for (const document of documents) {
    if (document.source_document_id || scheduledDocuments.has(document.id)) continue;
    const value = Number(document.total);
    if (!Number.isFinite(value) || value < 0) continue;
    const aggregate = getTotals(document.currency);
    if (document.status === "paid") aggregate.collected += Math.max(0, value - Number(document.vat_amount || 0));
    else aggregate.pending += value;
  }
  for (const payment of payments) {
    const amount = Number(payment.amount);
    if (!Number.isFinite(amount) || amount < 0) continue;
    const aggregate = getTotals(payment.currency);
    if (payment.status === "paid") {
      const source = documentsById.get(payment.document_id);
      const sourceTotal = Number(source?.total ?? 0);
      const netRatio = sourceTotal > 0
        ? Math.max(0, sourceTotal - Number(source?.vat_amount ?? 0)) / sourceTotal
        : 1;
      aggregate.collected += amount * netRatio;
    } else {
      aggregate.pending += amount;
    }
  }
  for (const expense of expensesResult.data ?? []) {
    const amount = Number(expense.amount);
    if (Number.isFinite(amount) && amount > 0) getTotals(expense.currency).expenses += amount;
  }

  const metrics = Array.from(totals.values()).map((entry) => ({
    currency: entry.currency,
    collected: Number(entry.collected.toFixed(2)),
    pending: Number(entry.pending.toFixed(2)),
    expensesThisMonth: Number(entry.expenses.toFixed(2)),
  }));
  const result = await generateGeminiText(
    `You are a practical small-business advisor. Give exactly 3 concise, actionable recommendations in ${body.locale === "ar" ? "Saudi/Gulf Arabic" : "English"}. Use only these anonymized numeric totals; do not ask for customer names or invent facts. Return JSON only as {"recommendations":["...","...","..."]}.\n\n<totals>${JSON.stringify(metrics)}</totals>`,
    { json: true, maxOutputTokens: 500, temperature: 0.3 },
  );
  if (!result.ok) {
    return NextResponse.json({
      error: result.error === "not_configured" ? "AI service is not configured" : "AI service unavailable",
      code: result.error === "not_configured" ? "ai_not_configured" : "ai_unavailable",
    }, { status: 503 });
  }
  try {
    const parsed = parseJson(result.text);
    const recommendations = typeof parsed === "object" && parsed !== null && "recommendations" in parsed
      ? parsed.recommendations
      : null;
    if (!Array.isArray(recommendations) || recommendations.length !== 3 ||
      !recommendations.every((item): item is string =>
        typeof item === "string" && item.trim().length > 0 && item.length <= 240)) {
      throw new Error("Invalid recommendations payload");
    }
    return NextResponse.json({ recommendations: recommendations.map((item) => item.trim()) });
  } catch (error) {
    console.error("AI advisor returned invalid JSON", error);
    return NextResponse.json({ error: "AI returned an invalid response", code: "ai_invalid_response" }, { status: 502 });
  }
}
