import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "https://qabdh.site"),
  title: {
    default: "قَـبْـض | Qabdh — عروض أسعار وفواتير سريعة",
    template: "%s | قَـبْـض | Qabdh",
  },
  description:
    "أنشئ عروض الأسعار وإيصالات الاستلام والفواتير المهنية في 15 ثانية. منصة عربية للمستقلين والشركات الصغيرة في الخليج.",
  keywords: ["عروض أسعار", "فواتير", "مستقلين", "Saudi invoicing", "quotation generator", "Qabdh"],
  openGraph: {
    title: "قَـبْـض | Qabdh",
    description: "Instant quotation, receipt and freelance invoice generator for GCC freelancers.",
    url: "https://qabdh.site",
    siteName: "Qabdh",
    locale: "ar_SA",
    alternateLocale: ["en_US"],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "قَـبْـض | Qabdh",
    description: "Create professional GCC documents in 15 seconds.",
  },
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0f172a" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}

