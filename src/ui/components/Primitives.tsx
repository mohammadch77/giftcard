"use client";

import React, { useState } from "react";
import Link from "next/link";
import { GamepadIcon, MenuIcon } from "./Icons";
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

export function TopNav({ active }: { active: "store" | "account" | "admin" }) {
  const { locale, toggleLocale, t } = useLocale();
  return (
    <header className="gs-topbar">
      <Link href="/" className="gs-brand">
        <span className="gs-brand-mark">
          <GamepadIcon size={18} />
        </span>
        <span>{t("گیم‌ولت | فروشگاه لوکس دیجیتال", "GameVault · Digital Luxury Store")}</span>
      </Link>

      <nav className="gs-nav" aria-label="Primary Navigation">
        <Link href="/" className="gs-nav-link" data-active={active === "store"}>
          {t("فروشگاه", "Storefront")}
        </Link>
        <Link href="/account" className="gs-nav-link" data-active={active === "account"}>
          {t("حساب کاربری", "Account")}
        </Link>
        <Link href="/admin" className="gs-nav-link" data-active={active === "admin"}>
          {t("پنل مدیریت", "Admin Console")}
        </Link>
        <button type="button" className="gs-btn" onClick={toggleLocale} style={{ padding: "0.42rem 0.78rem", fontSize: "0.8rem" }}>
          {locale === "fa" ? "EN / LTR" : "فارسی / RTL"}
        </button>
      </nav>
    </header>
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
