import { NextRequest, NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { hasActiveProSubscription } from "@/lib/subscriptions";
import { createDefaultDocument } from "@/lib/defaultDocument";
import type { DocumentData, Locale } from "@/types/document";

type ConversionType = "deposit_receipt" | "final_invoice";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

export async function POST(request: NextRequest) {
  if (Number(request.headers.get("content-length") ?? 0) > 2048) {
    return NextResponse.json({ error: "Request is too large" }, { status: 413 });
  }

  let body: { documentId?: unknown; conversionType?: unknown; locale?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (
    typeof body.documentId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(body.documentId) ||
    (body.conversionType !== "deposit_receipt" && body.conversionType !== "final_invoice") ||
    (body.locale !== "ar" && body.locale !== "en")
  ) {
    return NextResponse.json({ error: "Invalid conversion request" }, { status: 400 });
  }

  const supabase = await createServerSupabase();
  if (!supabase) return NextResponse.json({ error: "Supabase is not configured" }, { status: 503 });
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("plan_tier,subscription_end_date,business_name,logo_url,iban")
    .eq("id", auth.user.id)
    .maybeSingle();
  if (profileError) {
    console.error("Could not verify document conversion subscription", profileError);
    return NextResponse.json({ error: "Could not verify your subscription" }, { status: 500 });
  }
  if (!hasActiveProSubscription(profile)) {
    return NextResponse.json({ error: "Document conversion requires an active Pro subscription", code: "pro_required" }, { status: 403 });
  }

  const conversionType = body.conversionType as ConversionType;
  const { data: existing, error: existingError } = await supabase
    .from("documents")
    .select("id,doc_number")
    .eq("user_id", auth.user.id)
    .eq("source_document_id", body.documentId)
    .eq("conversion_type", conversionType)
    .maybeSingle();
  if (existingError) {
    console.error("Could not check for existing converted document", existingError);
    return NextResponse.json({ error: "Could not check the existing conversion" }, { status: 500 });
  }
  if (existing) return NextResponse.json({ documentId: existing.id, docNumber: existing.doc_number, existing: true });

  const { data: source, error: sourceError } = await supabase
    .from("documents")
    .select("*")
    .eq("id", body.documentId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (sourceError) {
    console.error("Could not load source document for conversion", sourceError);
    return NextResponse.json({ error: "Could not load the source document" }, { status: 500 });
  }
  if (!source) return NextResponse.json({ error: "Document not found" }, { status: 404 });
  if (source.doc_type !== "quotation" && source.doc_type !== "invoice") {
    return NextResponse.json({ error: "Only quotations and invoices can be converted" }, { status: 400 });
  }
  if (source.source_document_id) {
    return NextResponse.json({ error: "Converted documents cannot be converted again" }, { status: 409 });
  }
  if (!Number.isFinite(Number(source.total)) || Number(source.total) <= 0) {
    return NextResponse.json({ error: "Document total must be positive" }, { status: 400 });
  }

  const total = Number(source.total);
  let paymentAmount = 0;
  let amountPaid = 0;
  if (conversionType === "deposit_receipt") {
    const { data: deposit, error: paymentError } = await supabase
      .from("document_payments")
      .select("amount")
      .eq("document_id", source.id)
      .eq("user_id", auth.user.id)
      .eq("payment_kind", "deposit")
      .eq("status", "paid")
      .maybeSingle();
    if (paymentError) {
      console.error("Could not verify deposit payment", paymentError);
      return NextResponse.json({ error: "Could not verify the deposit payment" }, { status: 500 });
    }
    if (!deposit) {
      return NextResponse.json({ error: "Mark the deposit as paid before creating its receipt" }, { status: 409 });
    }
    paymentAmount = Number(deposit.amount);
    amountPaid = paymentAmount;
  } else {
    const { data: payments, error: paymentError } = await supabase
      .from("document_payments")
      .select("amount")
      .eq("document_id", source.id)
      .eq("user_id", auth.user.id)
      .eq("status", "paid");
    if (paymentError) {
      console.error("Could not load paid milestones", paymentError);
      return NextResponse.json({ error: "Could not load recorded payments" }, { status: 500 });
    }
    amountPaid = (payments ?? []).reduce((sum, payment) => sum + Number(payment.amount), 0);
  }

  const locale = body.locale as Locale;
  const base = createDefaultDocument(locale);
  const storedData = isRecord(source.document_data) ? source.document_data as Partial<DocumentData> : {};
  const storedSender: Record<string, unknown> = isRecord(storedData.sender) ? storedData.sender : {};
  const storedClient = isRecord(source.client_data) ? source.client_data : {};
  const sourceItems: unknown[] = Array.isArray(source.items) ? source.items : [];
  const items = sourceItems
    .filter((item): item is Record<string, unknown> => isRecord(item))
    .map((item, index) => ({
      id: stringValue(item.id, `source-${index}`),
      description: stringValue(item.description, ""),
      quantity: Number.isFinite(Number(item.quantity)) ? Number(item.quantity) : 1,
      unitPrice: Number.isFinite(Number(item.unitPrice)) ? Number(item.unitPrice) : 0,
    }));

  const number = `QB-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  const isReceipt = conversionType === "deposit_receipt";
  const documentData: DocumentData = {
    ...base,
    ...storedData,
    type: isReceipt ? "receipt" : "invoice",
    number,
    currency: source.currency,
    sender: {
      ...base.sender,
      ...storedSender,
      name: stringValue(storedSender.name, profile?.business_name || base.sender.name),
      logo: stringValue(storedSender.logo, profile?.logo_url || ""),
      iban: stringValue(storedSender.iban, profile?.iban || ""),
    },
    client: {
      ...base.client,
      name: stringValue(storedClient.name, base.client.name),
      company: stringValue(storedClient.company, ""),
      phone: stringValue(storedClient.phone, ""),
      email: stringValue(storedClient.email, ""),
      city: stringValue(storedClient.city, ""),
      iban: stringValue(storedClient.iban, ""),
      bank: stringValue(storedClient.bank, ""),
      payment: stringValue(storedClient.payment, ""),
      logo: stringValue(storedClient.logo, ""),
    },
    items: items.length ? items : base.items,
    paymentAmount: isReceipt ? paymentAmount : undefined,
    amountPaid: isReceipt ? undefined : amountPaid,
    amountDue: isReceipt ? Math.max(0, total - paymentAmount) : Math.max(0, total - amountPaid),
    sourceDocumentNumber: source.doc_number,
    notes: isReceipt
      ? locale === "ar" ? `إيصال عربون للمستند ${source.doc_number}.` : `Deposit receipt for document ${source.doc_number}.`
      : stringValue(storedData.notes, base.notes),
  };

  const { data: created, error: insertError } = await supabase
    .from("documents")
    .insert({
      user_id: auth.user.id,
      doc_type: documentData.type,
      doc_number: number,
      client_data: documentData.client,
      items: documentData.items,
      document_data: documentData,
      subtotal: isReceipt ? paymentAmount : Number(source.subtotal),
      vat_amount: isReceipt ? 0 : Number(source.vat_amount),
      total: isReceipt ? paymentAmount : total,
      currency: source.currency,
      status: "draft",
      source_document_id: source.id,
      conversion_type: conversionType,
    })
    .select("id,doc_number")
    .single();

  if (insertError) {
    if (insertError.code === "23505") {
      const { data: duplicate } = await supabase
        .from("documents")
        .select("id,doc_number")
        .eq("user_id", auth.user.id)
        .eq("source_document_id", source.id)
        .eq("conversion_type", conversionType)
        .maybeSingle();
      if (duplicate) return NextResponse.json({ documentId: duplicate.id, docNumber: duplicate.doc_number, existing: true });
    }
    console.error("Could not create converted document", insertError);
    return NextResponse.json({ error: "Could not create the converted document" }, { status: 500 });
  }

  return NextResponse.json({ documentId: created.id, docNumber: created.doc_number, existing: false }, { status: 201 });
}
