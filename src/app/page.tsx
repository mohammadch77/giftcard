"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { tomanToRial } from "@/platform/money";
import { SplitBrandCardTop, formatFaceValue } from "@/ui/components/BrandVisuals";
import { CartDrawer } from "@/ui/components/CartDrawer";
import type { CartQuoteView } from "@/ui/components/CartDrawer";
import { CheckCircleIcon, KeyIcon, ShieldIcon } from "@/ui/components/Icons";
import { formatTomanFromRial, useLocale } from "@/ui/components/LocaleProvider";
import { SpotlightCard, StoreFooter, TopNav } from "@/ui/components/Primitives";

interface CatalogVariant {
  variantId: string;
  productId: string;
  productSlug: string;
  productName: string;
  productType: string;
  brand: { slug: string; name: string };
  sku: string;
  name: string;
  regionCode: string | null;
  faceValue: number | null;
  faceCurrency: string | null;
  durationDays: number | null;
  fulfillmentMethod: string;
  attrs: Record<string, string | number | boolean>;
  availability: string;
  priceRial: number;
  originalPriceRial: number;
  onSale: boolean;
  discountPercent: number;
}

interface ProductGroup {
  productId: string;
  productSlug: string;
  productName: string;
  productType: string;
  catalogGroup: "game-gift-card" | "app-gift-card" | "trial-accounts";
  isTrialCard: boolean;
  brand: { slug: string; name: string };
  variants: CatalogVariant[];
  defaultVariant: CatalogVariant;
  minPriceRial: number;
  maxDiscountPercent: number;
  regions: string[];
}

interface HeroSlideSpec {
  id: string;
  matchSlugs: string[];
  fallbackTitleFa: string;
  fallbackTitleEn: string;
  subtitleFa: string;
  subtitleEn: string;
  image: string;
}

const HERO_SLIDES: HeroSlideSpec[] = [
  {
    id: "xbox",
    matchSlugs: ["xbox-gift-card"],
    fallbackTitleFa: "گیفت‌کارت ایکس‌باکس",
    fallbackTitleEn: "Xbox Gift Card",
    subtitleFa: "همه ریجن‌ها · تحویل آنی",
    subtitleEn: "All Regions · Instant Delivery",
    image: "/images/hero/xbox.jpg",
  },
  {
    id: "visa-trial",
    matchSlugs: ["adobe-trial-card", "vercel-trial-card", "canva-trial-card"],
    fallbackTitleFa: "کارت پرداخت تریال ویزا",
    fallbackTitleEn: "Virtual Visa Trial Card",
    subtitleFa: "۱۳ سرویس بین‌المللی · ویزا آمریکا",
    subtitleEn: "US Prepaid Visa · 13 Services",
    image: "/images/hero/visa-trial.jpg",
  },
  {
    id: "apple",
    matchSlugs: ["apple-gift-card"],
    fallbackTitleFa: "گیفت‌کارت اپل و آیتونز",
    fallbackTitleEn: "Apple Gift Card",
    subtitleFa: "اپ‌استور و آی‌کلود · ۱۲ کشور",
    subtitleEn: "App Store & iCloud · 12 Regions",
    image: "/images/hero/apple.jpg",
  },
  {
    id: "playstation",
    matchSlugs: ["playstation-gift-card"],
    fallbackTitleFa: "گیفت‌کارت پلی‌استیشن",
    fallbackTitleEn: "PlayStation Gift Card",
    subtitleFa: "شارژ رسمی PSN · تحویل آنی",
    subtitleEn: "Official PSN Store · Instant",
    image: "/images/hero/playstation.jpg",
  },
];

function inferGroup(v: CatalogVariant): "game-gift-card" | "app-gift-card" | "trial-accounts" {
  const raw = v.attrs?.catalog_group;
  if (raw === "game-gift-card" || raw === "app-gift-card" || raw === "trial-accounts") return raw;
  if (v.productType === "DIGITAL_SERVICE") return "trial-accounts";
  if (["apple", "amazon", "google-play", "spotify", "netflix", "chatgpt"].includes(v.brand.slug.toLowerCase())) {
    return "app-gift-card";
  }
  return "game-gift-card";
}

