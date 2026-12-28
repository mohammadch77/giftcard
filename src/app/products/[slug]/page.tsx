"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  SplitBrandCardTop,
  formatFaceValue,
  getBrandTheme,
  regionLabel,
} from "@/ui/components/BrandVisuals";
import { CartDrawer } from "@/ui/components/CartDrawer";
import type { CartQuoteView } from "@/ui/components/CartDrawer";
import { CartIcon, CheckCircleIcon, KeyIcon, ShieldIcon, ZapIcon } from "@/ui/components/Icons";
import { formatTomanFromRial, useLocale } from "@/ui/components/LocaleProvider";
import { SpotlightCard, StoreFooter, TopNav } from "@/ui/components/Primitives";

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
    attrs: Record<string, string | number | boolean>;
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
  const [infoTab, setInfoTab] = useState<"redeem" | "rules" | "faq">("redeem");

  // Required 4 fields for Virtual Visa Trial Cards (matching Verifex specs)
  const [firstNameLatin, setFirstNameLatin] = useState("");
  const [lastNameLatin, setLastNameLatin] = useState("");
  const [dobMiladi, setDobMiladi] = useState("");
  const [telegramId, setTelegramId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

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

  const isTrialCard = useMemo(() => {
    if (!data) return false;
    return data.product.productType === "DIGITAL_SERVICE" || data.product.category.slug === "trial-accounts";
  }, [data]);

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

  const handleAddToCart = (variantId: string) => {
    setFormError(null);
    if (isTrialCard) {
      if (!/^[A-Za-z][A-Za-z\s-]{1,40}$/.test(firstNameLatin.trim())) {
        setFormError(t("لطفاً نام را فقط با حروف لاتین وارد کنید (مثلاً Mostafa).", "Enter first name in Latin letters."));
        return;
      }
      if (!/^[A-Za-z][A-Za-z\s-]{1,40}$/.test(lastNameLatin.trim())) {
        setFormError(t("لطفاً نام خانوادگی را فقط با حروف لاتین وارد کنید (مثلاً Javadi).", "Enter last name in Latin letters."));
        return;
      }
      if (!/^\d{4}\/\d{2}\/\d{2}$/.test(dobMiladi.trim())) {
        setFormError(t("فرمت تاریخ تولد میلادی باید YYYY/MM/DD باشد (مثلاً 1998/02/09).", "DOB format must be YYYY/MM/DD (e.g. 1998/02/09)."));
        return;
      }
      if (!/^@?[A-Za-z0-9_]{4,32}$/.test(telegramId.trim())) {
        setFormError(t("آیدی تلگرام معتبر وارد کنید (مثلاً @username).", "Enter a valid Telegram username."));
        return;
      }
    }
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

  const brandTheme = data ? getBrandTheme(data.product.brand.slug) : null;
  const heroArt = isTrialCard ? "/images/hero/visa-trial.jpg" : brandTheme?.heroImage;

  return (
    <>
      <TopNav active="store" cartCount={cartCount} onCartClick={() => setCartOpen(true)} />

      <div className="gs-container">
        <div style={{ marginBlockEnd: "1.25rem", fontSize: "0.84rem", color: "var(--gs-muted)", display: "flex", gap: "0.5rem", alignItems: "center" }}>
          <Link href="/" style={{ fontWeight: 600, color: "var(--gs-text)" }}>{t("خانه", "Home")}</Link>
          <span>/</span>
          <span>{data?.product.category.name ?? t("فروشگاه", "Catalog")}</span>
          {data && (
            <>
              <span>/</span>
              <span>{data.product.name}</span>
            </>
          )}
        </div>

        {loading ? (
          <div className="gs-card">{t("در حال بارگذاری مشخصات محصول...", "Loading product details...")}</div>
        ) : !data || !activeVariant ? (
          <SpotlightCard>
            <h2 style={{ margin: "0 0 0.5rem" }}>{t("محصول مورد نظر پیدا نشد", "Product not found")}</h2>
            <Link href="/" className="gs-btn gs-btn-primary">{t("بازگشت به صفحه اصلی", "Return Home")}</Link>
          </SpotlightCard>
        ) : (
          <>
            <section className="gs-hero-stage" style={{ gridTemplateColumns: "minmax(0, 0.95fr) minmax(0, 1.15fr)", alignItems: "start" }}>
              {/* Visual Column */}
              <div style={{ display: "grid", gap: "1rem" }}>
                {heroArt ? (
                  <div className="gs-hero-media-wrap">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={heroArt} alt={data.product.name} className="gs-hero-media" />
                  </div>
                ) : (
                  <div style={{ padding: "1.5rem", borderRadius: "24px", background: "var(--gs-card-glass)", border: "1px solid var(--gs-specular)" }}>
                    <SplitBrandCardTop
                      brandSlug={data.product.brand.slug}
                      brandName={data.product.brand.name}
                      discountPercent={activeVariant.discountPercent}
                      cornerLabel={activeVariant.regionCode}
                      isTrialCard={isTrialCard}
                    />
                  </div>
                )}

                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "0.6rem" }}>
                  <div className="gs-card" style={{ padding: "0.8rem", textAlign: "center", fontSize: "0.78rem", color: "var(--gs-muted)" }}>
                    <div style={{ color: "var(--gs-text)", marginBlockEnd: "0.25rem" }}><ZapIcon size={16} /></div>
                    {isTrialCard ? t("تحویل ۱ تا ۵ ساعت", "1–5h Issuance") : t("تحویل آنی کد", "Instant Code")}
                  </div>
                  <div className="gs-card" style={{ padding: "0.8rem", textAlign: "center", fontSize: "0.78rem", color: "var(--gs-muted)" }}>
                    <div style={{ color: "var(--gs-text)", marginBlockEnd: "0.25rem" }}><ShieldIcon size={16} /></div>
                    {t("ضمانت ۱۰۰٪ اصالت", "100% Authentic")}
                  </div>
                  <div className="gs-card" style={{ padding: "0.8rem", textAlign: "center", fontSize: "0.78rem", color: "var(--gs-muted)" }}>
                    <div style={{ color: "var(--gs-text)", marginBlockEnd: "0.25rem" }}><KeyIcon size={16} /></div>
                    {t("تحویل امن در پنل", "Vault Delivery")}
                  </div>
                </div>
              </div>

              {/* Configurator Column */}
              <div style={{ display: "grid", gap: "1.15rem" }}>
                <div>
                  <span className="gs-avail-pill" data-kind={isTrialCard ? "manual" : "instant"} style={{ marginBlockEnd: "0.6rem" }}>
                    <span className="gs-avail-dot" />
                    <span>
                      {isTrialCard
                        ? t("ویزا پیش‌پرداخت آمریکا · تحویل ۱ تا ۵ ساعت کاری", "US Prepaid Visa · 1–5h Delivery")
                        : t("موجود · تحویل آنی دیجیتال", "Available · Instant Digital")}
                    </span>
                  </span>

                  <h1 className="gs-hero-title" style={{ fontSize: "clamp(1.55rem, 2.7vw, 2.2rem)", marginBlockEnd: "0.45rem" }}>
                    {data.product.name}
                  </h1>

                  {data.product.description && (
                    <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.9rem", lineHeight: 1.75 }}>
                      {data.product.description}
                    </p>
                  )}
                </div>

                {isTrialCard ? (
                  /* Pattern B: Virtual Visa Trial Card 4-Field Form */
                  <div style={{ display: "grid", gap: "0.85rem", padding: "1.15rem", borderRadius: "20px", background: "var(--gs-card)", border: "1px solid var(--gs-border)" }}>
                    <div style={{ fontWeight: 700, fontSize: "0.92rem" }}>
                      {t("مشخصات صدور کارت پرداخت تریال (الزامی)", "Required Cardholder Details")}
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.7rem" }}>
                      <label style={{ fontSize: "0.8rem", color: "var(--gs-muted)", display: "grid", gap: "0.3rem" }}>
                        <span>{t("نام (به لاتین) *", "First Name (Latin) *")}</span>
                        <input
                          className="gs-input"
                          dir="ltr"
                          value={firstNameLatin}
                          onChange={(e) => setFirstNameLatin(e.target.value)}
                          placeholder="Mostafa"
                        />
                      </label>
                      <label style={{ fontSize: "0.8rem", color: "var(--gs-muted)", display: "grid", gap: "0.3rem" }}>
                        <span>{t("نام خانوادگی (به لاتین) *", "Last Name (Latin) *")}</span>
                        <input
                          className="gs-input"
                          dir="ltr"
                          value={lastNameLatin}
                          onChange={(e) => setLastNameLatin(e.target.value)}
                          placeholder="Javadi"
                        />
                      </label>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.7rem" }}>
                      <label style={{ fontSize: "0.8rem", color: "var(--gs-muted)", display: "grid", gap: "0.3rem" }}>
                        <span>{t("تاریخ تولد میلادی (DOB) *", "Date of Birth (YYYY/MM/DD) *")}</span>
                        <input
                          className="gs-input"
                          dir="ltr"
                          value={dobMiladi}
                          onChange={(e) => setDobMiladi(e.target.value)}
                          placeholder="1998/02/09"
                        />
                      </label>
                      <label style={{ fontSize: "0.8rem", color: "var(--gs-muted)", display: "grid", gap: "0.3rem" }}>
                        <span>{t("آیدی تلگرام *", "Telegram ID *")}</span>
                        <input
                          className="gs-input"
                          dir="ltr"
                          value={telegramId}
                          onChange={(e) => setTelegramId(e.target.value)}
                          placeholder="@username"
                        />
                      </label>
                    </div>

                    {formError && (
                      <div style={{ padding: "0.65rem 0.85rem", borderRadius: "10px", background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.28)", color: "#DC2626", fontSize: "0.82rem" }}>
                        {formError}
                      </div>
                    )}

                    <div style={{ padding: "0.75rem 0.9rem", borderRadius: "12px", background: "rgba(217, 119, 6, 0.08)", border: "1px solid rgba(217, 119, 6, 0.25)", fontSize: "0.8rem", color: "var(--gs-text)", lineHeight: 1.7 }}>
                      {t(
                        "نکته مهم: این کارت ویزای مجازی آمریکا غیرقابل شارژ مجدد و صرفاً برای فعال‌سازی دوره تریال است. هنگام ثبت کارت از IP ثابت آمریکا و اکانت تازه استفاده کنید و قبل از پایان تریال تمدید خودکار را لغو نمایید.",
                        "Important: Non-reloadable US prepaid Visa for trial verification only. Use a clean static US IP and a fresh account, and cancel auto-renewal before trial end.",
                      )}
                    </div>
                  </div>
                ) : (
                  /* Pattern A: Gift Card Region & Denomination Configurator */
                  <>
                    {regions.length > 1 && (
                      <div>
                        <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--gs-muted)", marginBlockEnd: "0.45rem" }}>
                          {t("انتخاب کشور / ریجن", "Select Country / Region")}
                        </div>
                        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                          {regions.map((r) => (
                            <button
                              key={r}
                              type="button"
                              className={`gs-btn ${regionFilter.toUpperCase() === r ? "gs-btn-primary" : ""}`}
                              style={{ borderRadius: "999px", padding: "0.42rem 0.95rem", fontSize: "0.82rem" }}
                              onClick={() => setRegionFilter(r)}
                            >
                              {regionLabel(r, locale)}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div>
                      <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--gs-muted)", marginBlockEnd: "0.45rem" }}>
                        {t("انتخاب مبلغ / پکیج", "Select Denomination")}
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: "0.55rem" }}>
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
                                padding: "0.75rem 0.9rem",
                                borderRadius: "14px",
                                border: isSel ? "2px solid var(--gs-text)" : "1px solid var(--gs-border)",
                                background: "var(--gs-card)",
                                color: "var(--gs-text)",
                                cursor: "pointer",
                                boxShadow: isSel ? "var(--gs-shadow-pill)" : "none",
                                transition: "all 0.14s ease",
                              }}
                            >
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: 800, fontSize: "0.98rem" }}>
                                <span dir="ltr">{face}</span>
                                {v.discountPercent > 0 && (
                                  <span dir="ltr" style={{ fontSize: "0.72rem", color: "var(--gs-success)", fontWeight: 700 }}>
                                    -{v.discountPercent}%
                                  </span>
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
                  </>
                )}

                {/* Summary & Buy CTA */}
                <div
                  style={{
                    padding: "1.1rem 1.25rem",
                    borderRadius: "20px",
                    background: "var(--gs-card)",
                    border: "1px solid var(--gs-border)",
                    boxShadow: "var(--gs-shadow-card)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: "1rem",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "0.76rem", color: "var(--gs-muted)" }}>{t("مبلغ قابل پرداخت", "Total Price")}</div>
                    {activeVariant.onSale && (
                      <div className="gs-price-old">{formatTomanFromRial(activeVariant.originalPriceRial, locale)}</div>
                    )}
                    <div className="gs-price-now" style={{ fontSize: "1.35rem" }}>
                      {formatTomanFromRial(activeVariant.priceRial, locale)}
                    </div>
                  </div>

                  <button
                    type="button"
                    className="gs-btn gs-btn-buy"
                    style={{ padding: "0.82rem 1.85rem", fontSize: "0.94rem" }}
                    onClick={() => handleAddToCart(activeVariant.variantId)}
                  >
                    <CartIcon size={17} />
                    <span>{t("افزودن به سبد خرید", "Add to Cart")}</span>
                  </button>
                </div>
              </div>
            </section>

            {/* Clean Tabbed Info Area */}
            <section style={{ marginBlockStart: "2rem" }}>
              <div style={{ display: "flex", gap: "0.5rem", marginBlockEnd: "1rem", flexWrap: "wrap" }}>
                {[
                  { id: "redeem", fa: isTrialCard ? "مشخصات کارت تحویلی" : "راهنمای فعال‌سازی (Redeem)", en: isTrialCard ? "Delivered Card Specs" : "Redeem Guide" },
                  { id: "rules", fa: "نکات مهم پیش از خرید", en: "Important Rules" },
                  { id: "faq", fa: "سوالات متداول", en: "FAQ" },
                ].map((tb) => (
                  <button
                    key={tb.id}
                    type="button"
                    className={`gs-btn ${infoTab === tb.id ? "gs-btn-primary" : ""}`}
                    style={{ borderRadius: "999px", padding: "0.45rem 1rem", fontSize: "0.84rem" }}
                    onClick={() => setInfoTab(tb.id as typeof infoTab)}
                  >
                    {t(tb.fa, tb.en)}
                  </button>
                ))}
              </div>

              <SpotlightCard>
                {infoTab === "redeem" && (
                  <div style={{ display: "grid", gap: "0.6rem", fontSize: "0.88rem", color: "var(--gs-muted)", lineHeight: 1.85 }}>
                    {isTrialCard ? (
                      <>
                        <div style={{ color: "var(--gs-text)", fontWeight: 700 }}>{t("اقلامی که در پنل کاربری تحویل می‌گیرید:", "What you receive inside your Account Vault:")}</div>
                        <div>• {t("شماره ۱۶ رقمی ویزا کارت مجازی آمریکا + تاریخ انقضا (۱ تا ۷ ماه) + کد CVV", "16-digit US virtual Visa number, expiration date (1–7 months), and CVV")}</div>
                        <div>• {t("آدرس بیلینگ استاندارد آمریکا (US Billing Address) هماهنگ با کارت", "Matching US Billing Address")}</div>
                        <div>• {t("موجودی اولیه برای عبور از بررسی Authorization Hold سرویس هدف (نیازی به پسورد اکانت شما نیست)", "Pre-funded authorization balance (~$1 hold verification); no account password required")}</div>
                      </>
                    ) : (
                      <>
                        <div style={{ color: "var(--gs-text)", fontWeight: 700 }}>{t("مراحل فعال‌سازی کد:", "How to redeem your digital code:")}</div>
                        <div>۱. {t("پس از پرداخت، به بخش «حساب کاربری ← سفارش‌ها و کدهای من» بروید و کد را کپی کنید.", "Go to Account → Orders & Codes and copy your revealed code.")}</div>
                        <div>۲. {t(`وارد اکانت رسمی ${data.product.brand.name} خود (با ریجن هماهنگ ${regionLabel(activeVariant.regionCode, "fa")}) شوید.`, `Sign in to your ${data.product.brand.name} account matching region ${regionLabel(activeVariant.regionCode, "en")}.`)}</div>
                        <div>۳. {t("در بخش Redeem Code کد دریافتی را وارد کنید تا اعتبار بلافاصله به حسابتان اضافه شود.", "Paste your code under Redeem to credit your balance immediately.")}</div>
                      </>
                    )}
                  </div>
                )}

                {infoTab === "rules" && (
                  <div style={{ display: "flex", alignItems: "flex-start", gap: "0.65rem", fontSize: "0.88rem", color: "var(--gs-muted)", lineHeight: 1.85 }}>
                    <CheckCircleIcon size={18} />
                    <div>
                      {isTrialCard
                        ? t(
                            "کارت‌های پرداخت تریال اختصاصی هر سرویس صادر می‌شوند، غیرقابل شارژ مجدد هستند و برای پرداخت اشتراک ماهانه پس از پایان دوره تریال کاربرد ندارند. استفاده از IP ثابت آمریکا و اکانت بدون سابقه تریال الزامی است.",
                            "Trial cards are issued per platform, non-reloadable, and strictly for trial activation. Clean static US IP and an eligible fresh account are required.",
                          )
                        : t(
                            `لطفاً پیش از خرید از تطابق ریجن اکانت خود با ریجن گیفت‌کارت (${regionLabel(activeVariant.regionCode, "fa")}) اطمینان حاصل کنید. کدهای تحویل‌شده و نمایش‌داده‌شده مطابق قوانین محصولات دیجیتال امکان ابطال خودکار ندارند.`,
                            `Ensure your account region matches ${regionLabel(activeVariant.regionCode, "en")} before purchasing.`,
                          )}
                    </div>
                  </div>
                )}

                {infoTab === "faq" && (
                  <div style={{ display: "grid", gap: "0.8rem", fontSize: "0.88rem", color: "var(--gs-muted)", lineHeight: 1.8 }}>
                    <div>
                      <strong style={{ color: "var(--gs-text)", display: "block" }}>{t("تحویل چقدر زمان می‌برد؟", "How fast is delivery?")}</strong>
                      {isTrialCard
                        ? t("صدور و تحویل کارت‌های پرداخت تریال بین ۱ تا ۵ ساعت کاری در پنل کاربری انجام می‌شود.", "Trial cards are issued within 1–5 working hours into your private account vault.")
                        : t("کدهای گیفت‌کارت بلافاصله پس از تایید پرداخت در پنل کاربری شما آزاد می‌شوند.", "Gift card codes unlock instantly inside your Account Vault once payment confirms.")}
                    </div>
                    <div>
                      <strong style={{ color: "var(--gs-text)", display: "block" }}>{t("آیا نیاز به ارسال رمز عبور اکانت من است؟", "Do I need to share my account password?")}</strong>
                      {t("خیر — هیچ‌گونه رمز عبوری از شما دریافت نمی‌شود و کد یا اطلاعات کارت را خودتان مستقیماً وارد می‌کنید.", "No — we never ask for your account credentials.")}
                    </div>
                  </div>
                )}
              </SpotlightCard>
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
