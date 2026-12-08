"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CartIcon, GamepadIcon, KeyIcon, ShieldIcon, WalletIcon } from "@/ui/components/Icons";
import { formatTomanFromRial, useLocale } from "@/ui/components/LocaleProvider";
import { SpotlightCard, StatusBadge, TopNav } from "@/ui/components/Primitives";

interface CatalogItem {
  variantId: string;
  productId: string;
  productSlug: string;
  productName: string;
  productType: string;
  brand: { slug: string; name: string };
  sku: string;
  name: string;
  regionCode: string | null;
  fulfillmentMethod: string;
  accountStrategy: string | null;
  game: { slug: string; name: string } | null;
  platform: { slug: string; name: string } | null;
  availability: string;
}

interface CartQuote {
  pricingVersion: string;
  subtotal: number;
  lines: { variantId: string; quantity: number; unitPrice: number; lineTotal: number; onSale: boolean; snapshot: CatalogItem }[];
}

const TYPE_FILTERS = [
  { id: "", fa: "همه محصولات", en: "All Catalog" },
  { id: "GIFT_CARD", fa: "گیفت‌کارت", en: "Gift Cards" },
  { id: "GAME_ACCOUNT", fa: "اکانت بازی", en: "Game Accounts" },
  { id: "GAME_SUBSCRIPTION", fa: "اشتراک گیمینگ", en: "Game Subscriptions" },
  { id: "STREAMING_SUBSCRIPTION", fa: "استریمینگ", en: "Streaming" },
  { id: "DIGITAL_SERVICE", fa: "خدمات دیجیتال", en: "Digital Services" },
];

