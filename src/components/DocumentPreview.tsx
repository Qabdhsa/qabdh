"use client";

import { forwardRef } from "react";
import type { DocumentData, Locale } from "@/types/document";
import { getDictionary } from "@/lib/i18n";
import { amountInWords, calculateTotals, formatDate, formatMoney } from "@/lib/utils";

interface Props {
  data: DocumentData;
  locale: Locale;
  plan?: "free" | "pro";
  id?: string;
  previewWatermark?: boolean;
}

export const DocumentPreview = forwardRef<HTMLDivElement, Props>(function DocumentPreview(
  { data, locale, plan = "free", id = "document-preview", previewWatermark = false },
  ref,
) {
  const t = getDictionary(locale);
  const totals = calculateTotals(data);
  const typeLabel =
    data.type === "quotation" ? t.quotation : data.type === "receipt" ? t.receipt : t.invoice;
  const isExecutive = data.template === "executive";
  const isClassic = data.template === "classic";
  const accent = data.accent || "#059669";
  const rtl = locale === "ar";

  return (
    <div
      ref={ref}
      id={id}
      dir={rtl ? "rtl" : "ltr"}
      className={`a4-page template-${data.template}`}
      style={{ "--accent": accent } as React.CSSProperties}
    >
      {isExecutive && <div className="executive-bar" />}
      <header className="preview-header">
        <div className="preview-brand">
          {data.sender.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={data.sender.logo} alt="" className="preview-logo" />
          ) : (
            <div className="preview-logo-placeholder" style={{ background: accent }}>
              {data.sender.name.slice(0, 1)}
            </div>
          )}
          <div>
            <h2>{data.sender.name || (rtl ? "اسم النشاط" : "Your Business")}</h2>
            {data.sender.company && <p>{data.sender.company}</p>}
          </div>
        </div>
        <div className="preview-title">
          <p>{typeLabel}</p>
          <strong>{data.number}</strong>
          {data.sourceDocumentNumber && <small>{locale === "ar" ? `مرتبط بالمستند ${data.sourceDocumentNumber}` : `Linked to ${data.sourceDocumentNumber}`}</small>}
        </div>
      </header>

      <div className="preview-meta-grid">
        <div>
          <span>تاريخ الإصدار / Issue Date</span>
          <strong>{formatDate(data.issueDate, locale)}</strong>
        </div>
        <div>
          <span>{data.type === "invoice" ? "تاريخ الاستحقاق / Due Date" : "صالح حتى / Valid Until"}</span>
          <strong>{formatDate(data.dueDate, locale)}</strong>
        </div>
      </div>

      <section className="preview-party">
        <div>
          <span>إلى / Bill To</span>
          <strong>{data.client.name}</strong>
          {data.client.company && <p>{data.client.company}</p>}
          {data.client.phone && <p>{data.client.phone}</p>}
          {data.client.email && <p>{data.client.email}</p>}
        </div>
        <div className="preview-contact">
          {data.sender.phone && <p>{data.sender.phone}</p>}
          {data.sender.email && <p>{data.sender.email}</p>}
          {data.sender.city && <p>{data.sender.city}</p>}
        </div>
      </section>

      <table className="preview-table">
        <thead>
          <tr>
            <th>الوصف / Description</th>
            <th>الكمية / Qty</th>
            <th>سعر الوحدة / Unit Price</th>
            <th>الإجمالي / Amount</th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((item) => (
            <tr key={item.id}>
              <td>{item.description}</td>
              <td>{item.quantity}</td>
              <td>{formatMoney(item.unitPrice, data.currency, locale)}</td>
              <td>{formatMoney(item.quantity * item.unitPrice, data.currency, locale)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="preview-summary">
        <div className="preview-notes">
          {data.notes && (
            <div>
              <span>{t.notes}</span>
              <p>{data.notes}</p>
            </div>
          )}
          {data.terms && (
            <div>
              <span>{t.terms}</span>
              <p>{data.terms}</p>
            </div>
          )}
        </div>
        <div className="preview-totals">
          <div><span>{t.subtotal}</span><strong>{formatMoney(totals.subtotal, data.currency, locale)}</strong></div>
          {totals.discount > 0 && (
            <div><span>{t.discount}</span><strong>-{formatMoney(totals.discount, data.currency, locale)}</strong></div>
          )}
          {data.vatEnabled && (
            <div><span>{t.vat} ({data.vatRate}%)</span><strong>{formatMoney(totals.vatAmount, data.currency, locale)}</strong></div>
          )}
          {data.paymentAmount !== undefined && (
            <>
              <div><span>{locale === "ar" ? "إجمالي المستند الأصلي" : "Original document total"}</span><strong>{formatMoney(totals.total, data.currency, locale)}</strong></div>
              {data.amountDue !== undefined && <div><span>{locale === "ar" ? "المتبقي" : "Remaining balance"}</span><strong>{formatMoney(data.amountDue, data.currency, locale)}</strong></div>}
            </>
          )}
          {data.paymentAmount === undefined && data.amountPaid !== undefined && data.amountPaid > 0 && (
            <div><span>{locale === "ar" ? "دفعات مسجلة" : "Payments recorded"}</span><strong>-{formatMoney(data.amountPaid, data.currency, locale)}</strong></div>
          )}
          <div className="grand-total">
            <span>{data.paymentAmount !== undefined ? (locale === "ar" ? "المبلغ المستلم" : "Amount received") : t.total}</span>
            <strong>{formatMoney(data.paymentAmount ?? totals.total, data.currency, locale)}</strong>
          </div>
          {data.paymentAmount === undefined && data.amountDue !== undefined && (
            <div className="grand-total"><span>{locale === "ar" ? "المتبقي بعد الدفعات" : "Balance due"}</span><strong>{formatMoney(data.amountDue, data.currency, locale)}</strong></div>
          )}
        </div>
      </div>

      <div className="preview-amount-words">
        <span>{locale === "ar" ? "المبلغ بالحروف / Amount in Words" : "Amount in Words / المبلغ بالحروف"}</span>
        <p>{amountInWords(data.paymentAmount ?? totals.total, data.currency, locale)}</p>
      </div>

      <section className="preview-signatures">
        <div>
          <span>عن المنشأة / Authorized Signature</span>
          <div className="signature-line" />
        </div>
        <div>
          <span>موافقة العميل / Client Acceptance</span>
          <div className="signature-line" />
        </div>
      </section>

      {(data.sender.iban || data.sender.bank || data.sender.payment) && (
        <section className="preview-payment">
          <span>{t.paymentDetails}</span>
          <p>{[data.sender.bank, data.sender.iban, data.sender.payment].filter(Boolean).join(" · ")}</p>
        </section>
      )}

      <footer className="preview-footer">
        <span>{t.thankYou}</span>
        {plan === "free" && (
          <small>
            <a
              href={process.env.NEXT_PUBLIC_SITE_URL ?? "https://vercel.app"}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t.watermark}
            </a>
          </small>
        )}
      </footer>
      {isClassic && <div className="classic-rule" style={{ background: accent }} />}
      {previewWatermark && (
        <div className="preview-watermark" aria-hidden="true">
          {Array.from({ length: 5 }, (_, index) => (
            <span key={index}>معاينة فقط — قَـبْـض | PREVIEW</span>
          ))}
        </div>
      )}
    </div>
  );
});

