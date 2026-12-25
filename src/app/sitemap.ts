import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "https://qabdh.site";
  return ["", "/en", "/pricing", "/en/pricing", "/privacy-policy", "/terms", "/disclaimer"].map((path) => ({
    url: `${base}${path}`,
    lastModified: new Date(),
    changeFrequency: path === "" || path === "/en" ? "weekly" : "monthly",
    priority: path === "" || path === "/en" ? 1 : 0.7,
  }));
}

