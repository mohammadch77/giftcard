"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CartIcon, CloseIcon, MenuIcon, MoonIcon, ShieldIcon, SunIcon, ZapIcon } from "./Icons";
import { useLocale } from "./LocaleProvider";

export function SpotlightCard({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`gs-card ${className}`}>{children}</div>;
}

export function StatusBadge({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "violet" | "cyan" | "success" | "warn" | "danger";
  children: React.ReactNode;
}) {
  return (
    <span className="gs-badge" data-tone={tone}>
      {children}
    </span>
  );
}

export function TopNav({
  active,
  cartCount = 0,
  onCartClick,
}: {
  active: "store" | "account" | "admin";
  cartCount?: number;
  onCartClick?: () => void;
}) {
  const { locale, theme, toggleLocale, toggleTheme, t } = useLocale();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <>
      <header className="gs-topbar">
        <Link href="/" className="gs-brand" onClick={() => setMobileMenuOpen(false)}>
          <span className="gs-brand-mark" aria-hidden="true">V</span>
          <span>{t("ولوکارت", "VELOCARD")}</span>
        </Link>

        <nav className="gs-nav" aria-label="Primary Navigation">
          <Link href="/" className="gs-nav-link" data-active={active === "store"}>
            {t("خانه", "Home")}
          </Link>
          <Link href="/#catalog" className="gs-nav-link">
            {t("گیفت‌کارت‌ها", "Gift Cards")}
          </Link>
          <Link href="/#trial-cards" className="gs-nav-link">
            {t("کارت‌های تریال", "Trial Cards")}
          </Link>
          <Link href="/#how-it-works" className="gs-nav-link">
            {t("راهنمای خرید", "Guide")}
          </Link>
          {active === "admin" && (
            <Link href="/admin" className="gs-nav-link" data-active="true">
              {t("پنل مدیریت", "Admin")}
            </Link>
          )}
        </nav>

        <div className="gs-nav-actions">
          {onCartClick && (
            <button
              type="button"
              className="gs-icon-btn"
              onClick={onCartClick}
              aria-label={t("سبد خرید", "Shopping bag")}
            >
              <CartIcon size={18} />
              {cartCount > 0 && <span className="gs-cart-count">{cartCount}</span>}
            </button>
          )}

          <button
            type="button"
            className="gs-icon-btn gs-desktop-only"
            onClick={toggleTheme}
            title={theme === "light" ? t("حالت تیره", "Dark Mode") : t("حالت روشن استودیویی", "Light Studio Mode")}
            aria-label={t("تغییر تم", "Toggle theme")}
          >
            {theme === "light" ? <MoonIcon size={16} /> : <SunIcon size={16} />}
          </button>

          <button
            type="button"
            className="gs-icon-btn gs-desktop-only"
            onClick={toggleLocale}
            title={t("تغییر زبان", "Switch Language")}
            style={{ fontSize: "0.74rem", fontWeight: 700 }}
          >
            {locale === "fa" ? "EN" : "فا"}
          </button>

          <Link href="/account" className="gs-nav-link gs-desktop-only" style={{ paddingInline: "0.6rem" }}>
            {t("ورود", "Log in")}
          </Link>

          <Link href="/account" className="gs-btn gs-btn-coral">
            {t("حساب کاربری", "Sign up")}
          </Link>

          <button
            type="button"
            className="gs-icon-btn gs-nav-mobile-trigger"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-expanded={mobileMenuOpen}
            aria-label={t("منو", "Menu")}
          >
            {mobileMenuOpen ? <CloseIcon size={19} /> : <MenuIcon size={19} />}
          </button>
        </div>
      </header>

      {mobileMenuOpen && (
        <div className="gs-mobile-nav-backdrop" onClick={() => setMobileMenuOpen(false)}>
          <nav
            className="gs-mobile-nav-panel"
            aria-label={t("منوی موبایل", "Mobile Navigation")}
            onClick={(e) => e.stopPropagation()}
          >
            <Link href="/" className="gs-mobile-nav-link" onClick={() => setMobileMenuOpen(false)}>
              <span>{t("خانه", "Home")}</span>
            </Link>
            <Link href="/#catalog" className="gs-mobile-nav-link" onClick={() => setMobileMenuOpen(false)}>
              <span>{t("گیفت‌کارت‌ها", "Gift Cards")}</span>
            </Link>
            <Link href="/#trial-cards" className="gs-mobile-nav-link" onClick={() => setMobileMenuOpen(false)}>
              <span>{t("کارت‌های پرداخت تریال", "Trial Cards")}</span>
            </Link>
            <Link href="/#how-it-works" className="gs-mobile-nav-link" onClick={() => setMobileMenuOpen(false)}>
              <span>{t("راهنمای خرید", "Guide")}</span>
            </Link>
            <Link href="/account" className="gs-mobile-nav-link" onClick={() => setMobileMenuOpen(false)}>
              <span>{t("ورود و پنل کاربری", "Account & Orders")}</span>
            </Link>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem", marginBlockStart: "0.4rem" }}>
              <button
                type="button"
                className="gs-btn"
                onClick={toggleTheme}
              >
                {theme === "light" ? <MoonIcon size={15} /> : <SunIcon size={15} />}
                <span>{theme === "light" ? t("حالت تیره", "Dark") : t("حالت روشن", "Light")}</span>
              </button>
              <button
                type="button"
                className="gs-btn"
                onClick={toggleLocale}
              >
                <span>{locale === "fa" ? "English (LTR)" : "فارسی (RTL)"}</span>
              </button>
            </div>
          </nav>
        </div>
      )}
    </>
  );
}

