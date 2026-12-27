import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createServerSupabase } from "@/lib/supabase/server";
import { hasSameOrigin } from "@/lib/auth/route";
import { sendProUpgradeEmail } from "@/lib/emails/send";

type AdminRole = "owner" | "support" | "marketer" | "developer";
type EffectiveRole = AdminRole | "user";

interface AdminActionBody {
  action?: "set_plan" | "reset_usage" | "set_role" | "ban_user" | "update_template" | "update_setting" | "create_promo" | "toggle_promo" | "save_announcement" | "update_feedback_status" | "wallet_adjustment";
  targetEmail?: string;
  planTier?: "free" | "pro";
  duration?: "day" | "two_days" | "three_days" | "week" | "two_weeks" | "month" | "quarter" | "year" | "lifetime" | "custom_days" | "free";
  customDays?: number;
  role?: "user" | "support" | "marketer" | "developer" | "owner";
  banned?: boolean;
  templateId?: string;
  labelAr?: string;
  labelEn?: string;
  promptAr?: string;
  promptEn?: string;
  key?: "content" | "pricing" | "promo_banner" | "integrations" | "feature_flags" | "referral_settings";
  value?: Record<string, unknown>;
  promoId?: string;
  code?: string;
  discountPercent?: number;
  promoType?: "discount" | "trial";
  trialDays?: number;
  expiresAt?: string;
  maxUses?: number | null;
  usageLimit?: number | null;
  providerDiscountId?: string;
  announcementId?: string;
  version?: string;
  titleAr?: string;
  titleEn?: string;
  bodyAr?: string;
  bodyEn?: string;
  announcementStatus?: "draft" | "published";
  showModal?: boolean;
  feedbackId?: string;
  feedbackStatus?: "new" | "in_progress" | "resolved";
  amount?: number;
  note?: string;
  idempotencyKey?: string;
}

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > 60000) {
    return NextResponse.json({ error: "Request is too large" }, { status: 413 });
  }
  let body: AdminActionBody;
  try {
    body = (await request.json()) as AdminActionBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (!body.action) return NextResponse.json({ error: "Action is required" }, { status: 400 });

  const serverSupabase = await createServerSupabase();
  if (!serverSupabase) return NextResponse.json({ error: "Supabase is not configured" }, { status: 503 });
  const { data: auth } = await serverSupabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const ownerEmail = (process.env.SUPER_ADMIN_EMAIL ?? "qabdh.app@gmail.com").toLowerCase();
  const { data: profile } = await serverSupabase
    .from("profiles")
    .select("role")
    .eq("id", auth.user.id)
    .maybeSingle();
  const actorRole: EffectiveRole =
    auth.user.email?.toLowerCase() === ownerEmail
      ? "owner"
      : profile?.role === "support" || profile?.role === "marketer" || profile?.role === "developer"
        ? profile.role
        : profile?.role === "owner"
          ? "owner"
          : "user";
  if (!["owner", "support", "marketer", "developer"].includes(actorRole)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return NextResponse.json({ error: "Admin service is not configured" }, { status: 503 });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  let targetInfo: Record<string, unknown> = {};
  let emailWarning: string | undefined;
  if (body.action === "save_announcement") {
    if (actorRole !== "owner") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (
      typeof body.version !== "string" || !/^v\d+(\.\d+){1,2}$/.test(body.version) ||
      typeof body.titleAr !== "string" || !body.titleAr.trim() || body.titleAr.length > 160 ||
      typeof body.titleEn !== "string" || !body.titleEn.trim() || body.titleEn.length > 160 ||
      typeof body.bodyAr !== "string" || !body.bodyAr.trim() || body.bodyAr.length > 5000 ||
      typeof body.bodyEn !== "string" || !body.bodyEn.trim() || body.bodyEn.length > 5000 ||
      (body.announcementStatus !== "draft" && body.announcementStatus !== "published") ||
      typeof body.showModal !== "boolean"
    ) {
      return NextResponse.json({ error: "Invalid announcement details" }, { status: 400 });
    }

    const now = new Date().toISOString();
    const values = {
      version: body.version,
      title_ar: body.titleAr.trim(),
      title_en: body.titleEn.trim(),
      body_ar: body.bodyAr.trim(),
      body_en: body.bodyEn.trim(),
      status: body.announcementStatus,
      show_modal: body.showModal,
      updated_at: now,
    };
    if (body.announcementId) {
      const { data: current, error: currentError } = await admin.from("announcements")
        .select("id,published_at")
        .eq("id", body.announcementId)
        .maybeSingle();
      if (currentError) return NextResponse.json({ error: "Could not load announcement" }, { status: 500 });
      if (!current) return NextResponse.json({ error: "Announcement not found" }, { status: 404 });
      const { error } = await admin.from("announcements").update({
        ...values,
        published_at: body.announcementStatus === "published" ? current.published_at ?? now : null,
      }).eq("id", body.announcementId);
      if (error) return NextResponse.json({ error: error.code === "23505" ? "Version already exists" : "Could not save announcement" }, { status: 400 });
      targetInfo = { announcementId: body.announcementId, version: body.version, status: body.announcementStatus };
    } else {
      const { data, error } = await admin.from("announcements").insert({
        ...values,
        published_at: body.announcementStatus === "published" ? now : null,
      }).select("id").single();
      if (error) return NextResponse.json({ error: error.code === "23505" ? "Version already exists" : "Could not create announcement" }, { status: 400 });
      targetInfo = { announcementId: data.id, version: body.version, status: body.announcementStatus };
    }
  } else if (body.action === "update_feedback_status") {
    if ((actorRole !== "owner" && actorRole !== "support") ||
      typeof body.feedbackId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(body.feedbackId) ||
      !["new", "in_progress", "resolved"].includes(body.feedbackStatus ?? "")) {
      return NextResponse.json({ error: "Forbidden or invalid feedback update" }, { status: 403 });
    }
    const { error } = await admin.from("feedbacks")
      .update({ status: body.feedbackStatus })
      .eq("id", body.feedbackId);
    if (error) return NextResponse.json({ error: "Could not update feedback status" }, { status: 500 });
    targetInfo = { feedbackId: body.feedbackId, status: body.feedbackStatus };
  } else if (body.action === "update_template") {
    if (actorRole !== "owner" && actorRole !== "marketer") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (!body.templateId || !body.labelAr || !body.labelEn || !body.promptAr || !body.promptEn) {
      return NextResponse.json({ error: "Complete template details are required" }, { status: 400 });
    }
    const { error } = await admin
      .from("popular_templates")
      .update({
        label_ar: body.labelAr,
        label_en: body.labelEn,
        prompt_ar: body.promptAr,
        prompt_en: body.promptEn,
        updated_at: new Date().toISOString(),
      })
      .eq("id", body.templateId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    targetInfo = { templateId: body.templateId };
  } else if (body.action === "update_setting") {
    if (!body.key || !body.value) return NextResponse.json({ error: "Setting key and value are required" }, { status: 400 });
    const permittedKeys =
      body.key === "integrations" || body.key === "feature_flags"
        ? ["owner", "developer"].includes(actorRole)
        : actorRole === "owner";
    if (!permittedKeys) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (!["content", "pricing", "promo_banner", "integrations", "feature_flags", "referral_settings"].includes(body.key)) {
      return NextResponse.json({ error: "Invalid setting key" }, { status: 400 });
    }
    if (JSON.stringify(body.value).length > 50000) {
      return NextResponse.json({ error: "Settings payload is too large" }, { status: 413 });
    }
    if (body.key === "pricing") {
      const { monthly, yearly, freeMonthlyExports } = body.value;
      if (![monthly, yearly, freeMonthlyExports].every((value) => typeof value === "number" && Number.isFinite(value) && Number.isInteger(value) && value >= 0 && value <= 100000)) {
        return NextResponse.json({ error: "Invalid pricing values" }, { status: 400 });
      }
    }
    if (body.key === "referral_settings" &&
      (typeof body.value.rewardSar !== "number" || !Number.isFinite(body.value.rewardSar) ||
        body.value.rewardSar < 1 || body.value.rewardSar > 10000 ||
        Math.round(body.value.rewardSar * 100) !== body.value.rewardSar * 100)) {
      return NextResponse.json({ error: "Referral reward must be between 1 and 10,000 SAR with at most two decimals" }, { status: 400 });
    }
    if (body.key === "feature_flags" && (!["aiSmartFill", "maintenanceMode"].every((key) => typeof body.value?.[key] === "boolean"))) {
      return NextResponse.json({ error: "Invalid feature flag values" }, { status: 400 });
    }
    if (body.key === "promo_banner" && (
      typeof body.value.enabled !== "boolean" ||
      typeof body.value.textAr !== "string" || body.value.textAr.length > 300 ||
      typeof body.value.textEn !== "string" || body.value.textEn.length > 300
    )) {
      return NextResponse.json({ error: "Invalid promotion banner values" }, { status: 400 });
    }
    if (body.key === "integrations") {
      const stringFields = ["googleAnalyticsId", "tiktokPixelId", "adsenseId", "customCss", "webhookEndpoints"];
      if (!stringFields.every((key) => typeof body.value?.[key] === "string")) {
        return NextResponse.json({ error: "Invalid integration values" }, { status: 400 });
      }
      if (!/^[A-Z0-9-]{0,32}$/.test(body.value.googleAnalyticsId as string) ||
        !/^[A-Za-z0-9_-]{0,64}$/.test(body.value.tiktokPixelId as string) ||
        !/^(?:ca-pub-\d{8,20})?$/.test(body.value.adsenseId as string) ||
        (body.value.webhookEndpoints as string).split(/\r?\n/).some((entry) => entry && !/^https:\/\/[^\s]{1,500}$/.test(entry))) {
        return NextResponse.json({ error: "Invalid integration identifier or endpoint" }, { status: 400 });
      }
    }
    const { error } = await admin.from("site_settings").upsert({
      key: body.key,
      value: body.value,
      updated_by: auth.user.id,
      updated_at: new Date().toISOString(),
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    targetInfo = { key: body.key };
  } else if (body.action === "create_promo") {
    if (actorRole !== "owner") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const code = body.code?.trim().toUpperCase();
    if (!code || !/^[A-Z0-9_-]{3,32}$/.test(code)) return NextResponse.json({ error: "Invalid promo code" }, { status: 400 });
    const promoType = body.promoType ?? "discount";
    if (promoType !== "discount" && promoType !== "trial") return NextResponse.json({ error: "Invalid promo type" }, { status: 400 });
    if (promoType === "discount" &&
      (!Number.isInteger(body.discountPercent) || (body.discountPercent ?? 0) < 1 || (body.discountPercent ?? 0) > 100)) {
      return NextResponse.json({ error: "Discount must be between 1 and 100" }, { status: 400 });
    }
    if (promoType === "trial" &&
      (!Number.isInteger(body.trialDays) || (body.trialDays ?? 0) < 1 || (body.trialDays ?? 0) > 3650)) {
      return NextResponse.json({ error: "Trial days must be between 1 and 3650" }, { status: 400 });
    }
    const maxUses = body.maxUses ?? body.usageLimit ?? null;
    if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) {
      return NextResponse.json({ error: "Usage limit must be a positive whole number" }, { status: 400 });
    }
    if (promoType === "discount" && body.providerDiscountId && body.providerDiscountId.length > 128) {
      return NextResponse.json({ error: "Payment provider discount ID is too long" }, { status: 400 });
    }
    if (promoType === "discount" && !body.providerDiscountId?.trim()) {
      return NextResponse.json({ error: "Provider discount ID is required for discount codes" }, { status: 400 });
    }
    if (promoType === "trial" && body.providerDiscountId) {
      return NextResponse.json({ error: "Trial codes cannot use a provider discount ID" }, { status: 400 });
    }
    if (body.expiresAt && !Number.isFinite(new Date(body.expiresAt).getTime())) {
      return NextResponse.json({ error: "Invalid promo expiration date" }, { status: 400 });
    }
    const { data, error } = await admin.from("promo_codes").insert({
      code,
      promo_type: promoType,
      discount_percent: promoType === "discount" ? body.discountPercent : null,
      trial_days: promoType === "trial" ? body.trialDays : null,
      expires_at: body.expiresAt || null,
      usage_limit: maxUses,
      max_uses: maxUses,
      provider_discount_id: promoType === "discount" ? body.providerDiscountId?.trim() || null : null,
    }).select("id").single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    targetInfo = { promoId: data.id, code, promoType, maxUses, ...(promoType === "trial" ? { trialDays: body.trialDays } : { discountPercent: body.discountPercent }) };
  } else if (body.action === "toggle_promo") {
    if (actorRole !== "owner" || !body.promoId || typeof body.banned !== "boolean") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const { error } = await admin.from("promo_codes").update({ is_active: body.banned }).eq("id", body.promoId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    targetInfo = { promoId: body.promoId, active: body.banned };
  } else if (body.action === "wallet_adjustment") {
    if (actorRole !== "owner") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const email = body.targetEmail?.trim().toLowerCase();
    const amount = body.amount;
    const note = body.note?.trim();
    if (!email || typeof amount !== "number" || !Number.isFinite(amount) ||
      amount === 0 || Math.abs(amount) > 100000 || Math.round(amount * 100) !== amount * 100 ||
      !note || note.length < 3 || note.length > 240 ||
      typeof body.idempotencyKey !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.idempotencyKey)) {
      return NextResponse.json({ error: "Invalid wallet adjustment" }, { status: 400 });
    }
    const { data: target, error: targetError } = await admin.from("profiles")
      .select("id,email")
      .eq("email", email)
      .maybeSingle();
    if (targetError || !target) return NextResponse.json({ error: "Target user not found" }, { status: 404 });
    const { data: balance, error } = await admin.rpc("adjust_wallet_balance", {
      p_user_id: target.id,
      p_amount: amount,
      p_description: note,
      p_idempotency_key: body.idempotencyKey,
    });
    if (error) {
      const insufficient = error.message.includes("Wallet balance cannot be negative");
      return NextResponse.json({ error: insufficient ? "Wallet balance cannot be negative" : "Wallet adjustment failed" }, { status: insufficient ? 409 : 500 });
    }
    targetInfo = { email: target.email, amount, note, walletBalance: balance };
  } else {
    if (!body.targetEmail) return NextResponse.json({ error: "Target email is required" }, { status: 400 });
    const { data: target, error: targetError } = await admin
      .from("profiles")
      .select("id,email,role,plan_tier,subscription_end_date,preferred_locale")
      .eq("email", body.targetEmail)
      .maybeSingle();
    if (targetError || !target) return NextResponse.json({ error: "Target user not found" }, { status: 404 });

    if (body.action === "set_plan") {
      if (actorRole !== "owner" && actorRole !== "support") {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (actorRole === "support" && body.duration === "free") {
        return NextResponse.json({ error: "Support can only upgrade customers" }, { status: 403 });
      }
      const validDurations = ["day", "two_days", "three_days", "week", "two_weeks", "month", "quarter", "year", "lifetime", "custom_days", "free"];
      if (!body.duration || !validDurations.includes(body.duration)) {
        return NextResponse.json({ error: "Invalid subscription duration" }, { status: 400 });
      }
      if (actorRole === "support" && body.duration === "lifetime") {
        return NextResponse.json({ error: "Support cannot grant lifetime subscriptions" }, { status: 403 });
      }
      if (body.duration === "custom_days" &&
        (!Number.isInteger(body.customDays) || (body.customDays ?? 0) < 1 || (body.customDays ?? 0) > 3650)) {
        return NextResponse.json({ error: "Custom duration must be between 1 and 3650 days" }, { status: 400 });
      }
      const durationDays: Record<string, number> = {
        day: 1, two_days: 2, three_days: 3, week: 7, two_weeks: 14,
        month: 30, quarter: 90, year: 365,
      };
      const days = body.duration === "custom_days"
        ? body.customDays ?? 0
        : durationDays[body.duration] ?? null;
      const existingExpiry = target.plan_tier === "pro" && target.subscription_end_date
        ? new Date(target.subscription_end_date).getTime()
        : 0;
      const hadActivePro = target.plan_tier === "pro" &&
        (!target.subscription_end_date || existingExpiry > Date.now());
      const startsAt = Math.max(Date.now(), Number.isFinite(existingExpiry) ? existingExpiry : 0);
      const subscriptionEndDate = days ? new Date(startsAt + days * 24 * 60 * 60 * 1000).toISOString() : null;
      const { error } = await admin
        .from("profiles")
        .update({
          plan_tier: body.duration === "free" ? "free" : "pro",
          subscription_end_date: subscriptionEndDate,
        })
        .eq("id", target.id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      if (body.duration !== "free" && !hadActivePro) {
        try {
          const emailResult = await sendProUpgradeEmail(
            target.id,
            target.email,
            subscriptionEndDate,
            target.preferred_locale === "en" ? "en" : "ar",
          );
          if (!emailResult.sent && emailResult.error !== "Email event is already sent or being delivered") {
            console.error("Could not send admin-triggered Pro upgrade email", emailResult.error);
            emailWarning = "pro_email_delivery_failed";
          }
        } catch (emailError) {
          console.error("Admin-triggered Pro upgrade email request failed", emailError);
          emailWarning = "pro_email_delivery_failed";
        }
      }
      targetInfo = { email: target.email, duration: body.duration, ...(body.duration === "custom_days" ? { customDays: days } : {}) };
    } else if (body.action === "reset_usage") {
      if (actorRole !== "owner") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      const { error } = await admin
        .from("profiles")
        .update({ monthly_docs_count: 0, usage_month: new Date().toISOString().slice(0, 7) })
        .eq("id", target.id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      targetInfo = { email: target.email };
    } else if (body.action === "set_role") {
      if (actorRole !== "owner") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      if (!body.role || !["user", "support", "marketer", "developer", "owner"].includes(body.role)) {
        return NextResponse.json({ error: "Invalid role" }, { status: 400 });
      }
      if (target.email?.toLowerCase() === ownerEmail && body.role !== "owner") {
        return NextResponse.json({ error: "The primary owner role cannot be revoked" }, { status: 403 });
      }
      if (target.role === "owner" && body.role !== "owner") {
        const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "owner");
        if ((count ?? 0) <= 1) return NextResponse.json({ error: "At least one owner is required" }, { status: 409 });
      }
      const { error } = await admin.from("profiles").update({ role: body.role }).eq("id", target.id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      targetInfo = { email: target.email, role: body.role };
    } else if (body.action === "ban_user") {
      if (actorRole !== "owner") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      if (target.role === "owner" && body.banned) return NextResponse.json({ error: "Owner accounts cannot be suspended" }, { status: 403 });
      const { error } = await admin.auth.admin.updateUserById(target.id, {
        ban_duration: body.banned ? "876000h" : "none",
      });
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      targetInfo = { email: target.email, banned: body.banned };
    } else {
      return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
    }
  }

  const { error: auditError } = await admin.from("admin_audit_logs").insert({
    actor_id: auth.user.id,
    actor_email: auth.user.email ?? "",
    actor_role: actorRole,
    action: body.action,
    target_info: targetInfo,
  });
  if (auditError) {
    console.error("Admin audit log failed", auditError);
    return NextResponse.json({ error: "Action completed but audit logging failed" }, { status: 500 });
  }
  return NextResponse.json({ success: true, ...(emailWarning ? { emailWarning } : {}) });
}

