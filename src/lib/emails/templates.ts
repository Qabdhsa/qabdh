import type { Locale } from "@/types/document";

const brand = "قَـبْـض | Qabdh";
const siteUrl = "https://www.qabdh.site";
const logoUrl = `${siteUrl}/icon.svg`;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHref(value: string): string {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? escapeHtml(url.toString()) : "#";
  } catch {
    return "#";
  }
}

function renderEmail(
  locale: Locale,
  title: string,
  preview: string,
  content: string,
  options: { externalBranding?: boolean } = {},
): string {
  const direction = locale === "ar" ? "rtl" : "ltr";
  const language = locale === "ar" ? "ar" : "en";
  const externalBranding = options.externalBranding !== false;

  return `<!doctype html>
<html lang="${language}" dir="${direction}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light">
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;background:#f1f5f9;color:#0f172a;font-family:Arial,'IBM Plex Sans Arabic',Tahoma,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preview)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f1f5f9;padding:32px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;overflow:hidden;">
            <tr>
              <td style="padding:28px 32px 20px;text-align:${direction === "rtl" ? "right" : "left"};border-bottom:1px solid #f1f5f9;">
                <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    ${externalBranding ? `<td style="vertical-align:middle;padding-${direction === "rtl" ? "left" : "right"}:10px;">
                      <img src="${logoUrl}" width="46" height="46" alt="${brand}" style="display:block;border:0;border-radius:12px;">
                    </td>` : ""}
                    <td style="vertical-align:middle;font-size:19px;font-weight:800;letter-spacing:.03em;color:#0f172a;">${brand}</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;color:#0f172a;text-align:${direction === "rtl" ? "right" : "left"};line-height:1.8;">
                ${content}
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;text-align:center;color:#64748b;font-size:12px;line-height:1.7;">
                ${externalBranding ? `<a href="${siteUrl}" style="color:#047857;text-decoration:none;font-weight:700;">${brand}</a>` : `<span style="color:#047857;font-weight:700;">${brand}</span>`}
                <div>${locale === "ar" ? "رسالة آلية من منصة قَـبْـض." : "An automated message from Qabdh."}</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function button(href: string, label: string): string {
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:26px 0;">
    <tr>
      <td align="center" bgcolor="#059669" style="border-radius:12px;">
        <a href="${safeHref(href)}" style="display:inline-block;padding:14px 26px;border:1px solid #059669;border-radius:12px;color:#ffffff;background:#059669;font-size:15px;font-weight:700;text-decoration:none;">${escapeHtml(label)}</a>
      </td>
    </tr>
  </table>`;
}

export function getOtpCodeEmailSubject(locale: Locale, codeType: "signup" | "recovery"): string {
  if (locale === "ar") {
    return codeType === "signup" ? "رمز التحقق لحسابك في قَـبْـض" : "رمز استعادة كلمة المرور في قَـبْـض";
  }
  return codeType === "signup" ? "Your Qabdh verification code" : "Your Qabdh password reset code";
}

export function getOtpCodeEmailHtml(code: string, locale: Locale): string {
  const formattedCode = code.replace(/\s/g, "").replace(/(\d{3})(\d{3})/, "$1 $2");
  const content = locale === "ar"
    ? `<h1 style="margin:0 0 12px;color:#0f172a;font-size:25px;line-height:1.5;">رمز التحقق لحسابك</h1>
      <p style="margin:0 0 20px;color:#334155;">استخدم رمز التحقق التالي لتفعيل حسابك في قَـبْـض (صالح لمدة 10 دقائق). لا تشارك هذا الرمز مع أي شخص.</p>
      <div dir="ltr" style="margin:24px auto;padding:18px 12px;border:2px solid #059669;border-radius:14px;background:#ecfdf5;color:#064e3b;text-align:center;font-size:32px;font-weight:800;letter-spacing:.25em;">${escapeHtml(formattedCode)}</div>
      <p style="margin:0;color:#64748b;font-size:13px;">إذا لم تطلب إنشاء حساب، فتجاهل هذه الرسالة.</p>`
    : `<h1 style="margin:0 0 12px;color:#0f172a;font-size:25px;line-height:1.5;">Your verification code</h1>
      <p style="margin:0 0 20px;color:#334155;">Use this code to verify your Qabdh account. It is valid for 10 minutes. Never share this code with anyone.</p>
      <div dir="ltr" style="margin:24px auto;padding:18px 12px;border:2px solid #059669;border-radius:14px;background:#ecfdf5;color:#064e3b;text-align:center;font-size:32px;font-weight:800;letter-spacing:.25em;">${escapeHtml(formattedCode)}</div>
      <p style="margin:0;color:#64748b;font-size:13px;">If you did not request an account, you can ignore this email.</p>`;
  return renderEmail(
    locale,
    getOtpCodeEmailSubject(locale, "signup"),
    locale === "ar" ? "رمز التحقق الآمن لحسابك في قَـبْـض." : "Your secure Qabdh verification code.",
    content,
    { externalBranding: false },
  );
}

