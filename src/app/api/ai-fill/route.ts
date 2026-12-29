import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { AIParsedDocument } from "@/types/document";

const responseSchema = {
  type: "OBJECT",
  properties: {
    clientName: { type: "STRING" },
    clientCompany: { type: "STRING" },
    clientPhone: { type: "STRING" },
    documentType: { type: "STRING", enum: ["quotation", "receipt", "invoice"] },
    currency: { type: "STRING", enum: ["SAR", "AED", "KWD", "QAR", "BHD", "OMR", "USD"] },
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          description: { type: "STRING" },
          quantity: { type: "NUMBER" },
          unitPrice: { type: "NUMBER" },
        },
        required: ["description", "quantity", "unitPrice"],
      },
    },
    discount: { type: "NUMBER" },
    discountType: { type: "STRING", enum: ["fixed", "percent"] },
    vatEnabled: { type: "BOOLEAN" },
    notes: { type: "STRING" },
    terms: { type: "STRING" },
  },
  required: ["documentType", "currency", "items", "discountType", "vatEnabled", "notes", "terms"],
};

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { prompt?: string; locale?: "ar" | "en" };
    const prompt = body.prompt?.trim();
    if (!prompt) return NextResponse.json({ error: "Prompt is required" }, { status: 400 });
    if (prompt.length > 800) return NextResponse.json({ error: "Prompt is too long" }, { status: 400 });
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return NextResponse.json({ error: "AI service is not configured" }, { status: 503 });
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (supabaseUrl && serviceKey) {
      const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
      const { data: settings, error } = await supabase.from("site_settings").select("value").eq("key", "feature_flags").maybeSingle();
      if (error) {
        console.error("AI feature flag lookup failed", error);
        return NextResponse.json({ error: "AI feature configuration is unavailable" }, { status: 503 });
      }
      const flags = settings?.value as { aiSmartFill?: boolean } | null;
      if (flags?.aiSmartFill === false) return NextResponse.json({ error: "AI smart fill is temporarily disabled" }, { status: 503 });
    }

    const requestBody = (model: "gemini-2.5-flash" | "gemini-3.5-flash-lite") =>
      JSON.stringify({
        contents: [{
          role: "user",
          parts: [{
            text: `Parse this Saudi/GCC business request into strict JSON. The interface language is ${body.locale ?? "ar"}.
Infer missing values conservatively. If no currency is stated, use SAR. Use professional payment terms. Leave VAT disabled unless the request explicitly asks to include VAT.
Request: ${prompt}`,
          }],
        }],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 800,
          responseMimeType: "application/json",
          responseSchema,
          ...(model === "gemini-2.5-flash" ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
        },
      });

    let response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: requestBody("gemini-2.5-flash"),
      },
    );
    if (response.status === 404) {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: requestBody("gemini-3.5-flash-lite"),
        },
      );
    }
    if (!response.ok) {
      const detail = await response.text();
      console.error("Gemini API error", response.status, detail);
      return NextResponse.json({ error: "AI service unavailable" }, { status: 502 });
    }
    const raw = await response.text();
    const payload = JSON.parse(raw) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = payload.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return NextResponse.json({ error: "AI returned no result" }, { status: 502 });
    const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    const parsed = JSON.parse(cleaned) as AIParsedDocument;
    const mentionsVat = /\bvat\b|ضريبة(?:\s+القيمة\s+المضافة)?|الضريبة/iu.test(prompt);
    const excludesVat = /\b(?:no|without)\s+vat\b|(?:بدون|بلا)\s*(?:ضريبة|الضريبة)|(?:\bvat\b|ضريبة).{0,12}0\s*%|0\s*%.{0,12}(?:\bvat\b|ضريبة)/iu.test(prompt);
    parsed.vatEnabled = mentionsVat && !excludesVat;
    return NextResponse.json(parsed);
  } catch (error) {
    console.error("AI fill failed", error);
    return NextResponse.json({ error: "Could not parse the AI response" }, { status: 500 });
  }
}

