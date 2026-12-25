import type { CurrencyCode, DocumentData, Locale } from "@/types/document";

export const currencies: Record<CurrencyCode, { ar: string; en: string; symbol: string }> = {
  SAR: { ar: "ريال سعودي", en: "Saudi Riyal", symbol: "ر.س" },
  AED: { ar: "درهم إماراتي", en: "UAE Dirham", symbol: "د.إ" },
  KWD: { ar: "دينار كويتي", en: "Kuwaiti Dinar", symbol: "د.ك" },
  QAR: { ar: "ريال قطري", en: "Qatari Riyal", symbol: "ر.ق" },
  BHD: { ar: "دينار بحريني", en: "Bahraini Dinar", symbol: "د.ب" },
  OMR: { ar: "ريال عماني", en: "Omani Rial", symbol: "ر.ع" },
  USD: { ar: "دولار أمريكي", en: "US Dollar", symbol: "$" },
};

export function formatMoney(value: number, currency: CurrencyCode, locale: Locale): string {
  const number = new Intl.NumberFormat(locale === "ar" ? "ar-SA" : "en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return `${number} ${currencies[currency].symbol}`;
}

export function calculateTotals(data: DocumentData) {
  const subtotal = data.items.reduce(
    (sum, item) => sum + Math.max(0, item.quantity) * Math.max(0, item.unitPrice),
    0,
  );
  const discount =
    data.discountType === "percent"
      ? subtotal * (Math.min(100, Math.max(0, data.discount)) / 100)
      : Math.min(subtotal, Math.max(0, data.discount));
  const net = subtotal - discount;
  const vatAmount = data.vatEnabled ? net * (data.vatRate / 100) : 0;
  return { subtotal, discount, net, vatAmount, total: net + vatAmount };
}

export function createDocumentNumber(): string {
  const year = new Date().getFullYear();
  const key = "qabdh_document_sequence";
  const sequence = Number.parseInt(localStorage.getItem(key) ?? "0", 10) + 1;
  localStorage.setItem(key, String(sequence));
  return `QB-${year}-${String(sequence).padStart(3, "0")}`;
}

export function createId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export async function getDeviceHash(): Promise<string> {
  const key = "qabdh_device_id";
  let deviceId = localStorage.getItem(key);
  if (!deviceId) {
    deviceId = createId();
    localStorage.setItem(key, deviceId);
  }
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const payload = `${deviceId}|${navigator.userAgent}|${timezone}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function formatDate(date: string, locale: Locale): string {
  if (!date) return "";
  const parsed = new Date(`${date}T00:00:00`);
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-SA" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(parsed);
}

const englishOnes = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const englishTens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function englishUnderOneHundred(value: number): string {
  if (value < 20) return englishOnes[value];
  return `${englishTens[Math.floor(value / 10)]}${value % 10 ? ` ${englishOnes[value % 10]}` : ""}`;
}

function englishInteger(value: number): string {
  if (value === 0) return "Zero";
  const parts: string[] = [];
  const scales = [
    [1_000_000_000, "Billion"],
    [1_000_000, "Million"],
    [1_000, "Thousand"],
  ];
  let remaining = value;
  for (const [scale, label] of scales) {
    const count = Math.floor(remaining / Number(scale));
    if (count) {
      parts.push(`${englishInteger(count)} ${label}`);
      remaining %= Number(scale);
    }
  }
  if (remaining >= 100) {
    parts.push(`${englishOnes[Math.floor(remaining / 100)]} Hundred`);
    remaining %= 100;
  }
  if (remaining) parts.push(englishUnderOneHundred(remaining));
  return parts.join(" ");
}

const arabicOnes = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة"];
const arabicTeens = ["عشرة", "أحد عشر", "اثنا عشر", "ثلاثة عشر", "أربعة عشر", "خمسة عشر", "ستة عشر", "سبعة عشر", "ثمانية عشر", "تسعة عشر"];
const arabicTens = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];

function arabicUnderOneHundred(value: number): string {
  if (value < 10) return arabicOnes[value];
  if (value < 20) return arabicTeens[value - 10];
  const ones = value % 10;
  const tens = Math.floor(value / 10);
  return ones ? `${arabicOnes[ones]} و${arabicTens[tens]}` : arabicTens[tens];
}

function arabicInteger(value: number): string {
  if (value === 0) return "صفر";
  const parts: string[] = [];
  const million = Math.floor(value / 1_000_000);
  const thousand = Math.floor((value % 1_000_000) / 1_000);
  const rest = value % 1_000;
  if (million) {
    parts.push(million === 1 ? "مليون" : `${arabicInteger(million)} مليون`);
  }
  if (thousand) {
    parts.push(
      thousand === 1
        ? "ألف"
        : thousand === 2
          ? "ألفان"
          : `${arabicUnderOneHundred(thousand)} ألف`,
    );
  }
  if (rest >= 100) {
    const hundreds = ["", "مائة", "مائتان", "ثلاثمائة", "أربعمائة", "خمسمائة", "ستمائة", "سبعمائة", "ثمانمائة", "تسعمائة"];
    parts.push(hundreds[Math.floor(rest / 100)]);
  }
  const remainder = rest % 100;
  if (remainder) parts.push(arabicUnderOneHundred(remainder));
  return parts.join(" و");
}

export function amountInWords(value: number, currency: CurrencyCode, locale: Locale): string {
  const safe = Math.max(0, Number.isFinite(value) ? value : 0);
  const whole = Math.floor(safe);
  const cents = Math.round((safe - whole) * 100);
  if (locale === "ar") {
    const currencyName = currencies[currency].ar;
    const fraction = cents ? ` و${arabicUnderOneHundred(cents)} هللة` : "";
    return `فقط ${arabicInteger(whole)} ${currencyName}${fraction} لا غير`;
  }
  const currencyName = currencies[currency].en;
  const fraction = cents ? ` and ${englishUnderOneHundred(cents)} Cents` : "";
  return `Only ${englishInteger(whole)} ${currencyName}${fraction}`;
}

