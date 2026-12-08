"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { rial, rialToToman } from "@/platform/money";

export type Locale = "fa" | "en";

interface LocaleContextValue {
  locale: Locale;
  dir: "rtl" | "ltr";
  toggleLocale: () => void;
  t: (fa: string, en: string) => string;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: "fa",
  dir: "rtl",
  toggleLocale: () => undefined,
  t: (fa) => fa,
});

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>("fa");
  const dir = locale === "fa" ? "rtl" : "ltr";

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
  }, [locale, dir]);

  const toggleLocale = () => setLocale((prev) => (prev === "fa" ? "en" : "fa"));
  const t = (fa: string, en: string) => (locale === "fa" ? fa : en);

  return (
    <LocaleContext.Provider value={{ locale, dir, toggleLocale, t }}>
      {children}
    </LocaleContext.Provider>
  );
}

export function useLocale() {
  return useContext(LocaleContext);
}

/** Format integer Rial stored in DB/APIs strictly as customer-facing Toman via @/platform/money. */
export function formatTomanFromRial(rialAmount: number, locale: Locale): string {
  const toman = rialToToman(rial(rialAmount));
  const formatted = new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en-US").format(toman);
  return locale === "fa" ? `${formatted} تومان` : `${formatted} Toman`;
}
