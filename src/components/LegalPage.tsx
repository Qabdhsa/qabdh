import type { Locale } from "@/types/document";

export function LegalPage({ locale, kind }: { locale: Locale; kind: "privacy" | "terms" | "disclaimer" }) {
  const ar = locale === "ar";
  const title =
    kind === "privacy"
      ? ar ? "سياسة الخصوصية" : "Privacy Policy"
      : kind === "terms"
        ? ar ? "الشروط والأحكام" : "Terms and Conditions"
        : ar ? "إخلاء المسؤولية" : "Disclaimer";
  const sections =
    kind === "privacy"
      ? ar
        ? [
            ["البيانات التي نعالجها", "تعالج قَـبْـض بيانات المستند التي تدخلها على جهازك، وتخزنها في localStorage عند استخدام النسخة المجانية. عند تسجيل الدخول، تُخزن بيانات الحساب والمستندات والعملاء في Supabase وفق صلاحيات RLS."],
            ["الاستخدام والأمان", "نستخدم بياناتك لتقديم المعاينة والتصدير والمشاركة وتفعيل الاشتراك. لا نبيع بياناتك ولا نشاركها لأغراض إعلانية."],
            ["الاحتفاظ والحذف", "يمكنك حذف بيانات جهازك عبر مسح التخزين المحلي. لمستخدمي السحابة، يمكن طلب حذف الحساب والبيانات عبر الدعم."],
          ]
        : [
            ["Data we process", "Qabdh processes document details you enter. Free-mode drafts stay in localStorage. Signed-in data is stored in Supabase with row-level security."],
            ["Use and security", "Data is used to provide preview, export, sharing and subscription features. We do not sell personal data or share it for advertising."],
            ["Retention and deletion", "Clear local storage to remove on-device data. Cloud users may request account and data deletion."],
          ]
      : kind === "terms"
        ? ar
          ? [
              ["استخدام المنصة", "قَـبْـض أداة تنظيمية لإنشاء عروض الأسعار وإيصالات الاستلام وفواتير الخدمات. أنت مسؤول عن صحة بيانات العميل والمبالغ والضرائب."],
              ["الاشتراك", "الخطة المجانية محدودة بـ 3 صادرات PDF شهرياً. خطة احترافي تمنح صادراتاً غير محدودة وميزات سحابية وفق الاشتراك الفعال."],
              ["القبول والمسؤولية", "يجب مراجعة المستند قبل الإرسال. لا تتضمن المنصة ضماناً قانونياً أو محاسبياً أو قبولاً من جهات حكومية."],
            ]
          : [
              ["Use of the platform", "Qabdh is an organizational tool for quotations, payment receipts and freelance invoices. You are responsible for the accuracy of client details, amounts and tax."],
              ["Subscription", "The free plan allows 3 PDF exports per month. Pro provides unlimited exports and cloud features while the subscription is active."],
              ["Acceptance and liability", "Review every document before sending. The platform does not provide legal, accounting or government acceptance guarantees."],
            ]
        : ar
          ? [
              ["طبيعة الخدمة", "قَـبْـض أداة تنظيمية لتوثيق عروض الأسعار والفواتير المستقلة، وليست نظاماً محاسبياً أو ERP أو نظام فاتورة إلكترونية لزاتكا (Fatoora Phase 2)."],
              ["الامتثال الضريبي", "الشركات الخاضعة للضريبة والمسجلة في زاتكا مسؤولة عن استخدام منصة فواتير معتمدة وإصدار الفواتير وفق متطلبات المرحلة الثانية."],
              ["دقة المستند", "المستندات المُنشأة هي مسؤولية المستخدم، ويجب مراجعة شروط الدفع والضريبة والعملة والاحتفاظ بالسجلات وفق الأنظمة المعمول بها."],
            ]
          : [
              ["Nature of service", "Qabdh is an organizational quotation and freelance invoicing tool. It is not an accounting ERP or ZATCA Fatoora Phase 2 e-invoicing system."],
              ["Tax compliance", "VAT-registered corporations remain responsible for using an approved e-invoicing platform and issuing invoices according to Phase 2 requirements."],
              ["Document accuracy", "Generated documents remain the user's responsibility. Review payment terms, tax, currency and record-retention obligations."],
            ];
  return (
    <main className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
      <p className="section-eyebrow">Qabdh</p>
      <h1 className="section-title">{title}</h1>
      <div className="mt-10 space-y-6">
        {sections.map(([heading, text]) => (
          <section key={heading} className="legal-card">
            <h2>{heading}</h2>
            <p>{text}</p>
          </section>
        ))}
      </div>
    </main>
  );
}

