"use client";

import React from "react";

export interface BrandTheme {
  gradient: string;
  backGradient: string;
  accent: string;
  ink: string;
  monogram: string;
  taglineFa: string;
  taglineEn: string;
}

const BRAND_THEMES: Record<string, BrandTheme> = {
  steam: {
    gradient: "linear-gradient(135deg, #171A21 0%, #1B2838 48%, #2A475E 100%)",
    backGradient: "linear-gradient(135deg, #2A475E, #66C0F4)",
    accent: "#66C0F4",
    ink: "#FFFFFF",
    monogram: "STEAM",
    taglineFa: "شارژ آنی والت استیم",
    taglineEn: "Instant Steam Wallet",
  },
  playstation: {
    gradient: "linear-gradient(135deg, #002366 0%, #00439C 52%, #0070D1 100%)",
    backGradient: "linear-gradient(135deg, #0070D1, #38BDF8)",
    accent: "#60A5FA",
    ink: "#FFFFFF",
    monogram: "PSN",
    taglineFa: "فروشگاه رسمی پلی‌استیشن",
    taglineEn: "PlayStation Store",
  },
  xbox: {
    gradient: "linear-gradient(135deg, #0B4F1C 0%, #107C10 52%, #22C55E 100%)",
    backGradient: "linear-gradient(135deg, #107C10, #86EFAC)",
    accent: "#4ADE80",
    ink: "#FFFFFF",
    monogram: "XBOX",
    taglineFa: "گیفت‌کارت و گیم‌پس ایکس‌باکس",
    taglineEn: "Xbox Live & Game Pass",
  },
  apple: {
    gradient: "linear-gradient(135deg, #1E293B 0%, #334155 48%, #64748B 100%)",
    backGradient: "linear-gradient(135deg, #94C5B9, #B7D7CE)",
    accent: "#B7D7CE",
    ink: "#FFFFFF",
    monogram: "APPLE",
    taglineFa: "اپل آیدی، اپ‌استور و آی‌کلود",
    taglineEn: "App Store & iTunes",
  },
  "google-play": {
    gradient: "linear-gradient(135deg, #0F172A 0%, #115E59 54%, #10B981 100%)",
    backGradient: "linear-gradient(135deg, #38BDF8, #34D399)",
    accent: "#34D399",
    ink: "#FFFFFF",
    monogram: "PLAY",
    taglineFa: "خرید درون‌برنامه‌ای گوگل‌پلی",
    taglineEn: "Google Play Balance",
  },
  "razer-gold": {
    gradient: "linear-gradient(135deg, #0A0D0E 0%, #142217 55%, #1E3A1E 100%)",
    backGradient: "linear-gradient(135deg, #44D62C, #FACC15)",
    accent: "#44D62C",
    ink: "#FFFFFF",
    monogram: "RAZER",
    taglineFa: "شارژ سراسری بازی‌های آنلاین",
    taglineEn: "Global Gaming Credits",
  },
  nintendo: {
    gradient: "linear-gradient(135deg, #881337 0%, #DC2626 52%, #F43F5E 100%)",
    backGradient: "linear-gradient(135deg, #FB7185, #F97316)",
    accent: "#FDA4AF",
    ink: "#FFFFFF",
    monogram: "eShop",
    taglineFa: "فروشگاه نینتندو سوییچ",
    taglineEn: "Nintendo eShop",
  },
  spotify: {
    gradient: "linear-gradient(135deg, #09140E 0%, #0D3B22 52%, #1DB954 100%)",
    backGradient: "linear-gradient(135deg, #1DB954, #86EFAC)",
    accent: "#4ADE80",
    ink: "#FFFFFF",
    monogram: "SPOTIFY",
    taglineFa: "اشتراک پریمیوم موسیقی",
    taglineEn: "Premium Audio",
  },
  roblox: {
    gradient: "linear-gradient(135deg, #1E1B4B 0%, #312E81 52%, #4F46E5 100%)",
    backGradient: "linear-gradient(135deg, #6366F1, #22D3EE)",
    accent: "#A5B4FC",
    ink: "#FFFFFF",
    monogram: "ROBLOX",
    taglineFa: "شارژ روباکس و آیتم بازی",
    taglineEn: "Robux & Virtual Items",
  },
};

