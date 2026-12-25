import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Instant Quotation & Invoice Generator",
  description: "Create professional quotations, receipts and freelance invoices for GCC clients in 15 seconds.",
  alternates: { canonical: "/en" },
};

export default function EnglishLayout({ children }: { children: React.ReactNode }) {
  return children;
}

