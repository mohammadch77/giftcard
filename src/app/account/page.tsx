"use client";

import { useCallback, useEffect, useState } from "react";
import { tomanToRial } from "@/platform/money";
import { BellIcon, KeyIcon, ShieldIcon, WalletIcon } from "@/ui/components/Icons";
import { formatTomanFromRial, useLocale } from "@/ui/components/LocaleProvider";
import { SidebarShell, SpotlightCard, StatusBadge, TopNav } from "@/ui/components/Primitives";
import type { SidebarNavItem } from "@/ui/components/Primitives";

interface MeState {
  userId: string;
  kind: "CUSTOMER" | "STAFF";
  mfaVerified: boolean;
}

interface OrderSummary {
  id: string;
  number: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  total: number;
  expiresAt: string;
  underReview: boolean;
}

interface DeliveryItem {
  deliveryId: string;
  orderItemRef: string;
  kind: string;
  deliveredAt: string;
  revealCount: number;
  expiresAt: string | null;
}

interface WalletState {
  balanceRial: number;
  limits: { minTopUpRial: number; maxTopUpRial: number; dailyMaxRial: number; usedTodayRial: number };
}

interface NoticeItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  status: string;
  readAt: string | null;
  createdAt: string;
}

export default function CustomerAccountPage() {
  const { locale, t } = useLocale();
  const [me, setMe] = useState<MeState | null>(null);
  const [tab, setTab] = useState("orders");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryItem[]>([]);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [topupToman, setTopupToman] = useState("500000");
  const [notices, setNotices] = useState<NoticeItem[]>([]);

  const loadSession = useCallback(async () => {
    const r = await fetch("/api/auth/me", { credentials: "include" });
    if (r.ok) setMe(await r.json());
    else setMe(null);
  }, []);

  const loadDashboard = useCallback(async () => {
    const [oRes, wRes, nRes] = await Promise.all([
      fetch("/api/orders", { credentials: "include" }),
      fetch("/api/wallet", { credentials: "include" }),
      fetch("/api/notifications", { credentials: "include" }),
    ]);
    if (oRes.ok) setOrders((await oRes.json()).orders ?? []);
    if (wRes.ok) setWallet(await wRes.json());
    if (nRes.ok) setNotices((await nRes.json()).notifications ?? []);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active) setMe(d);
      })
      .catch(() => {
        if (active) setMe(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (me?.kind !== "CUSTOMER") return;
    let active = true;
    Promise.all([
      fetch("/api/orders", { credentials: "include" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/wallet", { credentials: "include" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/notifications", { credentials: "include" }).then((r) => (r.ok ? r.json() : null)),
    ]).then(([o, w, n]) => {
      if (!active) return;
      if (o) setOrders(o.orders ?? []);
      if (w) setWallet(w);
      if (n) setNotices(n.notifications ?? []);
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [me]);

  const requestOtp = async () => {
    setMsg(null);
    const r = await fetch("/api/auth/otp/request", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) setMsg(d?.error?.message ?? t("ارسال کد ناموفق بود", "OTP request failed"));
    else {
      setOtpSent(true);
      setMsg(t("کد تایید ارسال شد (در حالت تولید نیازمند پیکربندی ارائه‌دهنده پیامک X2 است).", "OTP requested (requires configured SMS provider X2 in production)."));
    }
  };

  const verifyOtp = async () => {
    setMsg(null);
    const r = await fetch("/api/auth/otp/verify", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, code: otp }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) setMsg(d?.error?.message ?? t("کد تایید نامعتبر است", "Invalid OTP"));
    else {
      setOtp("");
      await loadSession();
    }
  };

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    setMe(null);
    setOrders([]);
    setWallet(null);
    setNotices([]);
  };

  const openOrderDeliveries = async (orderId: string) => {
    setSelectedOrderId(orderId);
    const r = await fetch(`/api/orders/${orderId}`, { credentials: "include" });
    if (r.ok) {
      const d = await r.json();
      setDeliveries(d.deliveries ?? []);
    }
  };

  const revealSecret = async (deliveryId: string) => {
    setMsg(null);
    const r = await fetch(`/api/deliveries/${deliveryId}/reveal`, { method: "POST", credentials: "include" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) setMsg(d?.error?.message ?? t("نمایش کد ناموفق بود", "Reveal failed"));
    else setRevealed((prev) => ({ ...prev, [deliveryId]: d.secret }));
  };

  const startTopUp = async () => {
    setMsg(null);
    const rialAmount = Number(tomanToRial(Math.trunc(Number(topupToman))));
    const r = await fetch("/api/wallet/topups", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "Idempotency-Key": `topup-${crypto.randomUUID()}` },
      body: JSON.stringify({ amountRial: rialAmount }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) setMsg(d?.error?.message ?? t("خطا در شروع شارژ کیف پول", "Top-up failed"));
    else setMsg(t("درخواست شارژ ثبت شد.", "Wallet top-up initiated."));
  };

  const markRead = async (id: string) => {
    await fetch(`/api/notifications/${id}/read`, { method: "POST", credentials: "include" });
    await loadDashboard();
  };

  const navItems: SidebarNavItem[] = [
    { id: "orders", labelFa: "سفارش‌ها و خزانه کد", labelEn: "Orders & Reveal Vault", icon: <KeyIcon size={17} />, badge: orders.length },
    { id: "wallet", labelFa: "کیف پول (تومان)", labelEn: "Wallet (Toman)", icon: <WalletIcon size={17} /> },
    { id: "notifications", labelFa: "اعلان‌های آماده تحویل", labelEn: "Ready Notices (B7)", icon: <BellIcon size={17} />, badge: notices.filter((n) => !n.readAt).length },
  ];

  return (
    <>
      <TopNav active="account" />
      {!me ? (
        <div className="gs-container" style={{ maxWidth: "480px" }}>
          <SpotlightCard>
            <StatusBadge tone="violet"><ShieldIcon size={14} /> {t("ورود امن با موبایل (OTP)", "Mobile OTP Sign-In")}</StatusBadge>
            <h1 style={{ margin: "0.75rem 0 0.4rem", fontSize: "1.35rem" }}>{t("حساب کاربری مشتریان", "Customer Account Vault")}</h1>
            <p style={{ margin: "0 0 1.2rem", color: "var(--gs-muted)", fontSize: "0.86rem" }}>
              {t("برای مدیریت سفارش‌ها، کیف پول و مشاهده امن کدهای دیجیتال وارد شوید.", "Sign in with mobile OTP to access orders, wallet, and your encrypted reveal vault.")}
            </p>
            <div style={{ display: "grid", gap: "0.75rem" }}>
              <input className="gs-input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+98912..." dir="ltr" />
              <button type="button" className="gs-btn gs-btn-primary" onClick={requestOtp}>
                {t("درخواست کد یکبارمصرف", "Request OTP Code")}
              </button>
              {otpSent && (
                <>
                  <input className="gs-input" value={otp} onChange={(e) => setOtp(e.target.value)} placeholder="123456" dir="ltr" maxLength={6} />
                  <button type="button" className="gs-btn gs-btn-cyan" onClick={verifyOtp}>
                    {t("تایید و ورود", "Verify & Sign In")}
                  </button>
                </>
              )}
              {msg && <div style={{ fontSize: "0.84rem", color: "var(--gs-secondary)" }}>{msg}</div>}
            </div>
          </SpotlightCard>
        </div>
      ) : (
        <SidebarShell items={navItems} activeId={tab} onSelect={setTab} titleFa="پنل مشتری" titleEn="Customer Portal">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBlockEnd: "1.25rem", flexWrap: "wrap", gap: "0.75rem" }}>
            <div>
              <h1 style={{ margin: 0, fontSize: "1.4rem" }}>{t("داشبورد مشتری", "Customer Dashboard")}</h1>
              <span style={{ color: "var(--gs-muted)", fontSize: "0.82rem" }}>ID: {me.userId}</span>
            </div>
            <button type="button" className="gs-btn gs-btn-danger" onClick={logout}>{t("خروج امن", "Sign Out")}</button>
          </div>

          {msg && (
            <div className="gs-card" style={{ marginBlockEnd: "1rem", borderColor: "var(--gs-secondary)" }}>{msg}</div>
          )}

          {tab === "orders" && (
            <div style={{ display: "grid", gap: "1rem" }}>
              <div className="gs-table-wrap">
                <table className="gs-table">
                  <thead>
                    <tr>
                      <th>{t("شماره سفارش", "Order #")}</th>
                      <th>{t("وضعیت", "Status")}</th>
                      <th>{t("روش پرداخت", "Method")}</th>
                      <th>{t("مبلغ", "Total")}</th>
                      <th>{t("عملیات", "Actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.length === 0 ? (
                      <tr><td colSpan={5} style={{ color: "var(--gs-muted)" }}>{t("سفارشی ثبت نشده است.", "No orders yet.")}</td></tr>
                    ) : (
                      orders.map((o) => (
                        <tr key={o.id}>
                          <td><strong>{o.number}</strong></td>
                          <td><StatusBadge tone={o.status === "COMPLETED" ? "success" : o.underReview ? "warn" : "violet"}>{o.status}</StatusBadge></td>
                          <td>{o.paymentMethod}</td>
                          <td>{formatTomanFromRial(o.total, locale)}</td>
                          <td>
                            <button type="button" className="gs-btn gs-btn-cyan" style={{ padding: "0.35rem 0.7rem", fontSize: "0.8rem" }} onClick={() => openOrderDeliveries(o.id)}>
                              {t("مشاهده تحویل‌ها", "Deliveries")}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {selectedOrderId && (
                <SpotlightCard>
                  <h2 style={{ margin: "0 0 0.75rem", fontSize: "1.1rem" }}>{t("خزانه نمایش امن کدها (B7 + OPS-2a)", "Secure On-Site Reveal Vault (B7 + OPS-2a)")}</h2>
                  {deliveries.length === 0 ? (
                    <p style={{ color: "var(--gs-muted)", margin: 0 }}>{t("هنوز آیتم تحویل‌شده‌ای برای این سفارش ثبت نشده است.", "No delivered items for this order yet.")}</p>
                  ) : (
                    <div style={{ display: "grid", gap: "0.75rem" }}>
                      {deliveries.map((d) => (
                        <div key={d.deliveryId} className="gs-display-card" style={{ flexDirection: "column" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", width: "100%", flexWrap: "wrap", gap: "0.5rem" }}>
                            <div>
                              <strong>{d.kind}</strong> · <span style={{ color: "var(--gs-muted)", fontSize: "0.82rem" }}>{d.orderItemRef}</span>
                            </div>
                            {/* OPS-2a: Display expiry ONLY when explicitly provided from trusted inventory source */}
                            {d.expiresAt && (
                              <StatusBadge tone="warn">
                                {t("انقضای معتبر:", "Trusted Expiry:")} {new Date(d.expiresAt).toLocaleDateString(locale === "fa" ? "fa-IR" : "en-US")}
                              </StatusBadge>
                            )}
                          </div>
                          {revealed[d.deliveryId] ? (
                            <div className="gs-secret-box" style={{ width: "100%" }}>
                              {revealed[d.deliveryId]}
                            </div>
                          ) : (
                            <button type="button" className="gs-btn gs-btn-primary" onClick={() => revealSecret(d.deliveryId)}>
                              <KeyIcon size={15} />
                              <span>{t("نمایش امن کد (ثبت در لاگ)", "Reveal Secret (Audited)")}</span>
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </SpotlightCard>
              )}
            </div>
          )}

          {tab === "wallet" && wallet && (
            <div style={{ display: "grid", gap: "1rem", maxWidth: "620px" }}>
              <SpotlightCard>
                <div style={{ color: "var(--gs-muted)", fontSize: "0.85rem" }}>{t("موجودی فعلی کیف پول", "Current Wallet Balance")}</div>
                <div style={{ fontSize: "1.8rem", fontWeight: 800, color: "var(--gs-secondary)", marginBlock: "0.35rem" }}>
                  {formatTomanFromRial(wallet.balanceRial, locale)}
                </div>
                <div style={{ fontSize: "0.82rem", color: "var(--gs-muted)" }}>
                  {t("مصرف امروز (روز تقویمی تهران):", "Used today (Asia/Tehran day):")} {formatTomanFromRial(wallet.limits.usedTodayRial, locale)} / {formatTomanFromRial(wallet.limits.dailyMaxRial, locale)}
                </div>
              </SpotlightCard>
              <SpotlightCard>
                <h3 style={{ margin: "0 0 0.65rem" }}>{t("شارژ کیف پول (تومان)", "Top Up Wallet (Toman)")}</h3>
                <div style={{ display: "flex", gap: "0.65rem" }}>
                  <input className="gs-input" type="number" value={topupToman} onChange={(e) => setTopupToman(e.target.value)} dir="ltr" />
                  <button type="button" className="gs-btn gs-btn-primary" onClick={startTopUp}>{t("شروع شارژ", "Start Top-Up")}</button>
                </div>
                <p style={{ margin: "0.5rem 0 0", color: "var(--gs-muted)", fontSize: "0.78rem" }}>
                  {t("حداقل / حداکثر هر شارژ:", "Min / Max per top-up:")} {formatTomanFromRial(wallet.limits.minTopUpRial, locale)} – {formatTomanFromRial(wallet.limits.maxTopUpRial, locale)}
                </p>
              </SpotlightCard>
            </div>
          )}

          {tab === "notifications" && (
            <div style={{ display: "grid", gap: "0.75rem" }}>
              {notices.length === 0 ? (
                <div className="gs-card" style={{ color: "var(--gs-muted)" }}>{t("اعلانی وجود ندارد.", "No ready-notices yet.")}</div>
              ) : (
                notices.map((n) => (
                  <SpotlightCard key={n.id}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem" }}>
                      <div>
                        <StatusBadge tone={n.readAt ? "neutral" : "cyan"}>{n.kind}</StatusBadge>
                        <h3 style={{ margin: "0.45rem 0 0.25rem", fontSize: "1rem" }}>{n.title}</h3>
                        <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.86rem" }}>{n.body}</p>
                      </div>
                      {!n.readAt && (
                        <button type="button" className="gs-btn" onClick={() => markRead(n.id)}>
                          {t("خوانده شد", "Mark Read")}
                        </button>
                      )}
                    </div>
                  </SpotlightCard>
                ))
              )}
            </div>
          )}
        </SidebarShell>
      )}
    </>
  );
}
