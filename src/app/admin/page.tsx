"use client";

import { useCallback, useEffect, useState } from "react";
import { ActivityIcon, BellIcon, GamepadIcon, KeyIcon, SettingsIcon, ShieldIcon, WalletIcon } from "@/ui/components/Icons";
import { formatTomanFromRial, useLocale } from "@/ui/components/LocaleProvider";
import { SidebarShell, SpotlightCard, StatusBadge, TopNav } from "@/ui/components/Primitives";
import type { SidebarNavItem } from "@/ui/components/Primitives";

interface StaffMe {
  userId: string;
  kind: "CUSTOMER" | "STAFF";
  mfaVerified: boolean;
  stepUpFresh: boolean;
}

interface OverviewData {
  accountingPolicy: { version: string; status: string; accountantApproved: boolean };
  gameAccountClearance: { cleared: boolean; reference: string | null };
  workerHealth: {
    jobs: { jobName: string; critical: boolean; enabled: boolean; lastStatus: string | null; consecutiveFailures: number; lastErrorCode: string | null }[];
    outbox: { pending: number; dead: number; oldestPendingSeconds: number };
  };
  counts: { openHolds: number; pendingRefunds: number; paymentsNeedingReview: number };
  providers: { paymentGateway: string; smsProvider: string; supplierAdapters: string[] };
}

interface AdminSettingsData {
  ordersTtl: { version: number; values: { reservationTtlSeconds: number } } | null;
  walletLimits: { version: number; values: { minRial: number; maxRial: number; dailyMaxRial: number } } | null;
  walletAdjustmentThresholds: { version: number; values: { requiresTier2AboveRial: number; autoApprovalAllowed: boolean } } | null;
  refundThresholds: { version: number; values: { requiresTier2AboveRial: number; autoApprovalAllowed: boolean } } | null;
}