export function getPasswordResetEmailSubject(locale: Locale): string {
  return locale === "ar" ? "رمز إعادة تعيين كلمة المرور في قَـبْـض" : "Your Qabdh password reset code";
}

export function getPasswordResetEmailHtml(code: string, locale: Locale): string {
  const formattedCode = code.replace(/\s/g, "").replace(/(\d{3})(\d{3})/, "$1 $2");
  const content = locale === "ar"
    ? `<h1 style="margin:0 0 12px;color:#0f172a;font-size:25px;line-height:1.5;">إعادة تعيين كلمة المرور</h1>
      <p style="margin:0 0 20px;color:#334155;">استخدم الرمز التالي لإعادة تعيين كلمة المرور في قَـبْـض. الرمز صالح لمدة 10 دقائق، ولا تشاركه مع أي شخص.</p>
      <div dir="ltr" style="margin:24px auto;padding:18px 12px;border:2px solid #059669;border-radius:14px;background:#ecfdf5;color:#064e3b;text-align:center;font-size:32px;font-weight:800;letter-spacing:.25em;">${escapeHtml(formattedCode)}</div>
      <p style="margin:0;color:#64748b;font-size:13px;">إذا لم تطلب تغيير كلمة المرور، تجاهل الرسالة وحافظ على أمان حسابك.</p>`
    : `<h1 style="margin:0 0 12px;color:#0f172a;font-size:25px;line-height:1.5;">Reset your password</h1>
      <p style="margin:0 0 20px;color:#334155;">Use this code to reset your Qabdh password. It is valid for 10 minutes. Never share it with anyone.</p>
      <div dir="ltr" style="margin:24px auto;padding:18px 12px;border:2px solid #059669;border-radius:14px;background:#ecfdf5;color:#064e3b;text-align:center;font-size:32px;font-weight:800;letter-spacing:.25em;">${escapeHtml(formattedCode)}</div>
      <p style="margin:0;color:#64748b;font-size:13px;">If you did not request a password change, ignore this email and keep your account secure.</p>`;
  return renderEmail(
    locale,
    getPasswordResetEmailSubject(locale),
    locale === "ar" ? "رمز إعادة تعيين كلمة المرور." : "Your password reset code.",
    content,
    { externalBranding: false },
  );
}

