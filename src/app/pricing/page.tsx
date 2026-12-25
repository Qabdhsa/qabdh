import type { Metadata } from "next";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { PricingPage } from "@/components/PricingPage";

export const metadata: Metadata = { title: "الأسعار", alternates: { canonical: "/pricing" } };

export default function Page() {
  return (
    <div className="min-h-screen">
      <Navbar locale="ar" />
      <PricingPage locale="ar" />
      <Footer locale="ar" />
    </div>
  );
}

