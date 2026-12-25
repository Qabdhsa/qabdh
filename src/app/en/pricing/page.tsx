import type { Metadata } from "next";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { PricingPage } from "@/components/PricingPage";
import { connection } from "next/server";
import { getPublicSiteSettings } from "@/lib/siteSettings";

export const instant = false;

export const metadata: Metadata = { title: "Pricing", alternates: { canonical: "/en/pricing" } };

export default async function Page() {
  await connection();
  const { pricing } = await getPublicSiteSettings();
  return (
    <div className="min-h-screen">
      <Navbar locale="en" />
      <PricingPage locale="en" pricing={pricing} />
      <Footer locale="en" />
    </div>
  );
}

