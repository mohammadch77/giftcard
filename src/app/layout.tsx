import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@/ui/styles/tokens.css";
import { LocaleProvider } from "@/ui/components/LocaleProvider";

export const metadata: Metadata = {
  title: "ولوکارت | خرید گیفت‌کارت اورجینال و کارت پرداخت تریال ویزا",
  description: "فروشگاه تخصصی گیفت‌کارت‌های گیمینگ و اپلیکیشن (Xbox، PlayStation، Steam، Apple، PUBG UC) و کارت‌های پرداخت تریال ویزا آمریکا (Adobe، Vercel، Canva، LinkedIn).",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl" data-theme="light">
      <body>
        <LocaleProvider>{children}</LocaleProvider>
      </body>
    </html>
  );
}