export function StoreFooter() {
  const { t } = useLocale();
  return (
    <footer className="gs-footer">
      <div className="gs-container" style={{ paddingBlock: 0 }}>
        <div className="gs-footer-grid">
          <div>
            <div className="gs-brand" style={{ marginBlockEnd: "0.75rem" }}>
              <span className="gs-brand-mark" aria-hidden="true">V</span>
              <span>{t("ولوکارت", "VELOCARD")}</span>
            </div>
            <p style={{ color: "var(--gs-muted)", fontSize: "0.86rem", lineHeight: 1.8, margin: 0, maxWidth: "36ch" }}>
              {t(
                "مرجع تخصصی خرید گیفت‌کارت‌های اورجینال گیمینگ و اپلیکیشن و کارت‌های پرداخت تریال ویزا آمریکا با تحویل امن در پنل کاربری.",
                "Authentic digital gift cards and US virtual Visa trial payment cards delivered securely inside your account.",
              )}
            </p>
          </div>

          <div>
            <h4 style={{ margin: "0 0 0.75rem", fontSize: "0.9rem" }}>{t("گیفت‌کارت‌ها", "Gift Cards")}</h4>
            <div style={{ display: "grid", gap: "0.45rem", color: "var(--gs-muted)", fontSize: "0.84rem" }}>
              <Link href="/products/xbox-gift-card">{t("گیفت‌کارت ایکس‌باکس", "Xbox Gift Card")}</Link>
              <Link href="/products/playstation-gift-card">{t("گیفت‌کارت پلی‌استیشن", "PlayStation Gift Card")}</Link>
              <Link href="/products/steam-wallet-gift-card">{t("گیفت‌کارت استیم", "Steam Wallet")}</Link>
              <Link href="/products/apple-gift-card">{t("گیفت‌کارت اپل", "Apple & iTunes")}</Link>
            </div>
          </div>

          <div>
            <h4 style={{ margin: "0 0 0.75rem", fontSize: "0.9rem" }}>{t("کارت‌های پرداخت تریال", "Trial Payment Cards")}</h4>
            <div style={{ display: "grid", gap: "0.45rem", color: "var(--gs-muted)", fontSize: "0.84rem" }}>
              <Link href="/products/adobe-trial-card">{t("کارت تریال Adobe", "Adobe Trial Card")}</Link>
              <Link href="/products/vercel-trial-card">{t("کارت تریال Vercel", "Vercel Trial Card")}</Link>
              <Link href="/products/canva-trial-card">{t("کارت تریال Canva", "Canva Trial Card")}</Link>
              <Link href="/products/linkedin-trial-card">{t("کارت تریال LinkedIn", "LinkedIn Trial Card")}</Link>
            </div>
          </div>

          <div>
            <h4 style={{ margin: "0 0 0.75rem", fontSize: "0.9rem" }}>{t("ضمانت و پشتیبانی", "Trust & Support")}</h4>
            <div style={{ display: "grid", gap: "0.55rem", color: "var(--gs-muted)", fontSize: "0.84rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                <ZapIcon size={15} />
                <span>{t("تحویل آنی کدهای گیفت‌کارت", "Instant gift card delivery")}</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                <ShieldIcon size={15} />
                <span>{t("نمایش امن و رمزنگاری‌شده فقط در پنل", "Encrypted on-site reveal vault")}</span>
              </div>
            </div>
          </div>
        </div>

        <div
          style={{
            marginBlockStart: "2rem",
            paddingBlockStart: "1.15rem",
            borderBlockStart: "1px solid var(--gs-border)",
            display: "flex",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.65rem",
            color: "var(--gs-muted)",
            fontSize: "0.78rem",
          }}
        >
          <span>{t("© تمامی حقوق برای ولوکارت محفوظ است.", "© VeloCard. All rights reserved.")}</span>
          <span>{t("پرداخت امن شاپرک · تحویل در پنل کاربری", "Secure Checkout · Private Vault Delivery")}</span>
        </div>
      </div>
    </footer>
  );
}

export interface SidebarNavItem {
  id: string;
  labelFa: string;
  labelEn: string;
  icon: React.ReactNode;
  badge?: string | number;
}

export function SidebarShell({
  items,
  activeId,
  onSelect,
  titleFa,
  titleEn,
  children,
}: {
  items: readonly SidebarNavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  titleFa: string;
  titleEn: string;
  children: React.ReactNode;
}) {
  const { t } = useLocale();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="gs-shell" data-collapsed={collapsed}>
      {mobileOpen && (
        <div
          style={{ position: "fixed", inset: "62px 0 0 0", background: "rgba(15,23,42,0.34)", zIndex: 49 }}
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside className="gs-sidebar" data-mobile-open={mobileOpen}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0.3rem 0.45rem 0.75rem" }}>
          {!collapsed && <strong style={{ fontSize: "0.85rem", color: "var(--gs-muted)" }}>{t(titleFa, titleEn)}</strong>}
          <button
            type="button"
            className="gs-btn gs-desktop-only"
            style={{ padding: "0.35rem 0.55rem", minHeight: "34px" }}
            onClick={() => setCollapsed((c) => !c)}
            aria-label={t("جمع‌کردن منو", "Toggle sidebar")}
          >
            <MenuIcon size={15} />
          </button>
          <button
            type="button"
            className="gs-btn gs-mobile-only"
            style={{ padding: "0.35rem 0.55rem", minHeight: "34px" }}
            onClick={() => setMobileOpen(false)}
            aria-label={t("بستن منو", "Close menu")}
          >
            <CloseIcon size={15} />
          </button>
        </div>
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className="gs-sidebar-item"
            data-active={activeId === item.id}
            onClick={() => {
              onSelect(item.id);
              setMobileOpen(false);
            }}
            title={t(item.labelFa, item.labelEn)}
          >
            <span style={{ display: "inline-flex", flexShrink: 0 }}>{item.icon}</span>
            {!collapsed && <span style={{ flex: 1 }}>{t(item.labelFa, item.labelEn)}</span>}
            {!collapsed && item.badge !== undefined && <StatusBadge tone="neutral">{item.badge}</StatusBadge>}
          </button>
        ))}
      </aside>

      <main className="gs-main">
        <div style={{ marginBlockEnd: "1rem" }} className="gs-mobile-only">
          <button type="button" className="gs-btn" onClick={() => setMobileOpen((o) => !o)}>
            <MenuIcon size={16} />
            <span>{t("منوی پنل", "Panel Menu")}</span>
          </button>
        </div>
        {children}
      </main>
    </div>
  );
}