export default function StorefrontPage() {
  const router = useRouter();
  const { locale, t } = useLocale();
  const [variants, setVariants] = useState<CatalogVariant[]>([]);
  const [loading, setLoading] = useState(true);

  const [heroIdx, setHeroIdx] = useState(0);
  const [heroVariantOverride, setHeroVariantOverride] = useState<Record<string, string>>({});

  const [sortBy, setSortBy] = useState<"popular" | "price_asc" | "price_desc" | "discount">("popular");
  const [categoryFilter, setCategoryFilter] = useState<"" | "game-gift-card" | "app-gift-card" | "trial-accounts">("");
  const [brandFilter, setBrandFilter] = useState("");
  const [minToman, setMinToman] = useState("");
  const [maxToman, setMaxToman] = useState("");
  const [search, setSearch] = useState("");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [quote, setQuote] = useState<CartQuoteView | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"GATEWAY" | "WALLET">("GATEWAY");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/catalog/products?limit=100", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => {
        if (active) setVariants(Array.isArray(d.items) ? d.items : []);
      })
      .catch(() => {
        if (active) setVariants([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const allGroups = useMemo<ProductGroup[]>(() => {
    const map = new Map<string, ProductGroup>();
    for (const v of variants) {
      const groupKind = inferGroup(v);
      const existing = map.get(v.productSlug);
      if (!existing) {
        map.set(v.productSlug, {
          productId: v.productId,
          productSlug: v.productSlug,
          productName: v.productName,
          productType: v.productType,
          catalogGroup: groupKind,
          isTrialCard: groupKind === "trial-accounts",
          brand: v.brand,
          variants: [v],
          defaultVariant: v,
          minPriceRial: v.priceRial,
          maxDiscountPercent: v.discountPercent,
          regions: v.regionCode ? [v.regionCode.toUpperCase()] : [],
        });
      } else {
        existing.variants.push(v);
        if (v.priceRial < existing.minPriceRial) existing.minPriceRial = v.priceRial;
        if (v.discountPercent > existing.maxDiscountPercent) existing.maxDiscountPercent = v.discountPercent;
        if (v.regionCode && !existing.regions.includes(v.regionCode.toUpperCase())) {
          existing.regions.push(v.regionCode.toUpperCase());
        }
      }
    }
    for (const g of map.values()) {
      g.variants.sort((a, b) => a.priceRial - b.priceRial);
      // Prefer a discounted flagship variant if present, else lowest-price entry variant
      g.defaultVariant = g.variants.find((v) => v.onSale) ?? g.variants[0]!;
    }
    return Array.from(map.values());
  }, [variants]);

  const allBrands = useMemo(() => {
    const map = new Map<string, { slug: string; name: string }>();
    for (const g of allGroups) {
      if (!map.has(g.brand.slug)) map.set(g.brand.slug, g.brand);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [allGroups]);

  const activeSlide = HERO_SLIDES[heroIdx % HERO_SLIDES.length]!;
  const heroGroup = useMemo(() => {
    for (const slug of activeSlide.matchSlugs) {
      const found = allGroups.find((g) => g.productSlug === slug);
      if (found) return found;
    }
    return allGroups[0] ?? null;
  }, [activeSlide, allGroups]);

  const heroVariant = useMemo(() => {
    if (!heroGroup) return null;
    const picked = heroVariantOverride[heroGroup.productSlug];
    return heroGroup.variants.find((v) => v.variantId === picked) ?? heroGroup.defaultVariant;
  }, [heroGroup, heroVariantOverride]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minR = /^\d+$/.test(minToman.trim()) ? Number(tomanToRial(Number(minToman.trim()))) : null;
    const maxR = /^\d+$/.test(maxToman.trim()) ? Number(tomanToRial(Number(maxToman.trim()))) : null;

    const list = allGroups.filter((g) => {
      if (categoryFilter && g.catalogGroup !== categoryFilter) return false;
      if (brandFilter && g.brand.slug !== brandFilter) return false;
      if (q) {
        const hit =
          g.productName.toLowerCase().includes(q) ||
          g.brand.name.toLowerCase().includes(q) ||
          g.brand.slug.toLowerCase().includes(q) ||
          g.variants.some((v) => v.name.toLowerCase().includes(q));
        if (!hit) return false;
      }
      if (minR !== null && g.defaultVariant.priceRial < minR) return false;
      if (maxR !== null && g.defaultVariant.priceRial > maxR) return false;
      return true;
    });

    if (sortBy === "price_asc") list.sort((a, b) => a.defaultVariant.priceRial - b.defaultVariant.priceRial);
    else if (sortBy === "price_desc") list.sort((a, b) => b.defaultVariant.priceRial - a.defaultVariant.priceRial);
    else if (sortBy === "discount") list.sort((a, b) => b.maxDiscountPercent - a.maxDiscountPercent || a.minPriceRial - b.minPriceRial);
    return list;
  }, [allGroups, categoryFilter, brandFilter, search, minToman, maxToman, sortBy]);

  const cartLines = useMemo(
    () => Object.entries(cart).filter(([, qty]) => qty > 0).map(([variantId, quantity]) => ({ variantId, quantity })),
    [cart],
  );
  const cartCount = useMemo(() => cartLines.reduce((sum, l) => sum + l.quantity, 0), [cartLines]);

  useEffect(() => {
    if (cartLines.length === 0) return;
    let active = true;
    fetch("/api/cart/quote", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines: cartLines }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active) setQuote(d?.quote ?? null);
      })
      .catch(() => {
        if (active) setQuote(null);
      });
    return () => {
      active = false;
    };
  }, [cartLines]);

  const addToCart = (variantId: string) => {
    setCart((prev) => ({ ...prev, [variantId]: Math.min((prev[variantId] ?? 0) + 1, 20) }));
    setFeedback(null);
    setCartOpen(true);
  };

  const updateQty = (variantId: string, delta: number) => {
    setCart((prev) => {
      const next = (prev[variantId] ?? 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[variantId];
        return copy;
      }
      return { ...prev, [variantId]: Math.min(next, 20) };
    });
  };

  const submitCheckout = async () => {
    if (cartLines.length === 0) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "Idempotency-Key": `web-${crypto.randomUUID()}` },
        body: JSON.stringify({ paymentMethod, lines: cartLines }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback(
          data?.error?.message ??
            t("برای ثبت سفارش ابتدا وارد حساب کاربری خود شوید.", "Please sign in to your account to complete checkout."),
        );
        return;
      }
      setCart({});
      setQuote(null);
      setFeedback(
        t(
          `سفارش ${data.order?.number ?? ""} ثبت شد. برای پرداخت و مشاهده تحویل به حساب کاربری بروید.`,
          `Order ${data.order?.number ?? ""} placed. Visit your Account to complete payment.`,
        ),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const clearFilters = () => {
    setSortBy("popular");
    setCategoryFilter("");
    setBrandFilter("");
    setMinToman("");
    setMaxToman("");
    setSearch("");
  };

  const handleHeroCta = () => {
    if (!heroGroup || !heroVariant) return;
    if (heroGroup.isTrialCard) {
      router.push(`/products/${heroGroup.productSlug}`);
      return;
    }
    addToCart(heroVariant.variantId);
  };

  const handleCardBuy = (group: ProductGroup) => {
    if (group.isTrialCard) {
      router.push(`/products/${group.productSlug}`);
      return;
    }
    addToCart(group.defaultVariant.variantId);
  };

  const hasFilters = Boolean(categoryFilter || brandFilter || minToman || maxToman || search || sortBy !== "popular");

  return (
    <>
      <TopNav active="store" cartCount={cartCount} onCartClick={() => setCartOpen(true)} />

      <div className="gs-container">
        {/* GIFTPRO Studio Hero Stage */}
        <section className="gs-hero-stage" aria-label={t("محصولات ویژه", "Featured Showcase")}>
          <div className="gs-hero-media-wrap">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={activeSlide.image}
              alt={heroGroup?.productName ?? t(activeSlide.fallbackTitleFa, activeSlide.fallbackTitleEn)}
              className="gs-hero-media"
            />
          </div>

          <div className="gs-hero-copy">
            <h1 className="gs-hero-title">
              {heroGroup ? heroGroup.productName : t(activeSlide.fallbackTitleFa, activeSlide.fallbackTitleEn)}
            </h1>
            <p className="gs-hero-sub">{t(activeSlide.subtitleFa, activeSlide.subtitleEn)}</p>

            {heroGroup && heroVariant && (
              <>
                <select
                  className="gs-underline-select"
                  aria-label={t("انتخاب پیکربندی محصول", "Choose your configuration")}
                  value={heroVariant.variantId}
                  onChange={(e) =>
                    setHeroVariantOverride((prev) => ({ ...prev, [heroGroup.productSlug]: e.target.value }))
                  }
                >
                  {heroGroup.variants.map((v) => {
                    const face = formatFaceValue(v.faceValue, v.faceCurrency);
                    return (
                      <option key={v.variantId} value={v.variantId}>
                        {v.name}
                        {face ? ` (${face})` : ""} — {formatTomanFromRial(v.priceRial, locale)}
                      </option>
                    );
                  })}
                </select>

                <div className="gs-hero-action-row">
                  <button type="button" className="gs-btn-studio-pill" onClick={handleHeroCta}>
                    {heroGroup.isTrialCard
                      ? t("ثبت مشخصات و خرید", "Configure & Buy")
                      : t("افزودن به سبد", "Add to Cart")}
                  </button>

                  <div>
                    <div className="gs-price-now" style={{ fontSize: "1.15rem" }}>
                      {formatTomanFromRial(heroVariant.priceRial, locale)}
                    </div>
                    {heroVariant.discountPercent > 0 ? (
                      <div style={{ fontSize: "0.74rem", color: "var(--gs-muted)" }}>
                        {t(`${heroVariant.discountPercent}٪ تخفیف ویژه`, `${heroVariant.discountPercent}% Off`)}
                      </div>
                    ) : (
                      <Link
                        href={`/products/${heroGroup.productSlug}`}
                        style={{ fontSize: "0.75rem", color: "var(--gs-muted)", textDecoration: "underline" }}
                      >
                        {t("مشاهده جزئیات", "View details")}
                      </Link>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="gs-hero-dots" role="tablist" aria-label={t("اسلایدر هیرو", "Hero slides")}>
            {HERO_SLIDES.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={idx === heroIdx}
                className="gs-hero-dot"
                data-active={idx === heroIdx}
                onClick={() => setHeroIdx(idx)}
                aria-label={t(s.fallbackTitleFa, s.fallbackTitleEn)}
              />
            ))}
          </div>
        </section>

        {/* GIFTPRO Frosted Filter Toolbar (Compact & Collapsible on Mobile) */}
        <section id="catalog" className="gs-filter-shell" aria-label={t("فیلتر فروشگاه", "Catalog Filters")}>
          <div className="gs-mobile-filter-bar">
            <input
              className="gs-pill-input"
              style={{ flex: 1 }}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("جستجو: استیم، اپل، Adobe...", "Search Steam, Apple, Adobe...")}
            />
            <button
              type="button"
              className={`gs-btn ${mobileFiltersOpen || hasFilters ? "gs-btn-primary" : ""}`}
              style={{ borderRadius: "999px", paddingInline: "0.95rem", flexShrink: 0 }}
              onClick={() => setMobileFiltersOpen((v) => !v)}
              aria-expanded={mobileFiltersOpen}
            >
              {t("فیلترها", "Filters")}
            </button>
          </div>

          <div className="gs-filter-bar" data-mobile-open={mobileFiltersOpen}>
            <div className="gs-filter-field">
              <span className="gs-filter-label">{t("مرتب‌سازی", "Sort by")}</span>
              <select
                className="gs-pill-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              >
                <option value="popular">{t("محبوب‌ترین", "Popular")}</option>
                <option value="price_asc">{t("ارزان‌ترین", "Lowest Price")}</option>
                <option value="price_desc">{t("گران‌ترین", "Highest Price")}</option>
                <option value="discount">{t("بیشترین تخفیف", "Top Discount")}</option>
              </select>
            </div>

            <div className="gs-filter-field">
              <span className="gs-filter-label">
                <span>{t("قیمت (تومان)", "Price")}</span>
                {hasFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    style={{ border: "none", background: "none", color: "#FF443B", fontWeight: 700, fontSize: "0.76rem", cursor: "pointer", padding: 0 }}
                  >
                    {t("پاک کردن", "Clear")}
                  </button>
                )}
              </span>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto minmax(0, 1fr)", gap: "0.4rem", alignItems: "center" }}>
                <input
                  className="gs-pill-input"
                  inputMode="numeric"
                  value={minToman}
                  onChange={(e) => setMinToman(e.target.value.replace(/[^\d]/g, ""))}
                  placeholder={t("از", "Min")}
                />
                <span style={{ fontSize: "0.75rem", color: "var(--gs-muted)" }}>{t("تا", "to")}</span>
                <input
                  className="gs-pill-input"
                  inputMode="numeric"
                  value={maxToman}
                  onChange={(e) => setMaxToman(e.target.value.replace(/[^\d]/g, ""))}
                  placeholder={t("تا", "Max")}
                />
              </div>
            </div>

            <div className="gs-filter-field">
              <span className="gs-filter-label">{t("دسته‌بندی", "Category")}</span>
              <select
                className="gs-pill-select"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as typeof categoryFilter)}
              >
                <option value="">{t("همه محصولات", "All")}</option>
                <option value="game-gift-card">{t("گیفت‌کارت بازی", "Game Gift Cards")}</option>
                <option value="app-gift-card">{t("گیفت‌کارت اپلیکیشن", "App Gift Cards")}</option>
                <option value="trial-accounts">{t("کارت پرداخت تریال (ویزا)", "Visa Trial Cards")}</option>
              </select>
            </div>

            <div className="gs-filter-field">
              <span className="gs-filter-label">{t("برند / سرویس", "Company")}</span>
              <select className="gs-pill-select" value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)}>
                <option value="">{t("همه", "All")}</option>
                {allBrands.map((b) => (
                  <option key={b.slug} value={b.slug}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="gs-filter-field gs-filter-search-desktop">
              <span className="gs-filter-label">{t("جستجو", "Search")}</span>
              <input
                className="gs-pill-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("استیم، اپل، Adobe، پابجی...", "Steam, Apple, Adobe...")}
              />
            </div>
          </div>
        </section>

        {/* Horizontal Scrollable Category Switcher */}
        <div id="trial-cards" className="gs-cat-bar">
          <div className="gs-cat-tabs">
            {[
              { id: "", fa: "همه محصولات", en: "All" },
              { id: "game-gift-card", fa: "گیفت‌کارت بازی", en: "Gaming" },
              { id: "app-gift-card", fa: "گیفت‌کارت اپلیکیشن", en: "Apps" },
              { id: "trial-accounts", fa: "کارت‌های پرداخت تریال (ویزا)", en: "Visa Trial Cards" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`gs-btn gs-cat-tab ${categoryFilter === tab.id ? "gs-btn-primary" : ""}`}
                style={{ borderRadius: "999px", padding: "0.42rem 0.95rem", fontSize: "0.82rem" }}
                onClick={() => setCategoryFilter(tab.id as typeof categoryFilter)}
              >
                {t(tab.fa, tab.en)}
              </button>
            ))}
          </div>

          <span style={{ fontSize: "0.82rem", color: "var(--gs-muted)", fontWeight: 500, flexShrink: 0 }}>
            {t(`${filteredGroups.length} سرویس فعال`, `${filteredGroups.length} items`)}
          </span>
        </div>

        {/* Signature GIFTPRO Two-Piece Split Floating Product Grid */}
        {loading ? (
          <div className="gs-store-grid">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="gs-split-card" style={{ opacity: 0.45 }}>
                <div className="gs-split-top" style={{ background: "rgba(148,163,184,0.28)" }} />
                <div className="gs-split-bottom" style={{ height: "132px" }} />
              </div>
            ))}
          </div>
        ) : filteredGroups.length === 0 ? (
          <SpotlightCard>
            <h3 style={{ margin: "0 0 0.45rem" }}>{t("محصولی با این فیلتر پیدا نشد", "No items match your filters")}</h3>
            <p style={{ margin: "0 0 1rem", color: "var(--gs-muted)", fontSize: "0.9rem" }}>
              {t("فیلترها را پاک کنید تا همه گیفت‌کارت‌ها و کارت‌های پرداخت تریال نمایش داده شوند.", "Clear filters to browse all gift cards and virtual Visa trial cards.")}
            </p>
            <button type="button" className="gs-btn gs-btn-primary" onClick={clearFilters}>
              {t("نمایش همه", "Reset Filters")}
            </button>
          </SpotlightCard>
        ) : (
          <section className="gs-store-grid">
            {filteredGroups.map((group) => {
              const v = group.defaultVariant;
              const cornerLabel = group.isTrialCard
                ? "US"
                : group.regions.length > 1
                  ? `${group.regions.length}R`
                  : (v.regionCode ?? null);

              return (
                <article key={group.productSlug} className="gs-split-card">
                  <Link href={`/products/${group.productSlug}`} style={{ display: "block" }}>
                    <SplitBrandCardTop
                      brandSlug={group.brand.slug}
                      brandName={group.brand.name}
                      discountPercent={v.discountPercent}
                      cornerLabel={cornerLabel}
                      isTrialCard={group.isTrialCard}
                    />
                  </Link>

                  <div className="gs-split-bottom">
                    <Link href={`/products/${group.productSlug}`}>
                      <h3 style={{ margin: 0, fontSize: "0.98rem", fontWeight: 700, color: "var(--gs-text)" }}>
                        {group.productName}
                      </h3>
                    </Link>

                    <span className="gs-avail-pill" data-kind={group.isTrialCard ? "manual" : "instant"}>
                      <span className="gs-avail-dot" />
                      <span>
                        {group.isTrialCard
                          ? t("تحویل ۱ تا ۵ ساعته", "1–5h Delivery")
                          : t("موجود", "Available")}
                      </span>
                    </span>

                    <div className="gs-price-row">
                      <div>
                        {v.onSale && (
                          <div className="gs-price-old">{formatTomanFromRial(v.originalPriceRial, locale)}</div>
                        )}
                        <div className="gs-price-now">{formatTomanFromRial(v.priceRial, locale)}</div>
                      </div>

                      <button type="button" className="gs-btn gs-btn-buy" onClick={() => handleCardBuy(group)}>
                        {t("خرید", "Buy")}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}

        {/* Calm Editorial 3-Step Guide */}
        <section id="how-it-works" style={{ marginBlockStart: "4rem" }}>
          <div style={{ marginBlockEnd: "1.5rem" }}>
            <h2 style={{ margin: "0 0 0.35rem", fontSize: "1.45rem", fontWeight: 800 }}>
              {t("فرآیند شفاف خرید و تحویل", "Simple, Transparent Delivery")}
            </h2>
            <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.9rem" }}>
              {t("برای گیفت‌کارت‌ها تحویل آنی، و برای کارت‌های پرداخت تریال صدور اختصاصی ویزای آمریکا تا ۵ ساعت کاری.", "Instant automated reveal for gift cards, and dedicated US prepaid Visa issuance within 1–5 working hours for trial cards.")}
            </p>
          </div>

          <div className="gs-bento">
            <SpotlightCard className="gs-span-4">
              <div style={{ marginBlockEnd: "0.7rem", color: "var(--gs-text)" }}><CheckCircleIcon size={20} /></div>
              <h3 style={{ margin: "0 0 0.35rem", fontSize: "0.98rem" }}>{t("۱. انتخاب محصول و پیکربندی", "1. Select & Configure")}</h3>
              <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.85rem", lineHeight: 1.75 }}>
                {t("ریجن و مبلغ گیفت‌کارت را انتخاب کنید یا برای کارت تریال، ۴ مشخصه الزامی کارت را ثبت نمایید.", "Choose your gift card region & value, or submit the 4 required cardholder fields for a trial card.")}
              </p>
            </SpotlightCard>

            <SpotlightCard className="gs-span-4">
              <div style={{ marginBlockEnd: "0.7rem", color: "var(--gs-text)" }}><ShieldIcon size={20} /></div>
              <h3 style={{ margin: "0 0 0.35rem", fontSize: "0.98rem" }}>{t("۲. تسویه امن تومانی", "2. Secure Toman Payment")}</h3>
              <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.85rem", lineHeight: 1.75 }}>
                {t("پرداخت آنلاین از طریق درگاه بانکی یا موجودی کیف پول با قیمت لحظه‌ای و تاییدشده سرور.", "Complete payment via bank gateway or wallet balance with authoritative server pricing.")}
              </p>
            </SpotlightCard>

            <SpotlightCard className="gs-span-4">
              <div style={{ marginBlockEnd: "0.7rem", color: "var(--gs-text)" }}><KeyIcon size={20} /></div>
              <h3 style={{ margin: "0 0 0.35rem", fontSize: "0.98rem" }}>{t("۳. تحویل رمزنگاری‌شده در پنل", "3. Encrypted Vault Reveal")}</h3>
              <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.85rem", lineHeight: 1.75 }}>
                {t("کد گیفت‌کارت یا مشخصات ۱۶ رقمی/CVV/بیلینگ کارت ویزا فقط در پنل کاربری شما نمایش داده می‌شود.", "Your digital code or Visa card details (16-digit, expiry, CVV, US billing address) unlock solely in your account vault.")}
              </p>
            </SpotlightCard>
          </div>
        </section>
      </div>

      <StoreFooter />

      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        linesCount={cartCount}
        quote={cartLines.length === 0 ? null : quote}
        paymentMethod={paymentMethod}
        onPaymentMethodChange={setPaymentMethod}
        onUpdateQty={updateQty}
        onCheckout={submitCheckout}
        submitting={submitting}
        feedback={feedback}
      />
    </>
  );
}
