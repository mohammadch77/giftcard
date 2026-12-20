"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Interactive3DGiftCard,
  formatFaceValue,
  regionLabel,
} from "@/ui/components/BrandVisuals";
import { CartDrawer } from "@/ui/components/CartDrawer";
import type { CartQuoteView } from "@/ui/components/CartDrawer";
import { CartIcon, CheckCircleIcon, KeyIcon, ShieldIcon, ZapIcon } from "@/ui/components/Icons";
import { formatTomanFromRial, useLocale } from "@/ui/components/LocaleProvider";
import { SpotlightCard, StatusBadge, StoreFooter, TopNav } from "@/ui/components/Primitives";

interface ProductDetailPayload {
  product: {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    productType: string;
    brand: { slug: string; name: string };
    category: { slug: string; name: string };
  };
  variants: {
    variantId: string;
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
  }[];
}

export default function ProductDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { locale, t } = useLocale();
  const [data, setData] = useState<ProductDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [regionFilter, setRegionFilter] = useState<string>("");
  const [selectedVariantId, setSelectedVariantId] = useState<string>("");

  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [quote, setQuote] = useState<CartQuoteView | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"GATEWAY" | "WALLET">("GATEWAY");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/catalog/product/${encodeURIComponent(slug)}`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: ProductDetailPayload | null) => {
        if (!active) return;
        setData(d);
        if (d?.variants?.[0]) {
          setSelectedVariantId(d.variants[0].variantId);
          setRegionFilter(d.variants[0].regionCode ?? "");
        }
      })
      .catch(() => {
        if (active) setData(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const regions = useMemo(() => {
    if (!data) return [];
    const set = new Set<string>();
    for (const v of data.variants) if (v.regionCode) set.add(v.regionCode.toUpperCase());
    return Array.from(set);
  }, [data]);

  const visibleVariants = useMemo(() => {
    if (!data) return [];
    if (!regionFilter) return data.variants;
    return data.variants.filter((v) => (v.regionCode ?? "").toUpperCase() === regionFilter.toUpperCase());
  }, [data, regionFilter]);

  const activeVariant = useMemo(() => {
    if (!data) return null;
    return (
      visibleVariants.find((v) => v.variantId === selectedVariantId) ??
      visibleVariants[0] ??
      data.variants[0] ??
      null
    );
  }, [data, visibleVariants, selectedVariantId]);

  const cartLines = useMemo(
    () => Object.entries(cart).filter(([, q]) => q > 0).map(([variantId, quantity]) => ({ variantId, quantity })),
    [cart],
  );
  const cartCount = useMemo(() => cartLines.reduce((s, l) => s + l.quantity, 0), [cartLines]);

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
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback(out?.error?.message ?? t("لطفاً ابتدا وارد حساب کاربری خود شوید.", "Please sign in first to complete checkout."));
        return;
      }
      setCart({});
      setQuote(null);
      setFeedback(t(`سفارش ${out.order?.number ?? ""} ثبت شد.`, `Order ${out.order?.number ?? ""} created.`));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <TopNav active="store" cartCount={cartCount} onCartClick={() => setCartOpen(true)} />

      <div className="gs-container">
        <div style={{ marginBlockEnd: "1.25rem", fontSize: "0.86rem", color: "var(--gs-muted)" }}>
          <Link href="/" style={{ color: "var(--gs-secondary)", fontWeight: 700 }}>
            {t("← بازگشت به فروشگاه", "← Back to Store")}
          </Link>
        </div>

        {loading ? (
          <div className="gs-card">{t("در حال بارگذاری مشخصات گیفت‌کارت...", "Loading gift card details...")}</div>
        ) : !data || !activeVariant ? (
          <SpotlightCard>
            <h2 style={{ margin: "0 0 0.5rem" }}>{t("محصول مورد نظر پیدا نشد", "Product not found")}</h2>
            <Link href="/" className="gs-btn gs-btn-primary">{t("بازگشت به صفحه اصلی", "Return Home")}</Link>
          </SpotlightCard>
        ) : (
          <>
            <section className="gs-hero-stage" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.15fr)" }}>
              <div className="gs-hero-capsule">
                <Interactive3DGiftCard
                  brandSlug={data.product.brand.slug}
                  brandName={data.product.brand.name}
                  regionCode={activeVariant.regionCode}
                  faceValue={activeVariant.faceValue}
                  faceCurrency={activeVariant.faceCurrency}
                  discountPercent={activeVariant.discountPercent}
                  showStack
                />
              </div>

              <div style={{ display: "grid", gap: "1.1rem" }}>
                <div>
                  <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBlockEnd: "0.6rem" }}>
                    <StatusBadge tone="violet">{data.product.brand.name}</StatusBadge>
                    <span className="gs-avail-pill">
                      <span className="gs-avail-dot" />
                      <span>{t("موجود · تحویل آنی", "In Stock · Instant")}</span>
                    </span>
                  </div>
                  <h1 className="gs-hero-title" style={{ fontSize: "clamp(1.6rem, 3vw, 2.35rem)" }}>
                    {data.product.name}
                  </h1>
                  {data.product.description && (
                    <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.93rem", lineHeight: 1.75 }}>
                      {data.product.description}
                    </p>
                  )}
                </div>

                {regions.length > 1 && (
                  <div>
                    <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--gs-muted)", marginBlockEnd: "0.45rem" }}>
                      {t("۱. انتخاب ریجن", "1. Select Region")}
                    </div>
                    <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                      {regions.map((r) => (
                        <button
                          key={r}
                          type="button"
                          className={`gs-btn ${regionFilter.toUpperCase() === r ? "gs-btn-primary" : ""}`}
                          style={{ padding: "0.45rem 0.95rem", fontSize: "0.82rem" }}
                          onClick={() => setRegionFilter(r)}
                        >
                          {regionLabel(r, locale)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--gs-muted)", marginBlockEnd: "0.45rem" }}>
                    {t("انتخاب مبلغ گیفت‌کارت", "Select Denomination")}
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(145px, 1fr))", gap: "0.55rem" }}>
                    {visibleVariants.map((v) => {
                      const face = formatFaceValue(v.faceValue, v.faceCurrency) ?? v.name;
                      const isSel = v.variantId === activeVariant.variantId;
                      return (
                        <button
                          key={v.variantId}
                          type="button"
                          onClick={() => setSelectedVariantId(v.variantId)}
                          style={{
                            textAlign: "start",
                            padding: "0.75rem 0.85rem",
                            borderRadius: "14px",
                            border: isSel ? "2px solid var(--gs-primary)" : "1px solid var(--gs-border)",
                            background: isSel ? "var(--gs-primary-soft)" : "var(--gs-bg-elevated)",
                            color: "var(--gs-text)",
                            cursor: "pointer",
                            transition: "all 0.15s ease",
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: 900, fontSize: "1rem" }}>
                            <span>{face}</span>
                            {v.discountPercent > 0 && (
                              <span style={{ fontSize: "0.7rem", color: "#10B981", fontWeight: 800 }}>-{v.discountPercent}%</span>
                            )}
                          </div>
                          <div style={{ fontSize: "0.78rem", color: "var(--gs-muted)", marginBlockStart: "0.25rem" }}>
                            {formatTomanFromRial(v.priceRial, locale)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  style={{
                    padding: "1rem 1.2rem",
                    borderRadius: "16px",
                    background: "var(--gs-bg-elevated)",
                    border: "1px solid var(--gs-border)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: "1rem",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "0.78rem", color: "var(--gs-muted)" }}>{t("قیمت نهایی", "Final Price")}</div>
                    {activeVariant.onSale && (
                      <div className="gs-price-old">{formatTomanFromRial(activeVariant.originalPriceRial, locale)}</div>
                    )}
                    <div className="gs-price-now" style={{ fontSize: "1.4rem" }}>
                      {formatTomanFromRial(activeVariant.priceRial, locale)}
                    </div>
                  </div>

                  <button
                    type="button"
                    className="gs-btn gs-btn-buy"
                    style={{ padding: "0.85rem 1.9rem", fontSize: "0.96rem" }}
                    onClick={() => addToCart(activeVariant.variantId)}
                  >
                    <CartIcon size={18} />
                    <span>{t("خرید و افزودن به سبد", "Buy Now")}</span>
                  </button>
                </div>
              </div>
            </section>

            {/* Guarantees & Redeem Guide */}
            <section className="gs-bento" style={{ marginBlockStart: "2rem" }}>
              <SpotlightCard className="gs-span-4">
                <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", fontWeight: 800, marginBlockEnd: "0.45rem" }}>
                  <ZapIcon size={18} />
                  <span>{t("تحویل آنی پس از پرداخت", "Instant Digital Delivery")}</span>
                </div>
                <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.86rem", lineHeight: 1.7 }}>
                  {t("کد گیفت‌کارت بلافاصله پس از تسویه، به‌صورت اختصاصی داخل پنل کاربری شما آزاد می‌شود.", "Your code unlocks immediately inside your Account Vault right after checkout.")}
                </p>
              </SpotlightCard>

              <SpotlightCard className="gs-span-4">
                <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", fontWeight: 800, marginBlockEnd: "0.45rem" }}>
                  <ShieldIcon size={18} />
                  <span>{t("ضمانت ۱۰۰٪ اصالت کد", "100% Authentic Codes")}</span>
                </div>
                <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.86rem", lineHeight: 1.7 }}>
                  {t("تمامی کدها از منابع رسمی و معتبر تأمین شده و قبل از تحویل به‌صورت رمزنگاری‌شده نگهداری می‌شوند.", "All codes are sourced officially and stored encrypted until revealed exclusively to you.")}
                </p>
              </SpotlightCard>

              <SpotlightCard className="gs-span-4">
                <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", fontWeight: 800, marginBlockEnd: "0.45rem" }}>
                  <KeyIcon size={18} />
                  <span>{t("نحوه فعال‌سازی (Redeem)", "How to Redeem")}</span>
                </div>
                <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.86rem", lineHeight: 1.7 }}>
                  {t("در اکانت رسمی برند خود (مطابق با ریجن خریداری‌شده) وارد بخش Redeem Code شده و کد را وارد کنید.", "Sign in to the official store matching your selected region and enter your code under Redeem.")}
                </p>
              </SpotlightCard>
            </section>

            <section style={{ marginBlockStart: "1.5rem" }}>
              <div className="gs-card" style={{ display: "flex", alignItems: "center", gap: "0.65rem", fontSize: "0.86rem", color: "var(--gs-muted)" }}>
                <CheckCircleIcon size={18} />
                <span>
                  {t(
                    `توجه: لطفاً هنگام خرید، به تطابق ریجن اکانت خود با ریجن گیفت‌کارت (${regionLabel(activeVariant.regionCode, "fa")}) دقت کنید.`,
                    `Note: Please make sure your account region matches the selected card region (${regionLabel(activeVariant.regionCode, "en")}).`,
                  )}
                </span>
              </div>
            </section>
          </>
        )}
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
