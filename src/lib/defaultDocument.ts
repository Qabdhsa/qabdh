import type { DocumentData, Locale } from "@/types/document";

export function createDefaultDocument(locale: Locale, today: Date = new Date()): DocumentData {
  const date = today.toISOString().slice(0, 10);
  const due = new Date(today);
  due.setDate(due.getDate() + 7);
  return {
    type: "quotation",
    number: `QB-${today.getFullYear()}-001`,
    issueDate: date,
    dueDate: due.toISOString().slice(0, 10),
    currency: "SAR",
    sender: {
      name: locale === "ar" ? "اسم نشاطك" : "Your Business",
      company: "",
      phone: "",
      email: "",
      city: locale === "ar" ? "الرياض" : "Riyadh",
      iban: "",
      bank: "",
      payment: "",
      logo: "",
    },
    client: {
      name: locale === "ar" ? "اسم العميل" : "Client name",
      company: "",
      phone: "",
      email: "",
      city: "",
      iban: "",
      bank: "",
      payment: "",
      logo: "",
    },
    items: [
      {
        id: "item-1",
        description: locale === "ar" ? "خدمة تصميم احترافية" : "Professional design service",
        quantity: 1,
        unitPrice: 1500,
      },
    ],
    discountType: "fixed",
    discount: 0,
    vatEnabled: false,
    vatRate: 15,
    notes: locale === "ar" ? "شكراً لتعاملك معنا." : "Thank you for your business.",
    terms:
      locale === "ar"
        ? "عرض السعر صالح لمدة 7 أيام. يُدفع 50% مقدم والباقي عند التسليم."
        : "Quotation valid for 7 days. 50% advance payment and balance upon delivery.",
    template: "emerald",
    accent: "#059669",
  };
}

