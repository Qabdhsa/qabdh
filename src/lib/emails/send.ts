import "server-only";

import { Resend } from "resend";
import { createAdminSupabase } from "@/lib/supabase/admin";
import {
  getOtpCodeEmailHtml,
  getOtpCodeEmailSubject,
  getPasswordResetEmailHtml,
  getPasswordResetEmailSubject,
  getProUpgradeEmailHtml,
  getWelcomeEmailHtml,
} from "@/lib/emails/templates";
import type { Locale } from "@/types/document";

const sender =
  process.env.RESEND_FROM_EMAIL ??
  "قَـبْـض | Qabdh <no-reply@mail.qabdh.site>";

type MailResult = { sent: true } | { sent: false; error: string };

function getResend(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  return apiKey ? new Resend(apiKey) : null;
}

export async function sendOtpCodeEmail(
  to: string,
  code: string,
  locale: Locale,
  eventId: string,
  codeType: "signup" | "recovery",
): Promise<MailResult> {
  const resend = getResend();
  if (!resend) return { sent: false, error: "RESEND_API_KEY is not configured" };

  try {
    const { error } = await resend.emails.send(
      {
        from: sender,
        to,
        subject: getOtpCodeEmailSubject(locale, codeType),
        html: getOtpCodeEmailHtml(code, locale),
      },
      { idempotencyKey: `auth-otp-${eventId}` },
    );
    if (error) {
      console.error("Resend could not deliver an auth OTP", error.message);
      return { sent: false, error: error.message };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Resend request failed";
    console.error("Resend request for an auth OTP failed", message);
    return { sent: false, error: message };
  }
  return { sent: true };
}

export async function sendPasswordResetEmail(
  to: string,
  code: string,
  locale: Locale,
  eventId: string,
): Promise<MailResult> {
  const resend = getResend();
  if (!resend) return { sent: false, error: "RESEND_API_KEY is not configured" };

  try {
    const { error } = await resend.emails.send(
      {
        from: sender,
        to,
        subject: getPasswordResetEmailSubject(locale),
        html: getPasswordResetEmailHtml(code, locale),
      },
      { idempotencyKey: `password-reset-otp-${eventId}` },
    );
    if (error) {
      console.error("Resend could not deliver a password reset OTP", error.message);
      return { sent: false, error: error.message };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Resend request failed";
    console.error("Resend request for a password reset OTP failed", message);
    return { sent: false, error: message };
  }
  return { sent: true };
}

export async function sendWelcomeEmail(
  userId: string,
  to: string,
  locale: Locale,
): Promise<MailResult> {
  return sendTransactionalEmail({
    eventKey: `welcome-${userId}`,
    eventType: "welcome",
    userId,
    to,
    subject: locale === "ar" ? "مرحباً بك في قَـبْـض" : "Welcome to Qabdh",
    html: getWelcomeEmailHtml(locale),
  });
}

export async function sendProUpgradeEmail(
  userId: string,
  to: string,
  expiresAt: string | null,
  locale: Locale,
): Promise<MailResult> {
  const eventKey = `pro-${userId}-${expiresAt ?? "unspecified"}`;
  return sendTransactionalEmail({
    eventKey,
    eventType: "pro_upgrade",
    userId,
    to,
    subject: locale === "ar" ? "تم تفعيل خطة قَـبْـض Pro" : "Your Qabdh Pro plan is active",
    html: getProUpgradeEmailHtml(locale, expiresAt),
    payload: { expiresAt },
  });
}

async function sendTransactionalEmail({
  eventKey,
  eventType,
  userId,
  to,
  subject,
  html,
  payload = {},
}: {
  eventKey: string;
  eventType: "welcome" | "pro_upgrade";
  userId: string;
  to: string;
  subject: string;
  html: string;
  payload?: Record<string, unknown>;
}): Promise<MailResult> {
  const resend = getResend();
  const admin = createAdminSupabase();
  if (!resend) return { sent: false, error: "RESEND_API_KEY is not configured" };
  if (!admin) return { sent: false, error: "Supabase admin service is not configured" };

  const { data: claimed, error: claimError } = await admin.rpc("claim_transactional_email_event", {
    p_event_key: eventKey,
    p_event_type: eventType,
    p_user_id: userId,
    p_recipient: to,
    p_payload: payload,
  });
  if (claimError) {
    console.error("Could not claim transactional email event", claimError.message);
    return { sent: false, error: "Could not claim transactional email event" };
  }
  if (!claimed) return { sent: false, error: "Email event is already sent or being delivered" };

  let sendError: string | null = null;
  try {
    const { error } = await resend.emails.send(
      { from: sender, to, subject, html },
      { idempotencyKey: eventKey },
    );
    sendError = error?.message ?? null;
  } catch (error) {
    sendError = error instanceof Error ? error.message : "Resend request failed";
  }
  if (sendError) {
    const { error: updateError } = await admin
      .from("transactional_email_events")
      .update({
        status: "failed",
        locked_until: null,
        last_error: sendError.slice(0, 1000),
      })
      .eq("event_key", eventKey)
      .eq("status", "sending");
    if (updateError) console.error("Could not mark transactional email failure", updateError.message);
    console.error("Resend could not deliver transactional email", sendError);
    return { sent: false, error: sendError };
  }

  const { error: updateError } = await admin
    .from("transactional_email_events")
    .update({
      status: "sent",
      sent_at: new Date().toISOString(),
      locked_until: null,
      last_error: null,
    })
    .eq("event_key", eventKey)
    .eq("status", "sending");
  if (updateError) {
    console.error("Email was sent but its delivery record could not be updated", updateError.message);
    return { sent: false, error: "Email was sent, but its delivery record could not be updated" };
  }
  return { sent: true };
}
