import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@/ui/styles/tokens.css";
import { LocaleProvider } from "@/ui/components/LocaleProvider";

export const metadata: Metadata = {
  title: "GameVault | فروشگاه لوکس گیفت‌کارت، اشتراک و اکانت گیمینگ",
  description: "Single-vendor luxury digital gaming store — instant encrypted delivery, transparent Toman pricing, and audited security.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl">
      <body>
        <LocaleProvider>{children}</LocaleProvider>
      </body>
    </html>
  );
}
