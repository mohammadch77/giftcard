"use client";

import Link from "next/link";
import { CartIcon, CloseIcon, ShieldIcon, WalletIcon } from "./Icons";
import { formatTomanFromRial, useLocale } from "./LocaleProvider";

export interface CartQuoteLineView {
  variantId: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  onSale: boolean;
  snapshot: {
    productName: string;
    name: string;
    regionCode: string | null;
    brand: { slug: string; name: string };
  };
}

export interface CartQuoteView {
  pricingVersion: string;
  subtotal: number;
  lines: CartQuoteLineView[];
}

export function CartDrawer({
  open,
  onClose,
  linesCount,
  quote,
  paymentMethod,
  onPaymentMethodChange,
  onUpdateQty,
  onCheckout,
  submitting,
  feedback,
}: {
  open: boolean;
  onClose: () => void;
  linesCount: number;
  quote: CartQuoteView | null;
  paymentMethod: "GATEWAY" | "WALLET";
  onPaymentMethodChange: (method: "GATEWAY" | "WALLET") => void;
  onUpdateQty: (variantId: string, delta: number) => void;
  onCheckout: () => void;
  submitting: boolean;
  feedback: string | null;
}) {
  const { locale, t } = useLocale();
  if (!open) return null;

  return (
    <div className="gs-drawer-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={t("سبد خرید", "Shopping Cart")}>
      <div className="gs-drawer" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingBlockEnd: "0.75rem", borderBlockEnd: "1px solid var(--gs-border)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", fontWeight: 800, fontSize: "1.05rem" }}>
            <CartIcon size={20} />
            <span>{t("سبد خرید", "Shopping Cart")}</span>
            <span className="gs-badge" data-tone="violet">{linesCount}</span>
          </div>
          <button type="button" className="gs-icon-btn" onClick={onClose} aria-label={t("بستن", "Close")}>
            <CloseIcon size={17} />
          </button>
        </div>

        {linesCount === 0 ? (
          <div style={{ flex: 1, display: "grid", placeItems: "center", textAlign: "center", paddingBlock: "2.5rem" }}>
            <div>
              <div style={{ marginInline: "auto", width: "54px", height: "54px", borderRadius: "16px", background: "var(--gs-primary-soft)", color: "var(--gs-primary)", display: "grid", placeItems: "center", marginBlockEnd: "0.9rem" }}>
                <CartIcon size={24} />
              </div>
              <div style={{ fontWeight: 700, marginBlockEnd: "0.35rem" }}>{t("سبد خرید شما خالی است", "Your cart is empty")}</div>
              <p style={{ color: "var(--gs-muted)", fontSize: "0.85rem", margin: 0 }}>
                {t("گیفت‌کارت دلخواه خود را انتخاب کنید تا بلافاصله به سبد اضافه شود.", "Pick any gift card denomination to start instant checkout.")}
              </p>
            </div>
          </div>
        ) : (
          <>
            <div style={{ display: "grid", gap: "0.8rem", flex: 1, alignContent: "start" }}>
              {(quote?.lines ?? []).map((line) => (
                <div
                  key={line.variantId}
                  style={{
                    padding: "0.85rem 1rem",
                    borderRadius: "14px",
                    background: "var(--gs-bg-elevated)",
                    border: "1px solid var(--gs-border)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "0.75rem",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>{line.snapshot.productName}</div>
                    <div style={{ color: "var(--gs-muted)", fontSize: "0.78rem", marginBlockStart: "0.18rem" }}>
                      {line.snapshot.name}
                      {line.snapshot.regionCode ? ` · ${line.snapshot.regionCode}` : ""}
                    </div>
                    <div style={{ color: "var(--gs-secondary)", fontWeight: 800, fontSize: "0.86rem", marginBlockStart: "0.35rem" }}>
                      {formatTomanFromRial(line.lineTotal, locale)}
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", flexShrink: 0 }}>
                    <button
                      type="button"
                      className="gs-btn"
                      style={{ padding: "0.25rem 0.62rem", borderRadius: "10px" }}
                      onClick={() => onUpdateQty(line.variantId, -1)}
                    >
                      −
                    </button>
                    <span style={{ minWidth: "22px", textAlign: "center", fontWeight: 700 }}>{line.quantity}</span>
                    <button
                      type="button"
                      className="gs-btn"
                      style={{ padding: "0.25rem 0.62rem", borderRadius: "10px" }}
                      onClick={() => onUpdateQty(line.variantId, 1)}
                    >
                      +
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ borderBlockStart: "1px solid var(--gs-border)", paddingBlockStart: "1rem", display: "grid", gap: "0.85rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ color: "var(--gs-muted)", fontSize: "0.9rem" }}>{t("مبلغ قابل پرداخت", "Total Amount")}</span>
                <strong style={{ fontSize: "1.2rem", color: "var(--gs-text)" }}>
                  {quote ? formatTomanFromRial(quote.subtotal, locale) : "—"}
                </strong>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
                <button
                  type="button"
                  className={`gs-btn ${paymentMethod === "GATEWAY" ? "gs-btn-primary" : ""}`}
                  style={{ borderRadius: "12px", fontSize: "0.82rem", padding: "0.55rem 0.7rem" }}
                  onClick={() => onPaymentMethodChange("GATEWAY")}
                >
                  <ShieldIcon size={15} />
                  <span>{t("درگاه بانکی", "Bank Gateway")}</span>
                </button>
                <button
                  type="button"
                  className={`gs-btn ${paymentMethod === "WALLET" ? "gs-btn-primary" : ""}`}
                  style={{ borderRadius: "12px", fontSize: "0.82rem", padding: "0.55rem 0.7rem" }}
                  onClick={() => onPaymentMethodChange("WALLET")}
                >
                  <WalletIcon size={15} />
                  <span>{t("کیف پول", "Wallet")}</span>
                </button>
              </div>

              <button type="button" className="gs-btn gs-btn-buy" style={{ width: "100%", paddingBlock: "0.82rem", fontSize: "0.95rem" }} disabled={submitting} onClick={onCheckout}>
                {submitting ? t("در حال ثبت سفارش...", "Creating Order...") : t("تکمیل خرید و دریافت آنی", "Complete Instant Checkout")}
              </button>

              <div style={{ fontSize: "0.76rem", color: "var(--gs-muted)", textAlign: "center" }}>
                {t("پس از پرداخت، کد گیفت‌کارت بلافاصله در ", "Codes are delivered immediately to your ")}
                <Link href="/account" style={{ color: "var(--gs-secondary)", fontWeight: 700 }}>
                  {t("پنل کاربری", "Account Vault")}
                </Link>
                {t(" نمایش داده می‌شود.", ".")}
              </div>
            </div>
          </>
        )}

        {feedback && (
          <div style={{ padding: "0.75rem 0.9rem", borderRadius: "12px", background: "var(--gs-primary-soft)", border: "1px solid var(--gs-border-strong)", fontSize: "0.84rem", lineHeight: 1.6 }}>
            {feedback}
          </div>
        )}
      </div>
    </div>
  );
}
