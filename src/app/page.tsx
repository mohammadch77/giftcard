"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { tomanToRial } from "@/platform/money";
import {
  Interactive3DGiftCard,
  MiniGiftCardHeader,
  formatFaceValue,
  getBrandTheme,
  regionLabel,
} from "@/ui/components/BrandVisuals";
import { CartDrawer } from "@/ui/components/CartDrawer";
import type { CartQuoteView } from "@/ui/components/CartDrawer";
import { CartIcon, CheckCircleIcon, KeyIcon, SearchIcon, ShieldIcon, ZapIcon } from "@/ui/components/Icons";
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
  brand: { slug: string; name: string };
  variants: CatalogVariant[];
  minPriceRial: number;
  maxDiscountPercent: number;
  regions: string[];
}

function variantChipLabel(v: CatalogVariant): string {
  const face = formatFaceValue(v.faceValue, v.faceCurrency);
  if (face) return v.regionCode ? `${face} · ${v.regionCode}` : face;
  return v.name;
}

export default function StorefrontPage() {
  const { locale, t } = useLocale();
  const [variants, setVariants] = useState<CatalogVariant[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [brandFilter, setBrandFilter] = useState("");
  const [regionFilter, setRegionFilter] = useState("");
  const [sortBy, setSortBy] = useState<"popular" | "price_asc" | "price_desc" | "discount">("popular");
  const [minToman, setMinToman] = useState("");
  const [maxToman, setMaxToman] = useState("");

  const [heroIndex, setHeroIndex] = useState(0);
  const [selectedByProduct, setSelectedByProduct] = useState<Record<string, string>>({});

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

  const allBrands = useMemo(() => {
    const map = new Map<string, { slug: string; name: string }>();
    for (const v of variants) {
      if (!map.has(v.brand.slug)) map.set(v.brand.slug, v.brand);
    }
    return Array.from(map.values());
  }, [variants]);

  const allRegions = useMemo(() => {
    const set = new Set<string>();
    for (const v of variants) {
      if (v.regionCode) set.add(v.regionCode.toUpperCase());
    }
    return Array.from(set).sort();
  }, [variants]);

  const allProductGroups = useMemo<ProductGroup[]>(() => {
    const map = new Map<string, ProductGroup>();
    for (const v of variants) {
      const existing = map.get(v.productSlug);
      if (!existing) {
        map.set(v.productSlug, {
          productId: v.productId,
          productSlug: v.productSlug,
          productName: v.productName,
          productType: v.productType,
          brand: v.brand,
          variants: [v],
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
      g.variants.sort((a, b) => (a.faceValue ?? a.priceRial) - (b.faceValue ?? b.priceRial));
    }
    return Array.from(map.values());
  }, [variants]);

  const featuredProducts = useMemo(() => allProductGroups.slice(0, 5), [allProductGroups]);
  const safeHeroIdx = featuredProducts.length > 0 ? heroIndex % featuredProducts.length : 0;
  const heroProduct = featuredProducts[safeHeroIdx] ?? null;

  const getSelectedVariant = (group: ProductGroup): CatalogVariant => {
    const pickedId = selectedByProduct[group.productSlug];
    return group.variants.find((v) => v.variantId === pickedId) ?? group.variants[0]!;
  };

  const heroVariant = heroProduct ? getSelectedVariant(heroProduct) : null;

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minR = /^\d+$/.test(minToman.trim()) ? Number(tomanToRial(Number(minToman.trim()))) : null;
    const maxR = /^\d+$/.test(maxToman.trim()) ? Number(tomanToRial(Number(maxToman.trim()))) : null;

    const list = allProductGroups
      .map((g) => {
        if (brandFilter && g.brand.slug !== brandFilter) return null;
        if (q) {
          const hit =
            g.productName.toLowerCase().includes(q) ||
            g.brand.name.toLowerCase().includes(q) ||
            g.brand.slug.toLowerCase().includes(q) ||
            g.variants.some((v) => v.name.toLowerCase().includes(q) || (v.regionCode?.toLowerCase().includes(q) ?? false));
          if (!hit) return null;
        }
        const matchingVariants = g.variants.filter((v) => {
          if (regionFilter && (v.regionCode ?? "").toUpperCase() !== regionFilter) return false;
          if (minR !== null && v.priceRial < minR) return false;
          if (maxR !== null && v.priceRial > maxR) return false;
          return true;
        });
        if (matchingVariants.length === 0) return null;
        return {
          ...g,
          variants: matchingVariants,
          minPriceRial: Math.min(...matchingVariants.map((v) => v.priceRial)),
          maxDiscountPercent: Math.max(...matchingVariants.map((v) => v.discountPercent)),
        };
      })
      .filter((x): x is ProductGroup => x !== null);

    if (sortBy === "price_asc") list.sort((a, b) => a.minPriceRial - b.minPriceRial);
    else if (sortBy === "price_desc") list.sort((a, b) => b.minPriceRial - a.minPriceRial);
    else if (sortBy === "discount") list.sort((a, b) => b.maxDiscountPercent - a.maxDiscountPercent || a.minPriceRial - b.minPriceRial);
    return list;
  }, [allProductGroups, brandFilter, regionFilter, search, minToman, maxToman, sortBy]);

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

  const addToCart = (variantId: string, openDrawer = true) => {
    setCart((prev) => ({ ...prev, [variantId]: Math.min((prev[variantId] ?? 0) + 1, 20) }));
    setFeedback(null);
    if (openDrawer) setCartOpen(true);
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
      const idempotencyKey = `web-${crypto.randomUUID()}`;
      const res = await fetch("/api/checkout", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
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
          `سفارش ${data.order?.number ?? ""} با موفقیت ثبت شد. برای پرداخت و دریافت کد به حساب کاربری بروید.`,
          `Order ${data.order?.number ?? ""} placed successfully. Visit Account to complete payment and reveal your code.`,
        ),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resetFilters = () => {
    setSearch("");
    setBrandFilter("");
    setRegionFilter("");
    setMinToman("");
    setMaxToman("");
    setSortBy("popular");
  };

  const hasActiveFilters = Boolean(search || brandFilter || regionFilter || minToman || maxToman || sortBy !== "popular");

  return (
    <>
      <TopNav active="store" cartCount={cartCount} onCartClick={() => setCartOpen(true)} />

      <div className="gs-container">
        {/* Hero Stage: 3D Floating Card Capsule + Instant Configurator (GIFTPRO + Glu + Giftify) */}
        <section className="gs-hero-stage">
          <div className="gs-hero-capsule">
            {heroProduct && heroVariant ? (
              <Interactive3DGiftCard
                brandSlug={heroProduct.brand.slug}
                brandName={heroProduct.brand.name}
                regionCode={heroVariant.regionCode}
                faceValue={heroVariant.faceValue}
                faceCurrency={heroVariant.faceCurrency}
                discountPercent={heroVariant.discountPercent}
                showStack
              />
            ) : (
              <Interactive3DGiftCard
                brandSlug="playstation"
                brandName="GiftStore"
                regionCode="GLOBAL"
                faceValue={50}
                faceCurrency="USD"
                showStack
              />
            )}
          </div>

          <div>
            <span className="gs-hero-eyebrow">
              <ZapIcon size={14} />
              <span>{t("تحویل آنی کد اورجینال · قیمت لحظه‌ای تومانی", "Instant Authentic Codes · Live Toman Pricing")}</span>
            </span>

            {heroProduct && heroVariant ? (
              <>
                <h1 className="gs-hero-title">{heroProduct.productName}</h1>
                <p className="gs-hero-sub">
                  {t(
                    `${heroProduct.regions.length > 1 ? "موجود در ریجن‌های متنوع" : regionLabel(heroVariant.regionCode, "fa")} · تحویل فوری داخل پنل بلافاصله پس از پرداخت.`,
                    `${heroProduct.regions.length > 1 ? "All popular regions available" : regionLabel(heroVariant.regionCode, "en")} · Instant digital delivery straight to your account.`,
                  )}
                </p>

                <div style={{ display: "grid", gap: "0.75rem", marginBlockEnd: "1.25rem", maxWidth: "420px" }}>
                  <label style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--gs-muted)" }}>
                    {t("انتخاب مبلغ و ریجن", "Choose your configuration")}
                    <select
                      className="gs-select"
                      style={{ marginBlockStart: "0.35rem" }}
                      value={heroVariant.variantId}
                      onChange={(e) =>
                        setSelectedByProduct((prev) => ({ ...prev, [heroProduct.productSlug]: e.target.value }))
                      }
                    >
                      {heroProduct.variants.map((v) => (
                        <option key={v.variantId} value={v.variantId}>
                          {v.name} {v.regionCode ? `(${v.regionCode})` : ""} — {formatTomanFromRial(v.priceRial, locale)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="gs-btn gs-btn-primary"
                    style={{ padding: "0.78rem 1.65rem", fontSize: "0.94rem" }}
                    onClick={() => addToCart(heroVariant.variantId, true)}
                  >
                    <CartIcon size={17} />
                    <span>{t("افزودن به سبد خرید", "Add to Cart")}</span>
                  </button>

                  <Link
                    href={`/products/${heroProduct.productSlug}`}
                    className="gs-btn"
                    style={{ padding: "0.75rem 1.35rem", fontSize: "0.9rem" }}
                  >
                    {t("جزئیات محصول", "View Details")}
                  </Link>

                  <div style={{ display: "flex", flexDirection: "column" }}>
                    {heroVariant.onSale && (
                      <span className="gs-price-old">{formatTomanFromRial(heroVariant.originalPriceRial, locale)}</span>
                    )}
                    <span className="gs-price-now" style={{ fontSize: "1.28rem" }}>
                      {formatTomanFromRial(heroVariant.priceRial, locale)}
                    </span>
                    {heroVariant.discountPercent > 0 && (
                      <span style={{ fontSize: "0.74rem", fontWeight: 800, color: "var(--gs-success)" }}>
                        {t(`${heroVariant.discountPercent}٪ تخفیف ویژه`, `${heroVariant.discountPercent}% Off`)}
                      </span>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <>
                <h1 className="gs-hero-title">{t("خرید آنی گیفت‌کارت‌های گیمینگ و دیجیتال", "Instant Digital Gift Cards")}</h1>
                <p className="gs-hero-sub">
                  {t(
                    "استیم، پلی‌استیشن، ایکس‌باکس، اپل، گوگل‌پلی و ریزر گلد با تضمین اصالت و تحویل فوری.",
                    "Steam, PlayStation, Xbox, Apple, Google Play, and Razer Gold delivered instantly.",
                  )}
                </p>
                <a href="#catalog" className="gs-btn gs-btn-primary">
                  {t("مشاهده گیفت‌کارت‌ها", "Browse Gift Cards")}
                </a>
              </>
            )}
          </div>

          {featuredProducts.length > 1 && (
            <div className="gs-hero-dots" aria-label={t("اسلایدر محصولات ویژه", "Featured products switcher")}>
              {featuredProducts.map((p, idx) => (
                <button
                  key={p.productSlug}
                  type="button"
                  className="gs-hero-dot"
                  data-active={idx === safeHeroIdx}
                  onClick={() => setHeroIndex(idx)}
                  title={p.productName}
                  aria-label={p.productName}
                />
              ))}
            </div>
          )}
        </section>

        {/* Quick Brand Chips */}
        {allBrands.length > 0 && (
          <div className="gs-brand-strip" style={{ marginBlockStart: "1.35rem" }}>
            <button
              type="button"
              className="gs-brand-chip"
              data-active={brandFilter === ""}
              onClick={() => setBrandFilter("")}
            >
              <span>{t("همه برندها", "All Brands")}</span>
            </button>
            {allBrands.map((b) => {
              const bt = getBrandTheme(b.slug);
              return (
                <button
                  key={b.slug}
                  type="button"
                  className="gs-brand-chip"
                  data-active={brandFilter === b.slug}
                  onClick={() => setBrandFilter((cur) => (cur === b.slug ? "" : b.slug))}
                >
                  <span className="gs-brand-dot" style={{ background: bt.accent }} />
                  <span>{b.name}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* GIFTPRO Frosted Filter Bar */}
        <section id="catalog" className="gs-filter-bar" aria-label={t("فیلتر محصولات", "Catalog Filters")}>
          <div className="gs-filter-field">
            <span className="gs-filter-label">
              <span>{t("جستجو", "Search")}</span>
            </span>
            <div style={{ position: "relative" }}>
              <input
                className="gs-input"
                style={{ paddingInlineStart: "2.35rem" }}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("نام برند، بازی یا مبلغ...", "Search brand or card...")}
              />
              <span style={{ position: "absolute", top: "50%", insetInlineStart: "0.75rem", transform: "translateY(-50%)", color: "var(--gs-muted)", display: "inline-flex" }}>
                <SearchIcon size={16} />
              </span>
            </div>
          </div>

          <div className="gs-filter-field">
            <span className="gs-filter-label">{t("مرتب‌سازی", "Sort by")}</span>
            <select
              className="gs-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            >
              <option value="popular">{t("محبوب‌ترین", "Popular")}</option>
              <option value="price_asc">{t("ارزان‌ترین", "Lowest Price")}</option>
              <option value="price_desc">{t("گران‌ترین", "Highest Price")}</option>
              <option value="discount">{t("بیشترین تخفیف", "Biggest Discount")}</option>
            </select>
          </div>

          <div className="gs-filter-field">
            <span className="gs-filter-label">{t("برند", "Brand")}</span>
            <select className="gs-select" value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)}>
              <option value="">{t("همه برندها", "All")}</option>
              {allBrands.map((b) => (
                <option key={b.slug} value={b.slug}>{b.name}</option>
              ))}
            </select>
          </div>

          <div className="gs-filter-field">
            <span className="gs-filter-label">{t("ریجن", "Region")}</span>
            <select className="gs-select" value={regionFilter} onChange={(e) => setRegionFilter(e.target.value)}>
              <option value="">{t("همه ریجن‌ها", "All Regions")}</option>
              {allRegions.map((r) => (
                <option key={r} value={r}>{regionLabel(r, locale)}</option>
              ))}
            </select>
          </div>

          <div className="gs-filter-field">
            <span className="gs-filter-label">
              <span>{t("بازه قیمت (تومان)", "Price (Toman)")}</span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  style={{ border: "none", background: "none", color: "#FF443B", fontWeight: 800, fontSize: "0.74rem", cursor: "pointer", padding: 0 }}
                >
                  {t("پاک کردن", "Clear")}
                </button>
              )}
            </span>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.4rem" }}>
              <input
                className="gs-input"
                inputMode="numeric"
                value={minToman}
                onChange={(e) => setMinToman(e.target.value.replace(/[^\d]/g, ""))}
                placeholder={t("از", "Min")}
              />
              <input
                className="gs-input"
                inputMode="numeric"
                value={maxToman}
                onChange={(e) => setMaxToman(e.target.value.replace(/[^\d]/g, ""))}
                placeholder={t("تا", "Max")}
              />
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", height: "41px" }}>
            <span className="gs-badge" data-tone="violet">
              {t(`${filteredGroups.length} محصول`, `${filteredGroups.length} Cards`)}
            </span>
          </div>
        </section>

        {/* Product Cards Grid */}
        {loading ? (
          <div className="gs-store-grid">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="gs-product-card" style={{ height: "330px", opacity: 0.55 }} />
            ))}
          </div>
        ) : filteredGroups.length === 0 ? (
          <SpotlightCard>
            <h3 style={{ margin: "0 0 0.45rem" }}>
              {hasActiveFilters
                ? t("محصولی با این فیلتر پیدا نشد", "No gift cards match your filters")
                : t("محصولات به‌زودی در فروشگاه منتشر می‌شوند", "Catalog products are coming soon")}
            </h3>
            <p style={{ margin: "0 0 1rem", color: "var(--gs-muted)", fontSize: "0.9rem" }}>
              {hasActiveFilters
                ? t("فیلترها را پاک کنید تا همه گیفت‌کارت‌های موجود نمایش داده شوند.", "Clear filters to explore all available gift cards.")
                : t("به‌زودی جدیدترین گیفت‌کارت‌های اورجینال در دسترس قرار می‌گیرند.", "Fresh authentic gift cards will appear here shortly.")}
            </p>
            {hasActiveFilters && (
              <button type="button" className="gs-btn gs-btn-primary" onClick={resetFilters}>
                {t("نمایش همه محصولات", "Show All Products")}
              </button>
            )}
          </SpotlightCard>
        ) : (
          <section className="gs-store-grid">
            {filteredGroups.map((group) => {
              const active = getSelectedVariant(group);
              return (
                <article key={group.productSlug} className="gs-product-card">
                  <Link href={`/products/${group.productSlug}`} style={{ display: "block" }}>
                    <MiniGiftCardHeader
                      brandSlug={group.brand.slug}
                      brandName={group.brand.name}
                      regionCode={active.regionCode}
                      faceValue={active.faceValue}
                      faceCurrency={active.faceCurrency}
                      discountPercent={active.discountPercent}
                    />
                  </Link>

                  <div className="gs-product-body">
                    <div>
                      <Link href={`/products/${group.productSlug}`}>
                        <h3 style={{ margin: "0 0 0.4rem", fontSize: "1.05rem", fontWeight: 800 }}>
                          {group.productName}
                        </h3>
                      </Link>
                      <span className="gs-avail-pill">
                        <span className="gs-avail-dot" />
                        <span>{t("موجود · تحویل آنی", "Available · Instant")}</span>
                      </span>
                    </div>

                    <div className="gs-denom-row" role="group" aria-label={t("انتخاب مبلغ", "Select denomination")}>
                      {group.variants.slice(0, 6).map((v) => (
                        <button
                          key={v.variantId}
                          type="button"
                          className="gs-denom-pill"
                          data-active={v.variantId === active.variantId}
                          onClick={() => setSelectedByProduct((prev) => ({ ...prev, [group.productSlug]: v.variantId }))}
                        >
                          {variantChipLabel(v)}
                        </button>
                      ))}
                    </div>

                    <div className="gs-price-row">
                      <div>
                        {active.onSale && (
                          <div className="gs-price-old">{formatTomanFromRial(active.originalPriceRial, locale)}</div>
                        )}
                        <div className="gs-price-now">{formatTomanFromRial(active.priceRial, locale)}</div>
                      </div>

                      <button
                        type="button"
                        className="gs-btn gs-btn-buy"
                        onClick={() => addToCart(active.variantId, true)}
                      >
                        {t("خرید", "Buy")}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}

        {/* How It Works — 3 Simple Steps */}
        <section id="how-it-works" style={{ marginBlockStart: "3.5rem" }}>
          <div style={{ textAlign: "center", marginBlockEnd: "1.75rem" }}>
            <h2 style={{ margin: "0 0 0.4rem", fontSize: "1.6rem", fontWeight: 900 }}>
              {t("خرید گیفت‌کارت در ۳ قدم ساده", "Get Your Gift Card in 3 Simple Steps")}
            </h2>
            <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.94rem" }}>
              {t("سریع، مطمئن و بدون نیاز به کارت بانکی بین‌المللی", "Fast, secure, and delivered directly to your account vault")}
            </p>
          </div>

          <div className="gs-bento">
            <SpotlightCard className="gs-span-4">
              <div style={{ width: "42px", height: "42px", borderRadius: "13px", background: "var(--gs-primary-soft)", color: "var(--gs-primary)", display: "grid", placeItems: "center", marginBlockEnd: "0.9rem" }}>
                <CheckCircleIcon size={21} />
              </div>
              <h3 style={{ margin: "0 0 0.4rem", fontSize: "1.05rem" }}>{t("۱. انتخاب برند و مبلغ", "1. Pick Brand & Amount")}</h3>
              <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.87rem", lineHeight: 1.7 }}>
                {t("برند، ریجن و مبلغ دلخواه گیفت‌کارت را انتخاب کرده و به سبد خرید اضافه کنید.", "Choose your favorite gaming or digital brand, region, and denomination.")}
              </p>
            </SpotlightCard>

            <SpotlightCard className="gs-span-4">
              <div style={{ width: "42px", height: "42px", borderRadius: "13px", background: "var(--gs-secondary-soft)", color: "var(--gs-secondary)", display: "grid", placeItems: "center", marginBlockEnd: "0.9rem" }}>
                <ShieldIcon size={21} />
              </div>
              <h3 style={{ margin: "0 0 0.4rem", fontSize: "1.05rem" }}>{t("۲. پرداخت امن تومانی", "2. Fast Secure Payment")}</h3>
              <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.87rem", lineHeight: 1.7 }}>
                {t("با کلیه کارت‌های عضو شتاب یا موجودی کیف پول، سفارش خود را در چند ثانیه تسویه کنید.", "Pay securely via local bank gateway or your instant wallet balance.")}
              </p>
            </SpotlightCard>

            <SpotlightCard className="gs-span-4">
              <div style={{ width: "42px", height: "42px", borderRadius: "13px", background: "rgba(16, 185, 129, 0.14)", color: "#10B981", display: "grid", placeItems: "center", marginBlockEnd: "0.9rem" }}>
                <KeyIcon size={21} />
              </div>
              <h3 style={{ margin: "0 0 0.4rem", fontSize: "1.05rem" }}>{t("۳. تحویل آنی کد در پنل", "3. Instant Code Reveal")}</h3>
              <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.87rem", lineHeight: 1.7 }}>
                {t("بلافاصله پس از پرداخت، کد اورجینال شما در بخش «سفارش‌های من» قابل مشاهده و کپی است.", "Reveal and copy your authentic code immediately inside your private vault.")}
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
