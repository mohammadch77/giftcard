import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@/ui/styles/tokens.css";
import { LocaleProvider } from "@/ui/components/LocaleProvider";

export const metadata: Metadata = {
  title: "گیفت‌استور | خرید آنی گیفت‌کارت گیمینگ و دیجیتال",
  description: "فروشگاه تخصصی خرید آنی گیفت‌کارت استیم، پلی‌استیشن، ایکس‌باکس، اپل، گوگل‌پلی و ریزر گلد با قیمت شفاف تومانی و تحویل فوری.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl" data-theme="dark">
      <body>
        <LocaleProvider>{children}</LocaleProvider>
      </body>
    </html>
  );
}
