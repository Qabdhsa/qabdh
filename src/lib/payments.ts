export type PaymentProvider = "paddle" | "polar";

export interface CheckoutRequest {
  plan: "monthly" | "yearly";
  email?: string;
  locale: "ar" | "en";
}

export function getPaymentProvider(): PaymentProvider | null {
  const provider = process.env.PAYMENT_PROVIDER?.toLowerCase();
  return provider === "paddle" || provider === "polar" ? provider : null;
}

