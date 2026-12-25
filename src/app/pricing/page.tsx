import type { Metadata } from "next";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { PricingPage } from "@/components/PricingPage";
import { connection } from "next/server";
import { getPublicSiteSettings } from "@/lib/siteSettings";

export const instant = false;

export const metadata: Metadata = { title: "الأسعار", alternates: { canonical: "/pricing" } };

export default async function Page() {
  await connection();
  const { pricing } = await getPublicSiteSettings();
  return (
    <div className="min-h-screen">
      <Navbar locale="ar" />
      <PricingPage locale="ar" pricing={pricing} />
      <Footer locale="ar" />
    </div>
  );
}

