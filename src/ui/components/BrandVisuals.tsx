"use client";

export interface BrandTheme {
  gradient: string;
  accent: string;
  ink: string;
  wordmark: string;
  heroImage?: string;
}

const BRAND_THEMES: Record<string, BrandTheme> = {
  // 13 Verifex Gift Card Brands
  xbox: {
    gradient: "linear-gradient(135deg, #107C10 0%, #16A34A 100%)",
    accent: "#4ADE80",
    ink: "#FFFFFF",
    wordmark: "Xbox",
    heroImage: "/images/hero/xbox.jpg",
  },
  playstation: {
    gradient: "linear-gradient(135deg, #003791 0%, #006FCD 100%)",
    accent: "#60A5FA",
    ink: "#FFFFFF",
    wordmark: "PlayStation",
    heroImage: "/images/hero/playstation.jpg",
  },
  steam: {
    gradient: "linear-gradient(135deg, #171A21 0%, #2A475E 100%)",
    accent: "#66C0F4",
    ink: "#FFFFFF",
    wordmark: "Steam",
  },
  apple: {
    gradient: "linear-gradient(135deg, #B7D7CE 0%, #9DC7BC 100%)",
    accent: "#FFFFFF",
    ink: "#FFFFFF",
    wordmark: "Apple",
    heroImage: "/images/hero/apple.jpg",
  },
  "google-play": {
    gradient: "linear-gradient(135deg, #0F766E 0%, #14B8A6 100%)",
    accent: "#99F6E4",
    ink: "#FFFFFF",
    wordmark: "Google Play",
  },
  "razer-gold": {
    gradient: "linear-gradient(135deg, #14171A 0%, #1E2E20 100%)",
    accent: "#44D62C",
    ink: "#FFFFFF",
    wordmark: "Razer Gold",
  },
  roblox: {
    gradient: "linear-gradient(135deg, #1E1E24 0%, #3730A3 100%)",
    accent: "#A5B4FC",
    ink: "#FFFFFF",
    wordmark: "Roblox",
  },
  pubg: {
    gradient: "linear-gradient(135deg, #27221B 0%, #92400E 100%)",
    accent: "#FBBF24",
    ink: "#FFFFFF",
    wordmark: "PUBG UC",
  },
  "free-fire": {
    gradient: "linear-gradient(135deg, #7C2D12 0%, #EA580C 100%)",
    accent: "#FDBA74",
    ink: "#FFFFFF",
    wordmark: "Free Fire",
  },
  amazon: {
    gradient: "linear-gradient(135deg, #232F3E 0%, #37475A 100%)",
    accent: "#FF9900",
    ink: "#FFFFFF",
    wordmark: "Amazon",
  },
  spotify: {
    gradient: "linear-gradient(135deg, #121212 0%, #166534 100%)",
    accent: "#1DB954",
    ink: "#FFFFFF",
    wordmark: "Spotify",
  },
  netflix: {
    gradient: "linear-gradient(135deg, #18181B 0%, #B91C1C 100%)",
    accent: "#FCA5A5",
    ink: "#FFFFFF",
    wordmark: "Netflix",
  },
  chatgpt: {
    gradient: "linear-gradient(135deg, #0D3B33 0%, #10A37F 100%)",
    accent: "#A7F3D0",
    ink: "#FFFFFF",
    wordmark: "ChatGPT",
  },
  // 13 Verifex Virtual Visa Trial Payment Cards
  "visa-trial": {
    gradient: "linear-gradient(135deg, #1D4ED8 0%, #2563EB 100%)",
    accent: "#93C5FD",
    ink: "#FFFFFF",
    wordmark: "VISA",
    heroImage: "/images/hero/visa-trial.jpg",
  },
  adobe: {
    gradient: "linear-gradient(135deg, #991B1B 0%, #E11D48 100%)",
    accent: "#FDA4AF",
    ink: "#FFFFFF",
    wordmark: "VISA · Adobe",
    heroImage: "/images/hero/visa-trial.jpg",
  },
  vercel: {
    gradient: "linear-gradient(135deg, #18181B 0%, #27272A 100%)",
    accent: "#E4E4E7",
    ink: "#FFFFFF",
    wordmark: "VISA · Vercel",
    heroImage: "/images/hero/visa-trial.jpg",
  },
  canva: {
    gradient: "linear-gradient(135deg, #0284C7 0%, #6366F1 100%)",
    accent: "#BAE6FD",
    ink: "#FFFFFF",
    wordmark: "VISA · Canva",
    heroImage: "/images/hero/visa-trial.jpg",
  },
  linkedin: {
    gradient: "linear-gradient(135deg, #0A66C2 0%, #1D4ED8 100%)",
    accent: "#BFDBFE",
    ink: "#FFFFFF",
    wordmark: "VISA · LinkedIn",
    heroImage: "/images/hero/visa-trial.jpg",
  },
  "microsoft-365": {
    gradient: "linear-gradient(135deg, #1E3A8A 0%, #2563EB 100%)",
    accent: "#93C5FD",
    ink: "#FFFFFF",
    wordmark: "VISA · M365",
    heroImage: "/images/hero/visa-trial.jpg",
  },
  semrush: {
    gradient: "linear-gradient(135deg, #9A3412 0%, #F97316 100%)",
    accent: "#FED7AA",
    ink: "#FFFFFF",
    wordmark: "VISA · Semrush",
    heroImage: "/images/hero/visa-trial.jpg",
  },
  coursera: {
    gradient: "linear-gradient(135deg, #0056D2 0%, #2563EB 100%)",
    accent: "#BFDBFE",
    ink: "#FFFFFF",
    wordmark: "VISA · Coursera",
    heroImage: "/images/hero/visa-trial.jpg",
  },
  booking: {
    gradient: "linear-gradient(135deg, #003580 0%, #0369A1 100%)",
    accent: "#7DD3FC",
    ink: "#FFFFFF",
    wordmark: "VISA · Booking",
    heroImage: "/images/hero/visa-trial.jpg",
  },
  "apple-music": {
    gradient: "linear-gradient(135deg, #BE123C 0%, #FB7185 100%)",
    accent: "#FFE4E6",
    ink: "#FFFFFF",
    wordmark: "VISA · Music",
    heroImage: "/images/hero/visa-trial.jpg",
  },
  soundcloud: {
    gradient: "linear-gradient(135deg, #C2410C 0%, #F97316 100%)",
    accent: "#FFEDD5",
    ink: "#FFFFFF",
    wordmark: "VISA · Sound",
    heroImage: "/images/hero/visa-trial.jpg",
  },
  manychat: {
    gradient: "linear-gradient(135deg, #1E293B 0%, #2563EB 100%)",
    accent: "#93C5FD",
    ink: "#FFFFFF",
    wordmark: "VISA · Manychat",
    heroImage: "/images/hero/visa-trial.jpg",
  },
  whoop: {
    gradient: "linear-gradient(135deg, #18181B 0%, #3F3F46 100%)",
    accent: "#D4D4D8",
    ink: "#FFFFFF",
    wordmark: "VISA · WHOOP",
    heroImage: "/images/hero/visa-trial.jpg",
  },
};

