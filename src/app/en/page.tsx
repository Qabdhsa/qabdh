import { connection } from "next/server";
import { QabdhApp } from "@/components/QabdhApp";
import { getPublicSiteSettings } from "@/lib/siteSettings";

export const instant = false;

export default async function EnglishHomePage() {
  await connection();
  const settings = await getPublicSiteSettings();
  return <QabdhApp locale="en" settings={settings} />;
}

