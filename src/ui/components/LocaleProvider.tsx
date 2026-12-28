"use client";

import React, { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { rial, rialToToman } from "@/platform/money";

export type Locale = "fa" | "en";
export type ThemeMode = "light" | "dark";

interface LocaleContextValue {
  locale: Locale;
  dir: "rtl" | "ltr";
  theme: ThemeMode;
  toggleLocale: () => void;
  toggleTheme: () => void;
  t: (fa: string, en: string) => string;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: "fa",
  dir: "rtl",
  theme: "light",
  toggleLocale: () => undefined,
  toggleTheme: () => undefined,
  t: (fa) => fa,
});

const themeListeners = new Set<() => void>();
const THEME_STORAGE_KEY = "gs-studio-theme";

function readThemeSnapshot(): ThemeMode {
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY);
    return v === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

function subscribeTheme(onStoreChange: () => void): () => void {
  themeListeners.add(onStoreChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_STORAGE_KEY) onStoreChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    themeListeners.delete(onStoreChange);
    window.removeEventListener("storage", onStorage);
  };
}

function writeTheme(next: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Ignore storage errors in private mode
  }
  for (const listener of themeListeners) listener();
}

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>("fa");
  const theme = useSyncExternalStore<ThemeMode>(subscribeTheme, readThemeSnapshot, () => "light");
  const dir = locale === "fa" ? "rtl" : "ltr";

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
  }, [locale, dir]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const toggleLocale = () => setLocale((prev) => (prev === "fa" ? "en" : "fa"));
  const toggleTheme = () => writeTheme(theme === "light" ? "dark" : "light");
  const t = (fa: string, en: string) => (locale === "fa" ? fa : en);

  return (
    <LocaleContext.Provider value={{ locale, dir, theme, toggleLocale, toggleTheme, t }}>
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