const DEFAULT_BRAND_THEME: BrandTheme = {
  gradient: "linear-gradient(135deg, #1D4ED8 0%, #2563EB 100%)",
  accent: "#BFDBFE",
  ink: "#FFFFFF",
  wordmark: "GiftCard",
};

export function getBrandTheme(brandSlug: string): BrandTheme {
  return BRAND_THEMES[brandSlug.toLowerCase()] ?? DEFAULT_BRAND_THEME;
}

export function formatFaceValue(faceValue: number | null, faceCurrency: string | null): string | null {
  if (faceValue === null || !faceCurrency) return null;
  const cur = faceCurrency.toUpperCase();
  if (cur === "XUC") return `${faceValue.toLocaleString("en-US")} UC`;
  if (cur === "XDM") return `${faceValue.toLocaleString("en-US")} Gem`;
  const symbols: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", TRY: "₺", AED: "AED " };
  const sym = symbols[cur] ?? `${cur} `;
  return `${sym}${faceValue}`;
}

export function regionLabel(code: string | null, locale: "fa" | "en"): string {
  if (!code) return locale === "fa" ? "جهانی" : "Global";
  const map: Record<string, { fa: string; en: string }> = {
    US: { fa: "آمریکا (US)", en: "United States" },
    TR: { fa: "ترکیه (TR)", en: "Turkey" },
    DE: { fa: "آلمان (DE)", en: "Germany" },
    AE: { fa: "امارات (UAE)", en: "UAE" },
    UK: { fa: "انگلیس (UK)", en: "United Kingdom" },
    EU: { fa: "اروپا (EU)", en: "Europe" },
    GLOBAL: { fa: "جهانی (Worldwide)", en: "Worldwide" },
  };
  const found = map[code.toUpperCase()];
  return found ? found[locale] : code.toUpperCase();
}