const DEFAULT_BRAND_THEME: BrandTheme = {
  gradient: "linear-gradient(135deg, #3B0764 0%, #6D28D9 52%, #0891B2 100%)",
  backGradient: "linear-gradient(135deg, #F04B5E, #8B5CF6)",
  accent: "#67E8F9",
  ink: "#FFFFFF",
  monogram: "GIFT",
  taglineFa: "کارت هدیه دیجیتال",
  taglineEn: "Digital Gift Card",
};

export function getBrandTheme(brandSlug: string): BrandTheme {
  const key = brandSlug.toLowerCase();
  return BRAND_THEMES[key] ?? DEFAULT_BRAND_THEME;
}

export function BrandEmblem({ slug, size = 26 }: { slug: string; size?: number }) {
  const key = slug.toLowerCase();
  if (key === "playstation") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <polygon points="12 3 16 10 8 10 12 3" />
        <circle cx="17.5" cy="16.5" r="2.8" />
        <rect x="4" y="14" width="5" height="5" rx="1" />
      </svg>
    );
  }
  if (key === "xbox") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="12" cy="12" r="9.5" />
        <path d="M6.8 6.5c3 1.8 7.4 6.5 10.4 11M17.2 6.5c-3 1.8-7.4 6.5-10.4 11" />
      </svg>
    );
  }
  if (key === "steam") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="15.5" cy="8.5" r="3.5" />
        <circle cx="8" cy="16" r="2.5" />
        <path d="m12.8 10.8-3 3.2M3 12l2.8 2.8" />
      </svg>
    );
  }
  if (key === "apple") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M16.36 12.64c-.02-2.06 1.68-3.05 1.76-3.1-.96-1.4-2.45-1.59-2.98-1.61-1.27-.13-2.48.75-3.12.75-.65 0-1.64-.73-2.7-.71-1.39.02-2.67.81-3.39 2.06-1.45 2.51-.37 6.23 1.04 8.27.69 1 1.51 2.12 2.59 2.08 1.04-.04 1.43-.67 2.69-.67 1.25 0 1.6.67 2.7.65 1.12-.02 1.83-1.02 2.51-2.02.79-1.16 1.12-2.29 1.14-2.35-.03-.01-2.22-.85-2.24-3.35zM14.3 6.55c.57-.7.96-1.66.85-2.63-.83.03-1.83.55-2.42 1.24-.53.61-.99 1.6-.87 2.54.92.07 1.87-.47 2.44-1.15z" />
      </svg>
    );
  }
  if (key === "google-play") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
        <polygon points="5 3 20 12 5 21 5 3" />
        <path d="m5 3 10 9-10 9" />
      </svg>
    );
  }
  if (key === "nintendo") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="4" y="5" width="6.5" height="14" rx="3" />
        <rect x="13.5" y="5" width="6.5" height="14" rx="3" />
        <circle cx="7.25" cy="9.5" r="1.2" fill="currentColor" />
        <circle cx="16.75" cy="14" r="1.2" fill="currentColor" />
      </svg>
    );
  }
  if (key === "razer-gold") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" />
        <circle cx="12" cy="12" r="3.5" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="2.5" y="5.5" width="19" height="13" rx="3" />
      <path d="M2.5 10h19M7 14.5h4" />
    </svg>
  );
}

/** Sweeping ribbon SVG artwork inspired by Giftify & GIFTPRO brand card headers */
function CardRibbonSvg({ accent }: { accent: string }) {
  return (
    <svg
      viewBox="0 0 360 220"
      preserveAspectRatio="none"
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", opacity: 0.34 }}
      aria-hidden="true"
    >
      <path
        d="M-30,170 C40,40 130,220 220,75 C275,-15 330,130 390,45"
        fill="none"
        stroke={accent}
        strokeWidth="36"
        strokeLinecap="round"
        opacity="0.5"
      />
      <circle cx="295" cy="40" r="92" fill="rgba(255,255,255,0.09)" />
      <circle cx="48" cy="198" r="68" fill="rgba(255,255,255,0.07)" />
    </svg>
  );
}