export function getWelcomeEmailHtml(locale: Locale): string {
  const ctaUrl = locale === "ar" ? `${siteUrl}/#builder` : `${siteUrl}/en#builder`;
  const content = locale === "ar"
    ? `<h1 style="margin:0 0 12px;color:#0f172a;font-size:25px;">أهلاً بك في قَـبْـض!</h1>
      <p style="margin:0 0 18px;color:#334155;">يسعدنا انضمامك. أنشئ مستنداتك المهنية وشاركها مع عملائك بسهولة.</p>
      <div style="margin:18px 0;padding:18px;border:1px solid #d1fae5;border-radius:14px;background:#ecfdf5;">
        <p style="margin:0 0 8px;font-weight:700;color:#065f46;">ابدأ مجاناً مع:</p>
        <p style="margin:0;color:#334155;">٣ مستندات مجانية كل شهر، وميزة التعبئة الذكية بالذكاء الاصطناعي لإنشاء عرض السعر أو الفاتورة في ١٥ ثانية.</p>
      </div>
      ${button(ctaUrl, "أنشئ أول عرض سعر أو فاتورة")}
      <p style="margin:0;color:#64748b;font-size:13px;">تقدر تبدأ فوراً بدون إعدادات معقدة.</p>`
    : `<h1 style="margin:0 0 12px;color:#0f172a;font-size:25px;">Welcome to Qabdh!</h1>
      <p style="margin:0 0 18px;color:#334155;">We’re glad you’re here. Create polished business documents and share them with clients in a few clicks.</p>
      <div style="margin:18px 0;padding:18px;border:1px solid #d1fae5;border-radius:14px;background:#ecfdf5;">
        <p style="margin:0 0 8px;font-weight:700;color:#065f46;">Your free plan includes:</p>
        <p style="margin:0;color:#334155;">3 documents each month and AI Smart Fill to prepare a quotation or invoice in about 15 seconds.</p>
      </div>
      ${button(ctaUrl, "Create your first quotation or invoice")}
      <p style="margin:0;color:#64748b;font-size:13px;">You can get started right away.</p>`;

  return renderEmail(locale, locale === "ar" ? "مرحباً بك في قَـبْـض" : "Welcome to Qabdh", locale === "ar" ? "أنشئ أول مستند لك مجاناً." : "Create your first document for free.", content);
}

export function getProUpgradeEmailHtml(locale: Locale, expiresAt: string | null): string {
  const parsedExpiry = expiresAt ? new Date(expiresAt) : null;
  const expiry = parsedExpiry && Number.isFinite(parsedExpiry.getTime())
    ? new Intl.DateTimeFormat(locale === "ar" ? "ar-SA" : "en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
        timeZone: "UTC",
      }).format(parsedExpiry)
    : locale === "ar" ? "غير محدد" : "Not specified";
  const content = locale === "ar"
    ? `<h1 style="margin:0 0 12px;color:#0f172a;font-size:25px;">تم تفعيل قَـبْـض احترافي 👑</h1>
      <p style="margin:0 0 18px;color:#334155;">أصبح حسابك على خطة Pro. تفاصيل اشتراكك:</p>
      <div style="margin:18px 0;padding:18px;border:1px solid #fde68a;border-radius:14px;background:#fffbeb;">
        <p style="margin:0 0 8px;color:#0f172a;"><strong>الخطة:</strong> Pro</p>
        <p style="margin:0;color:#0f172a;"><strong>تاريخ الانتهاء:</strong> ${escapeHtml(expiry)}</p>
      </div>
      <p style="margin:0 0 18px;color:#334155;">استمتع بالمستندات غير المحدودة، وإزالة العلامة المائية، وحفظ بيانات العملاء والمستندات في السحابة.</p>
      ${button(`${siteUrl}/dashboard`, "افتح لوحة التحكم")}`
    : `<h1 style="margin:0 0 12px;color:#0f172a;font-size:25px;">Qabdh Pro is active 👑</h1>
      <p style="margin:0 0 18px;color:#334155;">Your account has been upgraded to Pro. Subscription details:</p>
      <div style="margin:18px 0;padding:18px;border:1px solid #fde68a;border-radius:14px;background:#fffbeb;">
        <p style="margin:0 0 8px;color:#0f172a;"><strong>Plan:</strong> Pro</p>
        <p style="margin:0;color:#0f172a;"><strong>Expiration date:</strong> ${escapeHtml(expiry)}</p>
      </div>
      <p style="margin:0 0 18px;color:#334155;">Enjoy unlimited documents, watermark removal, and cloud-saved clients and documents.</p>
      ${button(`${siteUrl}/en/dashboard`, "Open your dashboard")}`;

  return renderEmail(locale, locale === "ar" ? "تم تفعيل خطة قَـبْـض Pro" : "Your Qabdh Pro plan is active", locale === "ar" ? "تم تفعيل ميزات Pro في حسابك." : "Your Qabdh Pro benefits are ready.", content);
}
