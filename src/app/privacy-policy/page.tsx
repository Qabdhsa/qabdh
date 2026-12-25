import type { Metadata } from "next";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "سياسة الخصوصية" };

export default function Page() {
  return <div className="min-h-screen"><Navbar locale="ar" /><LegalPage locale="ar" kind="privacy" /><Footer locale="ar" /></div>;
}

