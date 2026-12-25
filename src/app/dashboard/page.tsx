import type { Metadata } from "next";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { DashboardClient } from "@/components/DashboardClient";
import { connection } from "next/server";
import { getPublicSiteSettings } from "@/lib/siteSettings";

export const instant = false;

export const metadata: Metadata = { title: "لوحة التحكم", robots: { index: false, follow: false } };

export default async function Page() {
  await connection();
  const { pricing } = await getPublicSiteSettings();
  return (
    <div className="min-h-screen">
      <Navbar locale="ar" />
      <DashboardClient locale="ar" freeMonthlyExports={pricing.freeMonthlyExports} proPricing={pricing} />
      <Footer locale="ar" />
    </div>
  );
}

