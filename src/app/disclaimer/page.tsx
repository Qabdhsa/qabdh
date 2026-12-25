import type { Metadata } from "next";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "إخلاء المسؤولية" };

export default function Page() {
  return <div className="min-h-screen"><Navbar locale="ar" /><LegalPage locale="ar" kind="disclaimer" /><Footer locale="ar" /></div>;
}

