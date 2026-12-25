import type { Metadata } from "next";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { DashboardClient } from "@/components/DashboardClient";

export const metadata: Metadata = { title: "Dashboard", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <div className="min-h-screen">
      <Navbar locale="en" />
      <DashboardClient locale="en" />
      <Footer locale="en" />
    </div>
  );
}