export function formatFaceValue(faceValue: number | null, faceCurrency: string | null): string | null {
  if (faceValue === null || !faceCurrency) return null;
  const symbols: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", TRY: "₺", AED: "AED " };
  const sym = symbols[faceCurrency.toUpperCase()] ?? `${faceCurrency} `;
  return `${sym}${faceValue}`;
}

export function regionLabel(code: string | null, locale: "fa" | "en"): string {
  if (!code) return locale === "fa" ? "جهانی" : "Global";
  const map: Record<string, { fa: string; en: string }> = {
    US: { fa: "آمریکا (US)", en: "United States" },
    TR: { fa: "ترکیه (TR)", en: "Turkey" },
    AE: { fa: "امارات (UAE)", en: "UAE" },
    UAE: { fa: "امارات (UAE)", en: "UAE" },
    UK: { fa: "انگلیس (UK)", en: "United Kingdom" },
    GB: { fa: "انگلیس (UK)", en: "United Kingdom" },
    EU: { fa: "اروپا (EU)", en: "Europe" },
    GLOBAL: { fa: "جهانی", en: "Global" },
  };
  const found = map[code.toUpperCase()];
  return found ? found[locale] : code.toUpperCase();
}

/** Interactive 3D Physical Gift Card with mouse-tracking perspective, sheen & fanned depth cards */
export function Interactive3DGiftCard({
  brandSlug,
  brandName,
  regionCode,
  faceValue,
  faceCurrency,
  discountPercent,
  showStack = true,
}: {
  brandSlug: string;
  brandName: string;
  regionCode: string | null;
  faceValue: number | null;
  faceCurrency: string | null;
  discountPercent?: number;
  showStack?: boolean;
}) {
  const theme = getBrandTheme(brandSlug);
  const face = formatFaceValue(faceValue, faceCurrency);

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const ry = (px - 0.5) * 20;
    const rx = (0.5 - py) * 16;
    e.currentTarget.style.setProperty("--rx", `${rx.toFixed(2)}deg`);
    e.currentTarget.style.setProperty("--ry", `${ry.toFixed(2)}deg`);
    e.currentTarget.style.setProperty("--sheen-x", `${(px * 100).toFixed(1)}%`);
    e.currentTarget.style.setProperty("--sheen-y", `${(py * 100).toFixed(1)}%`);
  };

  const handleLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    e.currentTarget.style.setProperty("--rx", "4deg");
    e.currentTarget.style.setProperty("--ry", "-7deg");
    e.currentTarget.style.setProperty("--sheen-x", "28%");
    e.currentTarget.style.setProperty("--sheen-y", "22%");
  };

  return (
    <div className="gs-3d-stage" dir="ltr">
      {showStack && (
        <>
          <div className="gs-3d-back-card back-2" style={{ background: theme.backGradient }} />
          <div className="gs-3d-back-card back-1" style={{ background: theme.gradient }} />
        </>
      )}
      <div
        className="gs-3d-card"
        style={{ background: theme.gradient, color: theme.ink }}
        onMouseMove={handleMove}
        onMouseLeave={handleLeave}
      >
        <CardRibbonSvg accent={theme.accent} />

        <div style={{ position: "relative", zIndex: 1, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
            <span
              style={{
                width: "38px",
                height: "38px",
                borderRadius: "12px",
                background: "rgba(255,255,255,0.16)",
                backdropFilter: "blur(10px)",
                display: "grid",
                placeItems: "center",
                border: "1px solid rgba(255,255,255,0.22)",
              }}
            >
              <BrandEmblem slug={brandSlug} size={22} />
            </span>
            <div>
              <div style={{ fontWeight: 900, fontSize: "1rem", letterSpacing: "0.02em" }}>{brandName}</div>
              <div style={{ fontSize: "0.72rem", opacity: 0.8 }}>DIGITAL GIFT CARD</div>
            </div>
          </div>

          {regionCode && (
            <span
              style={{
                padding: "0.24rem 0.6rem",
                borderRadius: "999px",
                fontSize: "0.72rem",
                fontWeight: 800,
                background: "rgba(0,0,0,0.28)",
                border: "1px solid rgba(255,255,255,0.22)",
              }}
            >
              {regionCode.toUpperCase()}
            </span>
          )}
        </div>

        <div style={{ position: "relative", zIndex: 1, display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontSize: "0.72rem", letterSpacing: "0.18em", opacity: 0.72, fontFamily: "ui-monospace, monospace" }}>
              •••• •••• •••• 2026
            </div>
            {discountPercent && discountPercent > 0 ? (
              <span
                style={{
                  display: "inline-block",
                  marginTop: "0.35rem",
                  padding: "0.18rem 0.55rem",
                  borderRadius: "999px",
                  fontSize: "0.72rem",
                  fontWeight: 800,
                  background: "rgba(255,255,255,0.2)",
                }}
              >
                {discountPercent}% OFF
              </span>
            ) : null}
          </div>

          <div style={{ fontSize: "1.85rem", fontWeight: 900, letterSpacing: "-0.03em", lineHeight: 1 }}>
            {face ?? theme.monogram}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Compact full-bleed GIFTPRO-style card visual header for product catalog grid */
export function MiniGiftCardHeader({
  brandSlug,
  brandName,
  regionCode,
  faceValue,
  faceCurrency,
  discountPercent,
}: {
  brandSlug: string;
  brandName: string;
  regionCode: string | null;
  faceValue: number | null;
  faceCurrency: string | null;
  discountPercent: number;
}) {
  const theme = getBrandTheme(brandSlug);
  const face = formatFaceValue(faceValue, faceCurrency);

  return (
    <div className="gs-product-visual" style={{ background: theme.gradient }} dir="ltr">
      <CardRibbonSvg accent={theme.accent} />

      <div style={{ position: "relative", zIndex: 1, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <span
            style={{
              width: "34px",
              height: "34px",
              borderRadius: "10px",
              background: "rgba(255,255,255,0.16)",
              display: "grid",
              placeItems: "center",
              border: "1px solid rgba(255,255,255,0.2)",
            }}
          >
            <BrandEmblem slug={brandSlug} size={19} />
          </span>
          <span style={{ fontWeight: 900, fontSize: "1.05rem", letterSpacing: "-0.01em" }}>{brandName}</span>
        </div>

        {regionCode && (
          <span
            style={{
              padding: "0.18rem 0.55rem",
              borderRadius: "999px",
              fontSize: "0.7rem",
              fontWeight: 800,
              background: "rgba(0,0,0,0.26)",
              border: "1px solid rgba(255,255,255,0.2)",
            }}
          >
            {regionCode.toUpperCase()}
          </span>
        )}
      </div>

      <div style={{ position: "relative", zIndex: 1, display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
        <span style={{ fontSize: "1.35rem", fontWeight: 900, letterSpacing: "-0.02em" }}>
          {face ?? theme.monogram}
        </span>

        {discountPercent > 0 ? (
          <span
            style={{
              padding: "0.2rem 0.55rem",
              borderRadius: "999px",
              fontSize: "0.74rem",
              fontWeight: 800,
              background: "rgba(0,0,0,0.34)",
              backdropFilter: "blur(8px)",
              border: "1px solid rgba(255,255,255,0.22)",
            }}
          >
            ({discountPercent}%)
          </span>
        ) : (
          <span style={{ fontSize: "0.7rem", opacity: 0.78, letterSpacing: "0.12em", fontFamily: "ui-monospace, monospace" }}>
            •••• 2026
          </span>
        )}
      </div>
    </div>
  );
}