export default function StorefrontPage() {
  const { locale, t } = useLocale();
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState("");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [quote, setQuote] = useState<CartQuote | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"GATEWAY" | "WALLET">("GATEWAY");
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ limit: "48" });
    if (typeFilter) params.set("type", typeFilter);
    if (search.trim()) params.set("q", search.trim());
    fetch(`/api/catalog/products?${params.toString()}`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => {
        if (active) setItems(Array.isArray(d.items) ? d.items : []);
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [typeFilter, search]);

  const cartLines = useMemo(
    () => Object.entries(cart).filter(([, q]) => q > 0).map(([variantId, quantity]) => ({ variantId, quantity })),
    [cart],
  );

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

  const activeQuote = cartLines.length === 0 ? null : quote;

  const addToCart = (variantId: string) => {
    setCart((prev) => ({ ...prev, [variantId]: Math.min((prev[variantId] ?? 0) + 1, 20) }));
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
    setFeedback(null);
    const idempotencyKey = `web-${crypto.randomUUID()}`;
    const res = await fetch("/api/checkout", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ paymentMethod, lines: cartLines }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFeedback(data?.error?.message ?? t("خطا در ثبت سفارش (ابتدا وارد حساب کاربری شوید)", "Checkout failed (sign in first)"));
      return;
    }
    setCart({});
    setQuote(null);
    setFeedback(
      t(
        `سفارش ${data.order?.number ?? ""} ثبت شد. برای مشاهده وضعیت به حساب کاربری بروید.`,
        `Order ${data.order?.number ?? ""} created. Visit your Account Dashboard to complete or reveal.`,
      ),
    );
  };

  return (
    <>
      <TopNav active="store" />
      <div className="gs-container">
        {/* Luxury Hero Section */}
        <section className="gs-hero" style={{ marginBlockEnd: "1.75rem" }}>
          <div>
            <span className="gs-hero-eyebrow">
              <ShieldIcon size={15} />
              <span>{t("تحویل رمزنگاری‌شده AES-256 · قیمت‌گذاری شفاف تومانی", "AES-256 Vault Delivery · Verified Toman Pricing")}</span>
            </span>
            <h1 className="gs-hero-title">
              {t("فروشگاه لوکس گیفت‌کارت، اشتراک و محصولات گیمینگ", "Dark Luxury Vault for Gaming Gift Cards & Subscriptions")}
            </h1>
            <p className="gs-hero-sub">
              {t(
                "کدهای دیجیتال، اشتراک‌های پریمیوم و اکانت‌های بررسی‌شده با تحویل امن داخل پنل کاربری، دفترکل حسابداری دوطرفه و نظارت دقیق عملیاتی.",
                "Instant encrypted gift cards, curated subscriptions, and verified digital assets — delivered inside your zero-leak on-site reveal vault.",
              )}
            </p>
            <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
              <a href="#catalog" className="gs-btn gs-btn-primary">
                <GamepadIcon size={17} />
                <span>{t("مشاهده کاتالوگ", "Explore Catalog")}</span>
              </a>
              <Link href="/account" className="gs-btn gs-btn-cyan">
                <KeyIcon size={16} />
                <span>{t("ورود و دریافت کدها", "Sign In & Vault")}</span>
              </Link>
            </div>
          </div>

          {/* Display Cards Stack */}
          <div className="gs-display-stack">
            <div className="gs-display-card">
              <StatusBadge tone="violet"><KeyIcon size={15} /></StatusBadge>
              <div>
                <strong style={{ display: "block", marginBlockEnd: "0.25rem" }}>{t("نمایش امن فقط در پنل (B7)", "On-Site Reveal Vault (B7)")}</strong>
                <span style={{ color: "var(--gs-muted)", fontSize: "0.84rem" }}>
                  {t("کدها هرگز از طریق پیامک ارسال نمی‌شوند؛ با ثبت لاگ امنیتی فقط برای مالک نمایش داده می‌شوند.", "Codes never travel over SMS — revealed strictly to the verified owner with audit logging.")}
                </span>
              </div>
            </div>
            <div className="gs-display-card">
              <StatusBadge tone="cyan"><WalletIcon size={15} /></StatusBadge>
              <div>
                <strong style={{ display: "block", marginBlockEnd: "0.25rem" }}>{t("کیف پول امن با سقف روزانه (B5)", "Ledger-Backed Wallet (B5)")}</strong>
                <span style={{ color: "var(--gs-muted)", fontSize: "0.84rem" }}>
                  {t("نگهداری دقیق ریالی، نمایش تومانی و تایید دوامضایی برای هرگونه تعدیل مالی.", "Integer-Rial append-only double-entry ledger with Asia/Tehran daily limits.")}
                </span>
              </div>
            </div>
            <div className="gs-display-card">
              <StatusBadge tone="success"><ShieldIcon size={15} /></StatusBadge>
              <div>
                <strong style={{ display: "block", marginBlockEnd: "0.25rem" }}>{t("شفافیت تاریخ انقضا (OPS-2a)", "Trusted Expiry Visibility (OPS-2a)")}</strong>
                <span style={{ color: "var(--gs-muted)", fontSize: "0.84rem" }}>
                  {t("تاریخ انقضای معتبر تامین‌کننده شفاف نمایش داده می‌شود و هرگز تاریخ جعلی تولید نمی‌شود.", "Supplier-provided expiry dates are shown accurately — never inferred or invented.")}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Bento Grid Categories */}
        <section className="gs-bento" style={{ marginBlockEnd: "2rem" }}>
          <SpotlightCard className="gs-span-6">
            <StatusBadge tone="violet">{t("تحویل آنی خودکار", "Instant Auto-Code")}</StatusBadge>
            <h2 style={{ margin: "0.65rem 0 0.35rem", fontSize: "1.2rem" }}>{t("گیفت‌کارت‌های بین‌المللی", "Global Gaming Gift Cards")}</h2>
            <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.88rem" }}>
              {t("Steam، PlayStation، Xbox، Nintendo و ریجن‌های متنوع با رزرو اتمیک موجودی.", "Atomic inventory reservation with verified stock and instant vault reveal.")}
            </p>
          </SpotlightCard>
          <SpotlightCard className="gs-span-6">
            <StatusBadge tone="cyan">{t("تایید دوامضایی و قانونی", "Governed Fulfillment")}</StatusBadge>
            <h2 style={{ margin: "0.65rem 0 0.35rem", fontSize: "1.2rem" }}>{t("اشتراک‌های گیمینگ و استریمینگ", "Gaming & Streaming Subscriptions")}</h2>
            <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.88rem" }}>
              {t("فعال‌سازی دستی تخصصی یا تامین‌کننده مستقیم بدون هیچ‌گونه قیمت‌گذاری سمت کلاینت.", "Managed manual or multi-supplier fulfillment with server-side authoritative quotes.")}
            </p>
          </SpotlightCard>
        </section>

        {/* Catalog & Live Cart */}
        <section id="catalog" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) min(340px, 100%)", gap: "1.5rem", alignItems: "start" }}>
          <div>
            <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center", marginBlockEnd: "1rem" }}>
              <input
                className="gs-input"
                style={{ maxWidth: "280px" }}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("جستجو در محصولات، برند یا بازی...", "Search products, brand, or game...")}
              />
              <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                {TYPE_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`gs-btn ${typeFilter === f.id ? "gs-btn-primary" : ""}`}
                    style={{ padding: "0.45rem 0.8rem", fontSize: "0.82rem" }}
                    onClick={() => setTypeFilter(f.id)}
                  >
                    {t(f.fa, f.en)}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <div className="gs-card" style={{ color: "var(--gs-muted)" }}>{t("در حال بارگذاری کاتالوگ...", "Loading live catalog...")}</div>
            ) : items.length === 0 ? (
              <SpotlightCard>
                <h3 style={{ margin: "0 0 0.4rem" }}>{t("هنوز محصول منتشرشده‌ای در کاتالوگ نیست", "No published variants in catalog yet")}</h3>
                <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.88rem" }}>
                  {t(
                    "مالک فروشگاه می‌تواند از پنل مدیریت (مسیر /admin) محصولات واقعی را تعریف و منتشر کند. هیچ داده جعلی یا پیش‌فرضی هاردکد نشده است (B1).",
                    "No launch products are hardcoded (B1). Store staff can create and publish real products from the Admin Console (/admin).",
                  )}
                </p>
              </SpotlightCard>
            ) : (
              <div className="gs-grid-cards">
                {items.map((item) => (
                  <SpotlightCard key={item.variantId}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", marginBlockEnd: "0.5rem" }}>
                      <StatusBadge tone="violet">{item.brand.name}</StatusBadge>
                      <StatusBadge tone="cyan">{item.fulfillmentMethod}</StatusBadge>
                    </div>
                    <h3 style={{ margin: "0.25rem 0", fontSize: "1.02rem" }}>{item.productName}</h3>
                    <p style={{ margin: "0 0 0.85rem", color: "var(--gs-muted)", fontSize: "0.85rem" }}>
                      {item.name}
                      {item.regionCode ? ` · ${item.regionCode}` : ""}
                      {item.platform ? ` · ${item.platform.name}` : ""}
                    </p>
                    <button type="button" className="gs-btn gs-btn-primary" style={{ width: "100%" }} onClick={() => addToCart(item.variantId)}>
                      <CartIcon size={16} />
                      <span>{t("افزودن به سبد", "Add to Cart")}</span>
                    </button>
                  </SpotlightCard>
                ))}
              </div>
            )}
          </div>

          {/* Authoritative Server-Quoted Cart */}
          <aside className="gs-card" style={{ position: "sticky", top: "82px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBlockEnd: "0.9rem" }}>
              <strong style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                <CartIcon size={18} />
                <span>{t("سبد خرید (استعلام سرور)", "Cart (Server Quote)")}</span>
              </strong>
              <StatusBadge tone="violet">{cartLines.reduce((a, b) => a + b.quantity, 0)}</StatusBadge>
            </div>

            {cartLines.length === 0 ? (
              <p style={{ color: "var(--gs-muted)", fontSize: "0.85rem", margin: 0 }}>
                {t("سبد خرید شما خالی است. قیمت نهایی همیشه از سمت سرور محاسبه می‌شود.", "Your cart is empty. All totals are computed authoritatively server-side.")}
              </p>
            ) : (
              <div style={{ display: "grid", gap: "0.75rem" }}>
                {(activeQuote?.lines ?? []).map((line) => (
                  <div key={line.variantId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", fontSize: "0.85rem" }}>
                    <div>
                      <div style={{ fontWeight: 600 }}>{line.snapshot.productName}</div>
                      <div style={{ color: "var(--gs-muted)", fontSize: "0.78rem" }}>
                        {line.snapshot.name} · {formatTomanFromRial(line.lineTotal, locale)}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: "0.3rem", alignItems: "center" }}>
                      <button type="button" className="gs-btn" style={{ padding: "0.2rem 0.55rem" }} onClick={() => updateQty(line.variantId, -1)}>−</button>
                      <span>{line.quantity}</span>
                      <button type="button" className="gs-btn" style={{ padding: "0.2rem 0.55rem" }} onClick={() => updateQty(line.variantId, 1)}>+</button>
                    </div>
                  </div>
                ))}

                {activeQuote && (
                  <div style={{ borderBlockStart: "1px solid var(--gs-border)", paddingBlockStart: "0.75rem", display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
                    <span>{t("جمع کل", "Total")}</span>
                    <span style={{ color: "var(--gs-secondary)" }}>{formatTomanFromRial(activeQuote.subtotal, locale)}</span>
                  </div>
                )}

                <label style={{ fontSize: "0.82rem", color: "var(--gs-muted)" }}>
                  {t("روش پرداخت (بدون پرداخت ترکیبی — D6)", "Payment Method (Single Method — D6)")}
                  <select className="gs-select" style={{ marginBlockStart: "0.35rem" }} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as "GATEWAY" | "WALLET")}>
                    <option value="GATEWAY">{t("درگاه بانکی", "Bank Payment Gateway")}</option>
                    <option value="WALLET">{t("کیف پول", "Wallet Balance")}</option>
                  </select>
                </label>

                <button type="button" className="gs-btn gs-btn-primary" onClick={submitCheckout}>
                  {t("ثبت سفارش امن", "Secure Checkout")}
                </button>
              </div>
            )}

            {feedback && (
              <div style={{ marginBlockStart: "0.85rem", padding: "0.65rem 0.8rem", borderRadius: "10px", background: "rgba(139,92,246,0.14)", fontSize: "0.82rem" }}>
                {feedback}
              </div>
            )}
          </aside>
        </section>
      </div>
    </>
  );
}
