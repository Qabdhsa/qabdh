import type { Metadata } from "next";
import { AuthComplete } from "@/components/AuthComplete";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function AuthCallbackPage() {
  return <AuthComplete />;
}