export function BrandLogoMark({ slug, size = 28 }: { slug: string; size?: number }) {
  const key = slug.toLowerCase();
  if (key === "apple" || key === "apple-music") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M16.36 12.64c-.02-2.06 1.68-3.05 1.76-3.1-.96-1.4-2.45-1.59-2.98-1.61-1.27-.13-2.48.75-3.12.75-.65 0-1.64-.73-2.7-.71-1.39.02-2.67.81-3.39 2.06-1.45 2.51-.37 6.23 1.04 8.27.69 1 1.51 2.12 2.59 2.08 1.04-.04 1.43-.67 2.69-.67 1.25 0 1.6.67 2.7.65 1.12-.02 1.83-1.02 2.51-2.02.79-1.16 1.12-2.29 1.14-2.35-.03-.01-2.22-.85-2.24-3.35zM14.3 6.55c.57-.7.96-1.66.85-2.63-.83.03-1.83.55-2.42 1.24-.53.61-.99 1.6-.87 2.54.92.07 1.87-.47 2.44-1.15z" />
      </svg>
    );
  }
  return null;
}

/** GIFTPRO-style top colored split card with delicate geometric arc & corner percentage */
export function SplitBrandCardTop({
  brandSlug,
  brandName,
  discountPercent,
  cornerLabel,
  isTrialCard = false,
}: {
  brandSlug: string;
  brandName: string;
  discountPercent: number;
  cornerLabel?: string | null;
  isTrialCard?: boolean;
}) {
  const theme = getBrandTheme(brandSlug);
  const appleOnly = brandSlug.toLowerCase() === "apple";

  return (
    <div className="gs-split-top" style={{ background: theme.gradient }} dir="ltr">
      {/* GIFTPRO signature thin curved hairline arc */}
      <svg
        viewBox="0 0 320 140"
        preserveAspectRatio="none"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
        aria-hidden="true"
      >
        <path
          d="M 192 -18 C 236 32, 236 108, 192 158"
          fill="none"
          stroke="rgba(255,255,255,0.28)"
          strokeWidth="1.2"
        />
        <path
          d="M 192 -18 C 236 32, 236 108, 192 158 L 320 158 L 320 -18 Z"
          fill="rgba(0,0,0,0.08)"
        />
      </svg>

      <div style={{ position: "relative", zIndex: 1, display: "flex", alignItems: "center", justifyContent: "space-between", height: "100%" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
          {appleOnly ? (
            <BrandLogoMark slug="apple" size={44} />
          ) : (
            <div>
              {isTrialCard && (
                <div style={{ fontSize: "0.66rem", fontWeight: 700, letterSpacing: "0.14em", opacity: 0.78, marginBottom: "2px" }}>
                  VISA TRIAL
                </div>
              )}
              <div
                style={{
                  fontWeight: 900,
                  fontSize: isTrialCard ? "1.32rem" : "1.55rem",
                  letterSpacing: "-0.03em",
                  lineHeight: 1.05,
                }}
              >
                {brandName}
              </div>
            </div>
          )}
        </div>

        <div style={{ alignSelf: "flex-end", fontSize: "0.84rem", fontWeight: 600, opacity: 0.92 }}>
          {discountPercent > 0 ? `(${discountPercent}%)` : cornerLabel ? cornerLabel : ""}
        </div>
      </div>
    </div>
  );
}