export default function AdminConsolePage() {
  const { locale, t } = useLocale();
  const [me, setMe] = useState<StaffMe | null>(null);
  const [section, setSection] = useState("overview");
  const [totpCode, setTotpCode] = useState("");
  const [banner, setBanner] = useState<string | null>(null);

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [settings, setSettings] = useState<AdminSettingsData | null>(null);
  const [holds, setHolds] = useState<{ id: string; orderId: string; reason: string }[]>([]);
  const [refunds, setRefunds] = useState<{ id: string; orderId: string; status: string; amount: number; tier: string; decision: string }[]>([]);
  const [tasks, setTasks] = useState<{ id: string; orderRef: string; method: string; status: string }[]>([]);
  const [suppliers, setSuppliers] = useState<{ id: string; key: string; name: string; status: string }[]>([]);
  const [ttlSeconds, setTtlSeconds] = useState("900");
  const [ttlReason, setTtlReason] = useState("");
  const [legalRef, setLegalRef] = useState("");
  const [legalNote, setLegalNote] = useState("");

  const loadMe = useCallback(async () => {
    const r = await fetch("/api/auth/me", { credentials: "include" });
    if (r.ok) setMe(await r.json());
    else setMe(null);
  }, []);

  const loadOverview = useCallback(async () => {
    const [ov, st, hd, rf, tk, sp] = await Promise.all([
      fetch("/api/admin/overview", { credentials: "include" }),
      fetch("/api/admin/settings", { credentials: "include" }),
      fetch("/api/admin/orders/holds", { credentials: "include" }),
      fetch("/api/admin/refunds", { credentials: "include" }),
      fetch("/api/admin/fulfillment/tasks", { credentials: "include" }),
      fetch("/api/admin/suppliers", { credentials: "include" }),
    ]);
    if (ov.ok) setOverview(await ov.json());
    if (st.ok) setSettings(await st.json());
    if (hd.ok) setHolds((await hd.json()).holds ?? []);
    if (rf.ok) setRefunds((await rf.json()).refunds ?? []);
    if (tk.ok) setTasks((await tk.json()).tasks ?? []);
    if (sp.ok) setSuppliers((await sp.json()).suppliers ?? []);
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
    if (me?.kind !== "STAFF" || !me.mfaVerified) return;
    let active = true;
    Promise.all([
      fetch("/api/admin/overview", { credentials: "include" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/admin/settings", { credentials: "include" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/admin/orders/holds", { credentials: "include" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/admin/refunds", { credentials: "include" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/admin/fulfillment/tasks", { credentials: "include" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/admin/suppliers", { credentials: "include" }).then((r) => (r.ok ? r.json() : null)),
    ]).then(([ov, st, hd, rf, tk, sp]) => {
      if (!active) return;
      if (ov) setOverview(ov);
      if (st) setSettings(st);
      if (hd) setHolds(hd.holds ?? []);
      if (rf) setRefunds(rf.refunds ?? []);
      if (tk) setTasks(tk.tasks ?? []);
      if (sp) setSuppliers(sp.suppliers ?? []);
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [me]);

  const submitMfa = async (action: "verify" | "step_up") => {
    setBanner(null);
    const r = await fetch("/api/admin/auth/mfa", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, code: totpCode }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) setBanner(d?.error?.message ?? t("کد TOTP نامعتبر است", "Invalid TOTP code"));
    else {
      setTotpCode("");
      setBanner(t("احراز هویت دو مرحله‌ای (MFA / Step-Up) با موفقیت تایید شد.", "MFA / Step-Up verified."));
      await loadMe();
    }
  };

  const triggerJob = async (jobName: string) => {
    setBanner(null);
    const r = await fetch("/api/admin/jobs", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobName }),
    });
    const d = await r.json().catch(() => ({}));
    setBanner(r.ok ? `${jobName}: ${d.outcome?.status} (${d.outcome?.processedCount ?? 0})` : d?.error?.message ?? "Job failed");
    await loadOverview();
  };

  const updateOrderTtl = async () => {
    setBanner(null);
    const r = await fetch("/api/admin/settings", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section: "orders_ttl", reservationTtlSeconds: Number(ttlSeconds), reason: ttlReason }),
    });
    const d = await r.json().catch(() => ({}));
    setBanner(r.ok ? t("زمان رزرو سفارش با ثبت در لاگ ممیزی به‌روزرسانی شد.", "Reservation TTL updated and audited.") : d?.error?.message ?? "Update failed");
    await loadOverview();
  };

  const recordLegal = async (kind: "CLEARED" | "REVOKED") => {
    setBanner(null);
    const r = await fetch("/api/admin/catalog/legal-clearance", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, reference: legalRef, note: legalNote }),
    });
    const d = await r.json().catch(() => ({}));
    setBanner(r.ok ? `B2-LEGAL updated: ${kind}` : d?.error?.message ?? "Legal clearance update failed");
    await loadOverview();
  };

  const navItems: SidebarNavItem[] = [
    { id: "overview", labelFa: "نمای کل عملیاتی", labelEn: "Operations Overview", icon: <ActivityIcon size={17} /> },
    { id: "catalog", labelFa: "کاتالوگ و تایید قانونی", labelEn: "Catalog & B2-LEGAL", icon: <GamepadIcon size={17} /> },
    { id: "fulfillment", labelFa: "صف سفارش و تحویل", labelEn: "Holds & Fulfillment", icon: <KeyIcon size={17} />, badge: holds.length + tasks.length },
    { id: "refunds", labelFa: "بررسی استرداد (B12/B13)", labelEn: "Refunds (B12/B13)", icon: <WalletIcon size={17} />, badge: refunds.length },
    { id: "suppliers", labelFa: "تامین‌کنندگان (X3)", labelEn: "Suppliers (X3)", icon: <BellIcon size={17} />, badge: suppliers.length },
    { id: "settings", labelFa: "تنظیمات یکپارچه (ADM-1)", labelEn: "Unified Settings (ADM-1)", icon: <SettingsIcon size={17} /> },
    { id: "jobs", labelFa: "ورکر و تطبیق روزانه", labelEn: "Worker & Reconciliation", icon: <ShieldIcon size={17} /> },
  ];

  return (
    <>
      <TopNav active="admin" />
      {!me || me.kind !== "STAFF" ? (
        <div className="gs-container" style={{ maxWidth: "520px" }}>
          <SpotlightCard>
            <StatusBadge tone="danger"><ShieldIcon size={14} /> {t("دسترسی محدود کارکنان", "Restricted Staff Access")}</StatusBadge>
            <h1 style={{ margin: "0.75rem 0 0.4rem", fontSize: "1.35rem" }}>{t("پنل مدیریت گیم‌ولت", "GameVault Admin Console")}</h1>
            <p style={{ margin: 0, color: "var(--gs-muted)", fontSize: "0.88rem" }}>
              {t(
                "ورود به پنل مدیریت نیازمند نشست کارکنان (STAFF) و احراز هویت دو مرحله‌ای TOTP MFA (B14) است. ابتدا از مسیر /account با شماره کارکنان وارد شوید.",
                "Admin access requires a STAFF session with mandatory TOTP MFA (B14). Sign in first with your staff phone via /account.",
              )}
            </p>
          </SpotlightCard>
        </div>
      ) : !me.mfaVerified ? (
        <div className="gs-container" style={{ maxWidth: "480px" }}>
          <SpotlightCard>
            <StatusBadge tone="warn"><ShieldIcon size={14} /> {t("احراز هویت دو مرحله‌ای اجباری (B14)", "Mandatory Staff TOTP MFA (B14)")}</StatusBadge>
            <h1 style={{ margin: "0.75rem 0 0.5rem", fontSize: "1.3rem" }}>{t("تایید کد ۶ رقمی TOTP", "Verify 6-Digit TOTP Code")}</h1>
            <div style={{ display: "grid", gap: "0.75rem" }}>
              <input className="gs-input" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} placeholder="000000" maxLength={6} dir="ltr" />
              <button type="button" className="gs-btn gs-btn-primary" onClick={() => submitMfa("verify")}>{t("تایید MFA", "Verify MFA")}</button>
              {banner && <div style={{ color: "var(--gs-secondary)", fontSize: "0.84rem" }}>{banner}</div>}
            </div>
          </SpotlightCard>
        </div>
      ) : (
        <SidebarShell items={navItems} activeId={section} onSelect={setSection} titleFa="مدیریت سیستم" titleEn="Admin Console">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBlockEnd: "1.25rem" }}>
            <div>
              <h1 style={{ margin: 0, fontSize: "1.4rem" }}>{t("کنسول عملیاتی و امنیتی", "Security & Operations Console")}</h1>
              <span style={{ color: "var(--gs-muted)", fontSize: "0.82rem" }}>
                Staff: {me.userId} · Step-Up: {me.stepUpFresh ? "FRESH" : "REQUIRED FOR SENSITIVE"}
              </span>
            </div>
            <div style={{ display: "flex", gap: "0.45rem", alignItems: "center" }}>
              <input className="gs-input" style={{ width: "120px" }} value={totpCode} onChange={(e) => setTotpCode(e.target.value)} placeholder="TOTP" maxLength={6} dir="ltr" />
              <button type="button" className="gs-btn gs-btn-cyan" onClick={() => submitMfa("step_up")}>{t("تمدید Step-Up", "Step-Up")}</button>
            </div>
          </div>

          {banner && <div className="gs-card" style={{ marginBlockEnd: "1rem", borderColor: "var(--gs-primary)" }}>{banner}</div>}

          {section === "overview" && overview && (
            <div style={{ display: "grid", gap: "1rem" }}>
              <div className="gs-kpi-grid">
                <SpotlightCard>
                  <div style={{ color: "var(--gs-muted)", fontSize: "0.8rem" }}>D10 Accounting Gate</div>
                  <div style={{ marginBlock: "0.4rem", fontWeight: 700 }}>{overview.accountingPolicy.version}</div>
                  <StatusBadge tone={overview.accountingPolicy.accountantApproved ? "success" : "warn"}>
                    {overview.accountingPolicy.status}
                  </StatusBadge>
                </SpotlightCard>
                <SpotlightCard>
                  <div style={{ color: "var(--gs-muted)", fontSize: "0.8rem" }}>B2-LEGAL Game Accounts</div>
                  <div style={{ marginBlock: "0.4rem", fontWeight: 700 }}>{overview.gameAccountClearance.reference ?? "NONE"}</div>
                  <StatusBadge tone={overview.gameAccountClearance.cleared ? "success" : "danger"}>
                    {overview.gameAccountClearance.cleared ? "CLEARED" : "BLOCKED"}
                  </StatusBadge>
                </SpotlightCard>
                <SpotlightCard>
                  <div style={{ color: "var(--gs-muted)", fontSize: "0.8rem" }}>{t("هولدهای باز / استردادها", "Open Holds / Refunds")}</div>
                  <div style={{ fontSize: "1.45rem", fontWeight: 800, marginBlock: "0.25rem" }}>
                    {overview.counts.openHolds} / {overview.counts.pendingRefunds}
                  </div>
                  <StatusBadge tone="cyan">Review Payments: {overview.counts.paymentsNeedingReview}</StatusBadge>
                </SpotlightCard>
                <SpotlightCard>
                  <div style={{ color: "var(--gs-muted)", fontSize: "0.8rem" }}>Outbox Queue</div>
                  <div style={{ fontSize: "1.45rem", fontWeight: 800, marginBlock: "0.25rem" }}>
                    {overview.workerHealth.outbox.pending} pending
                  </div>
                  <StatusBadge tone={overview.workerHealth.outbox.dead > 0 ? "danger" : "success"}>
                    {overview.workerHealth.outbox.dead} dead-letter
                  </StatusBadge>
                </SpotlightCard>
              </div>
              <SpotlightCard>
                <h3 style={{ margin: "0 0 0.5rem" }}>{t("وضعیت ارائه‌دهندگان خارجی (X1 / X2 / X3)", "External Providers Status (X1 / X2 / X3)")}</h3>
                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
                  <StatusBadge tone={overview.providers.paymentGateway === "none" ? "warn" : "success"}>Gateway: {overview.providers.paymentGateway}</StatusBadge>
                  <StatusBadge tone={overview.providers.smsProvider === "none" ? "warn" : "success"}>SMS: {overview.providers.smsProvider}</StatusBadge>
                  <StatusBadge tone={overview.providers.supplierAdapters.length === 0 ? "warn" : "success"}>
                    Suppliers: {overview.providers.supplierAdapters.join(", ") || "none"}
                  </StatusBadge>
                </div>
              </SpotlightCard>
            </div>
          )}

          {section === "catalog" && (
            <SpotlightCard>
              <h2 style={{ margin: "0 0 0.5rem" }}>{t("دروازه قانونی فروش اکانت بازی (B2-LEGAL)", "Game-Account Legal Clearance Gate (B2-LEGAL)")}</h2>
              <p style={{ color: "var(--gs-muted)", fontSize: "0.86rem", margin: "0 0 1rem" }}>
                {t("فقط پس از دریافت نظر مکتوب حقوقی ثبت شود. رکوردها فقط-افزودنی (append-only) و نیازمند Step-Up هستند.", "Record only after documented legal counsel review. Append-only and step-up protected.")}
              </p>
              <div style={{ display: "grid", gap: "0.75rem", maxWidth: "520px" }}>
                <input className="gs-input" value={legalRef} onChange={(e) => setLegalRef(e.target.value)} placeholder="Legal Memo Reference (e.g. LEGAL-2026-01)" />
                <textarea className="gs-textarea" rows={3} value={legalNote} onChange={(e) => setLegalNote(e.target.value)} placeholder="Detailed legal review note (min 10 chars)" />
                <div style={{ display: "flex", gap: "0.6rem" }}>
                  <button type="button" className="gs-btn gs-btn-primary" onClick={() => recordLegal("CLEARED")}>Record CLEARED</button>
                  <button type="button" className="gs-btn gs-btn-danger" onClick={() => recordLegal("REVOKED")}>Record REVOKED</button>
                </div>
              </div>
            </SpotlightCard>
          )}

          {section === "fulfillment" && (
            <div style={{ display: "grid", gap: "1rem" }}>
              <SpotlightCard>
                <h3 style={{ margin: "0 0 0.7rem" }}>{t("صف هولد سفارش‌ها", "Open Order Holds")}</h3>
                {holds.length === 0 ? <span style={{ color: "var(--gs-muted)" }}>None</span> : holds.map((h) => (
                  <div key={h.id} style={{ paddingBlock: "0.45rem", borderBlockEnd: "1px solid var(--gs-border)" }}>
                    <strong>{h.reason}</strong> · Order {h.orderId}
                  </div>
                ))}
              </SpotlightCard>
              <SpotlightCard>
                <h3 style={{ margin: "0 0 0.7rem" }}>{t("وظایف تحویل", "Fulfillment Tasks")}</h3>
                {tasks.length === 0 ? <span style={{ color: "var(--gs-muted)" }}>None</span> : tasks.map((tk) => (
                  <div key={tk.id} style={{ paddingBlock: "0.45rem", borderBlockEnd: "1px solid var(--gs-border)" }}>
                    <StatusBadge tone="cyan">{tk.method}</StatusBadge> <StatusBadge tone="violet">{tk.status}</StatusBadge> · Order {tk.orderRef}
                  </div>
                ))}
              </SpotlightCard>
            </div>
          )}

          {section === "refunds" && (
            <div className="gs-table-wrap">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Refund ID</th>
                    <th>Status</th>
                    <th>Tier</th>
                    <th>Policy Decision</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {refunds.length === 0 ? (
                    <tr><td colSpan={5} style={{ color: "var(--gs-muted)" }}>No refund requests.</td></tr>
                  ) : (
                    refunds.map((r) => (
                      <tr key={r.id}>
                        <td>{r.id.slice(0, 12)}…</td>
                        <td><StatusBadge tone="violet">{r.status}</StatusBadge></td>
                        <td><StatusBadge tone="warn">{r.tier}</StatusBadge></td>
                        <td>{r.decision}</td>
                        <td>{formatTomanFromRial(r.amount, locale)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {section === "suppliers" && (
            <SpotlightCard>
              <h3 style={{ margin: "0 0 0.75rem" }}>{t("تامین‌کنندگان ثبت‌شده", "Registered Suppliers")}</h3>
              {suppliers.length === 0 ? (
                <p style={{ color: "var(--gs-muted)", margin: 0 }}>{t("هیچ تامین‌کننده‌ای ثبت نشده است (X3).", "No suppliers configured yet (X3).")}</p>
              ) : (
                suppliers.map((s) => (
                  <div key={s.id} style={{ paddingBlock: "0.5rem", borderBlockEnd: "1px solid var(--gs-border)" }}>
                    <strong>{s.name}</strong> ({s.key}) · <StatusBadge tone="cyan">{s.status}</StatusBadge>
                  </div>
                ))
              )}
            </SpotlightCard>
          )}

          {section === "settings" && (
            <div style={{ display: "grid", gap: "1rem" }}>
              <SpotlightCard>
                <StatusBadge tone="violet">ADM-1 · Module-Owned Typed Settings</StatusBadge>
                <h2 style={{ margin: "0.5rem 0 0.85rem" }}>{t("تنظیمات یکپارچه بدون جدول کلید-مقدار آزاد", "Unified Settings Over Typed Module Tables")}</h2>
                <div className="gs-kpi-grid">
                  <div className="gs-card">
                    <div style={{ color: "var(--gs-muted)", fontSize: "0.8rem" }}>B3 Order Reservation TTL</div>
                    <strong>{settings?.ordersTtl ? `${settings.ordersTtl.values.reservationTtlSeconds}s (v${settings.ordersTtl.version})` : "Restricted"}</strong>
                  </div>
                  <div className="gs-card">
                    <div style={{ color: "var(--gs-muted)", fontSize: "0.8rem" }}>B5 Wallet Daily Max</div>
                    <strong>{settings?.walletLimits ? formatTomanFromRial(settings.walletLimits.values.dailyMaxRial, locale) : "Restricted"}</strong>
                  </div>
                  <div className="gs-card">
                    <div style={{ color: "var(--gs-muted)", fontSize: "0.8rem" }}>B10 Wallet Tier-2 Floor</div>
                    <strong>{settings?.walletAdjustmentThresholds ? `${formatTomanFromRial(settings.walletAdjustmentThresholds.values.requiresTier2AboveRial, locale)} (auto=false)` : "Restricted"}</strong>
                  </div>
                  <div className="gs-card">
                    <div style={{ color: "var(--gs-muted)", fontSize: "0.8rem" }}>B10 Refund Tier-2 Floor</div>
                    <strong>{settings?.refundThresholds ? `${formatTomanFromRial(settings.refundThresholds.values.requiresTier2AboveRial, locale)} (auto=false)` : "Restricted"}</strong>
                  </div>
                </div>
              </SpotlightCard>
              <SpotlightCard>
                <h3 style={{ margin: "0 0 0.65rem" }}>{t("تغییر زمان رزرو سفارش (B3)", "Update Order Reservation TTL (B3)")}</h3>
                <div style={{ display: "grid", gap: "0.65rem", maxWidth: "460px" }}>
                  <input className="gs-input" type="number" min={60} max={3600} value={ttlSeconds} onChange={(e) => setTtlSeconds(e.target.value)} dir="ltr" />
                  <input className="gs-input" value={ttlReason} onChange={(e) => setTtlReason(e.target.value)} placeholder="Audit reason (min 10 chars)" />
                  <button type="button" className="gs-btn gs-btn-primary" onClick={updateOrderTtl}>{t("ذخیره با ثبت ممیزی", "Save Audited Setting")}</button>
                </div>
              </SpotlightCard>
            </div>
          )}

          {section === "jobs" && overview && (
            <div className="gs-table-wrap">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Job</th>
                    <th>Critical</th>
                    <th>Last Status</th>
                    <th>Failures</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.workerHealth.jobs.map((j) => (
                    <tr key={j.jobName}>
                      <td><strong>{j.jobName}</strong></td>
                      <td><StatusBadge tone={j.critical ? "violet" : "neutral"}>{j.critical ? "CRITICAL" : "STANDARD"}</StatusBadge></td>
                      <td><StatusBadge tone={j.lastStatus === "FAILED" ? "danger" : j.lastStatus === "SUCCEEDED" ? "success" : "neutral"}>{j.lastStatus ?? "IDLE"}</StatusBadge></td>
                      <td>{j.consecutiveFailures}</td>
                      <td>
                        <button type="button" className="gs-btn gs-btn-cyan" style={{ padding: "0.3rem 0.65rem", fontSize: "0.78rem" }} onClick={() => triggerJob(j.jobName)}>
                          Run Now
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SidebarShell>
      )}
    </>
  );
}
