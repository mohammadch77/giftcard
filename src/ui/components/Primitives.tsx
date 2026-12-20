"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CartIcon, GiftIcon, MenuIcon, MoonIcon, ShieldIcon, SunIcon, UserIcon, ZapIcon } from "./Icons";
import { useLocale } from "./LocaleProvider";

export function SpotlightCard({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--spot-x", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--spot-y", `${e.clientY - rect.top}px`);
  };

  return (
    <div className={`gs-card gs-spotlight ${className}`} onMouseMove={handleMove}>
      {children}
    </div>
  );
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
  return (
    <header className="gs-topbar">
      <Link href="/" className="gs-brand">
        <span className="gs-brand-mark">
          <GiftIcon size={19} />
        </span>
        <span>{t("گیفت‌استور", "GiftStore")}</span>
      </Link>

      <nav className="gs-nav" aria-label="Primary Navigation">
        <Link href="/" className="gs-nav-link" data-active={active === "store"}>
          {t("فروشگاه", "Store")}
        </Link>
        <Link href="/#catalog" className="gs-nav-link">
          {t("گیفت‌کارت‌ها", "Gift Cards")}
        </Link>
        <Link href="/#how-it-works" className="gs-nav-link">
          {t("راهنمای خرید", "How It Works")}
        </Link>
        {active === "admin" && (
          <Link href="/admin" className="gs-nav-link" data-active="true">
            {t("پنل مدیریت", "Admin Console")}
          </Link>
        )}
      </nav>

      <div className="gs-nav-actions">
        <button
          type="button"
          className="gs-icon-btn"
          onClick={toggleTheme}
          title={theme === "dark" ? t("حالت روشن", "Light Studio Mode") : t("حالت تیره", "Dark Luxury Mode")}
          aria-label={t("تغییر تم", "Toggle theme")}
        >
          {theme === "dark" ? <SunIcon size={17} /> : <MoonIcon size={17} />}
        </button>

        <button
          type="button"
          className="gs-icon-btn"
          onClick={toggleLocale}
          title={t("تغییر زبان", "Switch Language")}
          style={{ fontSize: "0.75rem", fontWeight: 800 }}
        >
          {locale === "fa" ? "EN" : "فا"}
        </button>

        {onCartClick && (
          <button
            type="button"
            className="gs-icon-btn"
            onClick={onCartClick}
            aria-label={t("سبد خرید", "Shopping cart")}
          >
            <CartIcon size={18} />
            {cartCount > 0 && <span className="gs-cart-count">{cartCount}</span>}
          </button>
        )}

        <Link
          href="/account"
          className={`gs-btn ${active === "account" ? "gs-btn-primary" : "gs-btn-coral"}`}
          style={{ padding: "0.52rem 1.05rem", fontSize: "0.84rem" }}
        >
          <UserIcon size={15} />
          <span>{t("حساب کاربری", "Sign In")}</span>
        </Link>
      </div>
    </header>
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
              <span className="gs-brand-mark">
                <GiftIcon size={18} />
              </span>
              <span>{t("گیفت‌استور", "GiftStore")}</span>
            </div>
            <p style={{ color: "var(--gs-muted)", fontSize: "0.88rem", lineHeight: 1.75, margin: 0, maxWidth: "36ch" }}>
              {t(
                "مرجع تخصصی خرید آنی گیفت‌کارت‌های اورجینال گیمینگ و دیجیتال با بهترین قیمت تومانی، تحویل فوری داخل پنل و پشتیبانی همه‌روزه.",
                "Instant delivery of authentic gaming & digital gift cards with transparent Toman pricing and secure in-panel code reveal.",
              )}
            </p>
          </div>

          <div>
            <h4 style={{ margin: "0 0 0.75rem", fontSize: "0.95rem" }}>{t("برندهای محبوب", "Popular Brands")}</h4>
            <div style={{ display: "grid", gap: "0.45rem", color: "var(--gs-muted)", fontSize: "0.86rem" }}>
              <Link href="/#catalog">{t("گیفت‌کارت استیم (Steam)", "Steam Gift Card")}</Link>
              <Link href="/#catalog">{t("گیفت‌کارت پلی‌استیشن (PSN)", "PlayStation Gift Card")}</Link>
              <Link href="/#catalog">{t("گیفت‌کارت ایکس‌باکس (Xbox)", "Xbox Gift Card")}</Link>
              <Link href="/#catalog">{t("گیفت‌کارت اپل (Apple)", "Apple Gift Card")}</Link>
            </div>
          </div>

          <div>
            <h4 style={{ margin: "0 0 0.75rem", fontSize: "0.95rem" }}>{t("دسترسی سریع", "Quick Links")}</h4>
            <div style={{ display: "grid", gap: "0.45rem", color: "var(--gs-muted)", fontSize: "0.86rem" }}>
              <Link href="/account">{t("سفارش‌ها و کدهای من", "My Orders & Codes")}</Link>
              <Link href="/account">{t("شارژ کیف پول", "Wallet Top-Up")}</Link>
              <Link href="/#how-it-works">{t("راهنمای خرید و فعال‌سازی", "Redeem Guide")}</Link>
            </div>
          </div>

          <div>
            <h4 style={{ margin: "0 0 0.75rem", fontSize: "0.95rem" }}>{t("ضمانت خرید", "Why Choose Us")}</h4>
            <div style={{ display: "grid", gap: "0.55rem", color: "var(--gs-muted)", fontSize: "0.84rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                <ZapIcon size={15} />
                <span>{t("تحویل آنی پس از پرداخت", "Instant post-payment delivery")}</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                <ShieldIcon size={15} />
                <span>{t("ضمانت ۱۰۰٪ اصالت و سلامت کد", "100% authentic verified codes")}</span>
              </div>
            </div>
          </div>
        </div>

        <div
          style={{
            marginBlockStart: "2rem",
            paddingBlockStart: "1.25rem",
            borderBlockStart: "1px solid var(--gs-border)",
            display: "flex",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.75rem",
            color: "var(--gs-muted)",
            fontSize: "0.8rem",
          }}
        >
          <span>{t("© تمامی حقوق برای گیفت‌استور محفوظ است.", "© GiftStore. All rights reserved.")}</span>
          <span>{t("تحویل امن و رمزنگاری‌شده در پنل کاربری", "Encrypted on-site vault delivery")}</span>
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
      <aside className="gs-sidebar" data-mobile-open={mobileOpen}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0.3rem 0.45rem 0.75rem" }}>
          {!collapsed && <strong style={{ fontSize: "0.85rem", color: "var(--gs-muted)" }}>{t(titleFa, titleEn)}</strong>}
          <button
            type="button"
            className="gs-btn"
            style={{ padding: "0.35rem 0.55rem" }}
            onClick={() => setCollapsed((c) => !c)}
            aria-label={t("جمع‌کردن منو", "Toggle sidebar")}
          >
            <MenuIcon size={15} />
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
            {!collapsed && item.badge !== undefined && <StatusBadge tone="violet">{item.badge}</StatusBadge>}
          </button>
        ))}
      </aside>

      <main className="gs-main">
        <div style={{ marginBlockEnd: "1rem" }} className="gs-mobile-only">
          <button type="button" className="gs-btn" onClick={() => setMobileOpen((o) => !o)}>
            <MenuIcon size={16} />
            <span>{t("منو", "Menu")}</span>
          </button>
        </div>
        {children}
      </main>
    </div>
  );
}
