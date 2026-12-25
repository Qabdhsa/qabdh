import type { Metadata } from "next";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { PricingPage } from "@/components/PricingPage";

export const metadata: Metadata = { title: "Pricing", alternates: { canonical: "/en/pricing" } };

export default function Page() {
  return (
    <div className="min-h-screen">
      <Navbar locale="en" />
      <PricingPage locale="en" />
      <Footer locale="en" />
    </div>
  );
}

