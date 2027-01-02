import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  Receipt,
  ScanLine,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { CameraFeed, useCamera } from "../camera";
import {
  BOM_CATEGORIES,
  computeSiteBudget,
  DEFAULT_BUDGET_WARN_PCT,
  fmtDate,
  fmtMoney,
  matchReceiptItemToBom,
  todayKey,
  uid,
  type SiteBudgetSummary,
  type VisionBomItem,
  type VisionPerson,
  type VisionReceipt,
  type VisionReceiptLine,
} from "../data";
import { translateBomCategory, translateOcrStatus, useLang } from "../i18n";
import { useStore } from "../store";
import {
  Card,
  cx,
  Empty,
  ErrorNote,
  Field,
  inputCls,
  PageTitle,
  PrimaryButton,
  ProofPhoto,
  SectionTitle,
  Segmented,
  Sheet,
  Stat,
} from "../ui";
import {
  BOM_CSV_TEMPLATE,
  compressReceiptPhoto,
  parseBomFileText,
  parseReceiptOcrText,
  scanReceiptImage,
  type ParsedBomRow,
} from "./receiptOcr";

export function useSiteBudgetSummaries() {
  const { visionSupervisors, vision } = useStore();
  return useMemo(() => {
    const bom = vision.bom ?? [];
    const receipts = vision.receipts ?? [];
    const summaries = visionSupervisors.map((site) => computeSiteBudget(site, bom, receipts));
    const overBudget = summaries.filter((s) => s.status === "over-budget");
    const warnings = summaries.filter((s) => s.status === "warning");
    const alerts = summaries.flatMap((s) => s.alerts);
    const totalEstimated = Math.round(summaries.reduce((sum, s) => sum + s.estimatedBudget, 0) * 100) / 100;
    const totalActual = Math.round(summaries.reduce((sum, s) => sum + s.actualSpent, 0) * 100) / 100;
    return { summaries, overBudget, warnings, alerts, totalEstimated, totalActual };
  }, [visionSupervisors, vision.bom, vision.receipts]);
}

export function BudgetStatusBadge({ status, pct }: { status: SiteBudgetSummary["status"]; pct: number }) {
  const { t } = useLang();
  if (status === "over-budget") {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg bg-absent/18 px-2.5 py-1 font-mono text-[11px] font-semibold text-absent-ink">
        <AlertTriangle size={12} /> {t("Over Budget", "Lagpas sa Badyet")} · {pct.toFixed(0)}%
      </span>
    );
  }
  if (status === "warning") {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg bg-clay/18 px-2.5 py-1 font-mono text-[11px] font-semibold text-clay-ink">
        <BellRing size={12} /> {t("Near Limit", "Malapit sa Limit")} · {pct.toFixed(0)}%
      </span>
    );
  }
  if (status === "unbudgeted") {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg bg-fg/[0.08] px-2.5 py-1 font-mono text-[11px] font-semibold text-muted">
        {t("No BOM Yet", "Wala Pang BOM")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-lg bg-gold/20 px-2.5 py-1 font-mono text-[11px] font-semibold text-gold-ink">
      <CheckCircle2 size={12} /> {t("On Track", "Nasa Badyet")} · {pct.toFixed(0)}%
    </span>
  );
}

/** Executive notifier banner shown on Command Center & VISION Overview when any site approaches or exceeds budget. */
export function BudgetAlertBanner({
  onOpenBudget,
  compact = false,
}: {
  onOpenBudget: () => void;
  compact?: boolean;
}) {
  const { settings } = useStore();
  const { t } = useLang();
  const { overBudget, warnings, summaries } = useSiteBudgetSummaries();
  const cur = settings.currency;
  const alerted = [...overBudget, ...warnings];
  if (alerted.length === 0) return null;

  const hasOver = overBudget.length > 0;
  return (
    <Card
      className={cx(
        "p-4",
        hasOver ? "border-absent/45 bg-absent/12" : "border-clay/45 bg-clay/12",
        compact ? "mb-4" : "mt-4",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={cx(
              "mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl",
              hasOver ? "bg-absent/20 text-absent-ink" : "bg-clay/20 text-clay-ink",
            )}
          >
            {hasOver ? <AlertTriangle size={18} /> : <BellRing size={18} />}
          </span>
          <div className="min-w-0">
            <p className={cx("font-mono text-[11px] font-semibold uppercase tracking-[0.1em]", hasOver ? "text-absent-ink" : "text-clay-ink")}>
              {t(
                `Site Budget Notifier · ${alerted.length} of ${summaries.length} site${summaries.length === 1 ? "" : "s"} flagged`,
                `Abiso sa Badyet · ${alerted.length} sa ${summaries.length} na site`,
              )}
            </p>
            <p className="mt-0.5 text-[14.5px] font-bold">
              {hasOver
                ? t(
                    `${overBudget.length} site${overBudget.length === 1 ? " is" : "s are"} overspending the estimated BOM budget`,
                    `${overBudget.length} na site ay lagpas na sa tinantyang badyet`,
                  )
                : t(
                    `${warnings.length} site${warnings.length === 1 ? " is" : "s are"} approaching the budget alert threshold`,
                    `${warnings.length} na site ay malapit na sa limit ng badyet`,
                  )}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {alerted.map((s) => (
                <span
                  key={s.siteId}
                  className={cx(
                    "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[12px] font-medium",
                    s.status === "over-budget" ? "bg-absent/15 text-absent-ink" : "bg-clay/15 text-clay-ink",
                  )}
                >
                  <strong>{s.siteName}</strong>
                  <span>
                    {s.status === "over-budget"
                      ? `${t("over by", "sobra ng")} ${fmtMoney(s.actualSpent - s.estimatedBudget, cur, 0)} (${s.utilizationPct.toFixed(0)}%)`
                      : `${s.utilizationPct.toFixed(0)}% ${t("used", "nagamit")}`}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenBudget}
          className={cx(
            "inline-flex h-10 shrink-0 items-center gap-1 rounded-xl px-4 text-[13px] font-semibold transition hover:brightness-105",
            hasOver ? "bg-absent text-white" : "bg-hero text-gold",
          )}
        >
          {t("Review Budgets", "Suriin ang Badyet")} <ChevronRight size={15} />
        </button>
      </div>
    </Card>
  );
}

export function VisionBudgetTab({ lockedSiteId }: { lockedSiteId?: string }) {
  const { visionSupervisors, vision, settings, call, session } = useStore();
  const { lang, t } = useLang();
  const isCeo = session?.kind === "ceo";
  const cur = settings.currency;
  const { summaries, overBudget, warnings, totalEstimated, totalActual } = useSiteBudgetSummaries();

  const [selectedSiteId, setSelectedSiteId] = useState<string>(() => lockedSiteId || visionSupervisors[0]?.id || "");
  const effectiveSiteId = lockedSiteId || (visionSupervisors.some((s) => s.id === selectedSiteId) ? selectedSiteId : visionSupervisors[0]?.id || "");
  const activeSite = visionSupervisors.find((s) => s.id === effectiveSiteId) ?? null;
  const activeSummary = summaries.find((s) => s.siteId === effectiveSiteId) ?? null;

  const [subTab, setSubTab] = useState<"bom" | "receipts" | "alerts">("bom");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [bomEdit, setBomEdit] = useState<VisionBomItem | "new" | null>(null);
  const [budgetCfgOpen, setBudgetCfgOpen] = useState(false);
  const [photoPreview, setPhotoPreview] = useState<{ photoId: string; title: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState("");

  const siteBom = useMemo(() => (vision.bom ?? []).filter((b) => b.siteId === effectiveSiteId), [vision.bom, effectiveSiteId]);
  const siteReceipts = useMemo(
    () => (vision.receipts ?? []).filter((r) => r.siteId === effectiveSiteId).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
    [vision.receipts, effectiveSiteId],
  );

  const deleteBomItem = async (item: VisionBomItem) => {
    setBusyId(item.id);
    setErr("");
    try {
      await call(`/api/vision/bom/${item.id}`, "DELETE");
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("Could not delete BOM item", "Hindi mabura ang item sa BOM"));
    } finally {
      setBusyId(null);
    }
  };

  const deleteReceipt = async (receipt: VisionReceipt) => {
    setBusyId(receipt.id);
    setErr("");
    try {
      await call(`/api/vision/receipts/${receipt.id}`, "DELETE");
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("Could not delete receipt", "Hindi mabura ang resibo"));
    } finally {
      setBusyId(null);
    }
  };

  if (visionSupervisors.length === 0) {
    return (
      <>
        <PageTitle kicker={t("ARC-VISION · Budget & BOM", "ARC-VISION · Badyet at BOM")} title={t("Site Budget Tracker", "Tracker ng Badyet ng Site")} showMobileLogo />
        <Empty icon={FileSpreadsheet}>
          {t("Create a project site first in Sites before uploading a Bill of Materials.", "Gumawa muna ng site bago mag-upload ng Bill of Materials.")}
        </Empty>
      </>
    );
  }

  const totalRemaining = Math.round((totalEstimated - totalActual) * 100) / 100;

  return (
    <>
      <PageTitle
        kicker={lockedSiteId ? `ARC-VISION · ${activeSite?.siteName || "Site"}` : `ARC-VISION · ${visionSupervisors.length} ${t("Project Sites", "Mga Site")}`}
        title={t("Budget Tracker & Receipt Scanner", "Badyet at Scanner ng Resibo")}
        showMobileLogo
        action={
          activeSite ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="flex h-10 items-center gap-1.5 rounded-xl bg-gold px-4 text-[13.5px] font-semibold text-on-accent shadow-sm transition hover:brightness-105"
              >
                <ScanLine size={15} /> {t("Scan Receipt", "I-scan ang Resibo")}
              </button>
              {isCeo && (
                <button
                  type="button"
                  onClick={() => setUploadOpen(true)}
                  className="flex h-10 items-center gap-1.5 rounded-xl border border-line/50 bg-hero px-4 text-[13.5px] font-semibold text-on-hero shadow-sm transition hover:brightness-110"
                >
                  <Upload size={15} className="text-gold" /> {t("Upload BOM", "Mag-upload ng BOM")}
                </button>
              )}
            </div>
          ) : undefined
        }
      />

      {/* Executive Portfolio Summary (CEO view across all sites) */}
      {!lockedSiteId && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label={t("Total Est. Budget", "Kabuuang Badyet")} value={fmtMoney(totalEstimated, cur, 0)} sub={`${summaries.length} ${t("project sites", "na site")}`} />
            <Stat label={t("Actual Spent", "Aktwal na Nagastos")} value={fmtMoney(totalActual, cur, 0)} sub={`${(vision.receipts ?? []).length} ${t("receipts logged", "resibong naitala")}`} tone="gold" />
            <Stat
              label={totalRemaining < 0 ? t("Total Overspent", "Labis na Nagastos") : t("Remaining", "Natitira")}
              value={fmtMoney(Math.abs(totalRemaining), cur, 0)}
              sub={totalEstimated > 0 ? `${Math.round((totalActual / totalEstimated) * 100)}% ${t("utilized", "nagamit")}` : t("No BOM uploaded", "Wala pang BOM")}
              tone={totalRemaining < 0 ? "clay" : "gold"}
            />
            <Stat
              label={t("Budget Alerts", "Mga Abiso sa Badyet")}
              value={overBudget.length + warnings.length}
              sub={`${overBudget.length} ${t("over", "sobra")} · ${warnings.length} ${t("near limit", "malapit")}`}
              tone={overBudget.length > 0 || warnings.length > 0 ? "clay" : "gold"}
            />
          </div>

          <SectionTitle>{t("Monitor Sites (Select a Site)", "Pumili ng Site")}</SectionTitle>
          <div className="grid gap-3 md:grid-cols-2">
            {summaries.map((s) => {
              const selected = s.siteId === effectiveSiteId;
              const barPct = Math.min(100, Math.max(0, s.utilizationPct));
              return (
                <button
                  key={s.siteId}
                  type="button"
                  onClick={() => setSelectedSiteId(s.siteId)}
                  className={cx(
                    "rounded-[22px] border bg-surface p-4 text-left transition",
                    selected ? "border-gold ring-1 ring-gold" : "border-line hover:bg-fg/[0.03]",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[15.5px] font-bold">{s.siteName}</p>
                      <p className="text-[12.5px] text-muted">
                        Manager: {s.supervisorName} · {s.bomCount} BOM · {s.receiptCount} {t("receipts", "resibo")}
                      </p>
                    </div>
                    <BudgetStatusBadge status={s.status} pct={s.utilizationPct} />
                  </div>
                  <div className="mt-3 flex items-baseline justify-between font-mono text-[12px]">
                    <span>
                      {t("Spent:", "Nagastos:")} <strong className="text-fg">{fmtMoney(s.actualSpent, cur, 0)}</strong>
                    </span>
                    <span className="text-muted">
                      {t("Est:", "Tantya:")} <strong className="text-fg">{fmtMoney(s.estimatedBudget, cur, 0)}</strong>
                    </span>
                  </div>
                  <div className="relative mt-2 h-2.5 overflow-hidden rounded-full bg-fg/[0.08]">
                    <div
                      className={cx(
                        "h-full rounded-full transition-all",
                        s.status === "over-budget" ? "bg-absent" : s.status === "warning" ? "bg-clay" : "bg-gold",
                      )}
                      style={{ width: `${barPct}%` }}
                    />
                    {s.estimatedBudget > 0 && (
                      <span
                        title={t(`Alert threshold (${s.warnPercent}%)`, `Limit ng abiso (${s.warnPercent}%)`)}
                        className="absolute bottom-0 top-0 w-0.5 bg-fg/40"
                        style={{ left: `${Math.min(99, s.warnPercent)}%` }}
                      />
                    )}
                  </div>
                  <p className="mt-1.5 text-[11px] text-muted">
                    {s.status === "over-budget"
                      ? t(
                          `Overspent by ${fmtMoney(s.actualSpent - s.estimatedBudget, cur, 0)}`,
                          `Lampas ng ${fmtMoney(s.actualSpent - s.estimatedBudget, cur, 0)}`,
                        )
                      : s.estimatedBudget > 0
                        ? t(
                            `${fmtMoney(s.remaining, cur, 0)} remaining before cap`,
                            `${fmtMoney(s.remaining, cur, 0)} ang natitira sa badyet`,
                          )
                        : t(
                            "Upload a BOM or set an estimated budget to track spending",
                            "Mag-upload ng BOM o maglagay ng badyet para masubaybayan ang gastos",
                          )}
                  </p>
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* Selected Site Detail */}
      {activeSite && activeSummary && (
        <div className="mt-5 space-y-4">
          <Card dark className="border-0 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-gold">
                  {t("Active Site Budget", "Aktibong Badyet ng Site")} · {activeSite.employeeNo}
                </p>
                <h2 className="mt-0.5 text-[22px] font-semibold tracking-tight">{activeSummary.siteName}</h2>
                <p className="text-[12px] text-on-hero/70">
                  {activeSite.siteAddress || t("Field Site", "Site sa Field")} ·{" "}
                  {t(`Alert at ${activeSummary.warnPercent}% of budget`, `Abiso sa ${activeSummary.warnPercent}% ng badyet`)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <BudgetStatusBadge status={activeSummary.status} pct={activeSummary.utilizationPct} />
                {isCeo && (
                  <button
                    type="button"
                    onClick={() => setBudgetCfgOpen(true)}
                    className="inline-flex items-center gap-1 rounded-full bg-on-hero/12 px-3 py-1.5 text-[12px] font-medium text-on-hero hover:bg-on-hero/20"
                  >
                    <Settings2 size={13} /> {t("Budget Cap", "Limit ng Badyet")}
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl bg-on-hero/8 p-3">
                <p className="text-[11px] text-on-hero/65">{t("Estimated Budget", "Tinatayang Badyet")}</p>
                <p className="mt-0.5 font-mono text-[18px] font-semibold">{fmtMoney(activeSummary.estimatedBudget, cur, 0)}</p>
                <p className="text-[10px] text-on-hero/55">
                  {activeSummary.hasExplicitBudget
                    ? `${t("BOM sum:", "Kabuuan ng BOM:")} ${fmtMoney(activeSummary.bomEstimatedTotal, cur, 0)}`
                    : t("Auto-summed from BOM", "Awtomatiko mula sa BOM")}
                </p>
              </div>
              <div className="rounded-2xl bg-on-hero/8 p-3">
                <p className="text-[11px] text-on-hero/65">{t("Actual Spent", "Aktwal na Nagastos")}</p>
                <p className="mt-0.5 font-mono text-[18px] font-semibold text-gold">{fmtMoney(activeSummary.actualSpent, cur, 0)}</p>
                <p className="text-[10px] text-on-hero/55">
                  {activeSummary.receiptCount} {t(`receipt${activeSummary.receiptCount === 1 ? "" : "s"}`, "resibo")}
                </p>
              </div>
              <div className="rounded-2xl bg-on-hero/8 p-3">
                <p className="text-[11px] text-on-hero/65">
                  {activeSummary.remaining < 0 ? t("Over Budget By", "Lampas sa Badyet nang") : t("Remaining", "Natitira")}
                </p>
                <p
                  className={cx(
                    "mt-0.5 font-mono text-[18px] font-semibold",
                    activeSummary.remaining < 0 ? "text-clay" : "text-on-hero",
                  )}
                >
                  {fmtMoney(Math.abs(activeSummary.remaining), cur, 0)}
                </p>
                <p className="text-[10px] text-on-hero/55">
                  {activeSummary.utilizationPct.toFixed(1)}% {t("of estimate", "ng badyet")}
                </p>
              </div>
              <div className="rounded-2xl bg-on-hero/8 p-3">
                <p className="text-[11px] text-on-hero/65">{t("Unbudgeted Spend", "Gastos na Wala sa BOM")}</p>
                <p className="mt-0.5 font-mono text-[18px] font-semibold">{fmtMoney(activeSummary.unbudgetedSpent, cur, 0)}</p>
                <p className="text-[10px] text-on-hero/55">
                  {activeSummary.unbudgetedLines.length}{" "}
                  {t(`non-BOM item${activeSummary.unbudgetedLines.length === 1 ? "" : "s"}`, "item na wala sa BOM")}
                </p>
              </div>
            </div>

            <div className="relative mt-4 h-3 overflow-hidden rounded-full bg-on-hero/15">
              <div
                className={cx(
                  "h-full rounded-full transition-all",
                  activeSummary.status === "over-budget"
                    ? "bg-absent"
                    : activeSummary.status === "warning"
                      ? "bg-clay"
                      : "bg-gold",
                )}
                style={{ width: `${Math.min(100, Math.max(0, activeSummary.utilizationPct))}%` }}
              />
              {activeSummary.estimatedBudget > 0 && (
                <span
                  className="absolute bottom-0 top-0 w-0.5 bg-on-hero/75"
                  style={{ left: `${Math.min(99, activeSummary.warnPercent)}%` }}
                />
              )}
            </div>
          </Card>

          <ErrorNote>{err}</ErrorNote>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Segmented
              value={subTab}
              onChange={setSubTab}
              options={[
                { value: "bom", label: `BOM (${siteBom.length})` },
                { value: "receipts", label: `${t("Receipts", "Mga Resibo")} (${siteReceipts.length})` },
                {
                  value: "alerts",
                  label: `${t("Flags", "Mga Babala")} (${activeSummary.overBudgetItems.length + activeSummary.unbudgetedLines.length})`,
                },
              ]}
            />
            {isCeo && subTab === "bom" && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setBomEdit("new")}
                  className="inline-flex items-center gap-1 rounded-full bg-fg/[0.07] px-3.5 py-2 text-[12px] font-semibold hover:bg-fg/12"
                >
                  <Plus size={14} /> {t("Add Material", "Magdagdag ng Materyales")}
                </button>
              </div>
            )}
          </div>

          {subTab === "bom" && (
            siteBom.length === 0 ? (
              <Empty icon={FileSpreadsheet}>
                {t(
                  `No Bill of Materials uploaded for ${activeSummary.siteName} yet.`,
                  `Wala pang naka-upload na Bill of Materials para sa ${activeSummary.siteName}.`,
                )}{" "}
                {isCeo
                  ? t("Click Upload BOM or Add Material to start tracking.", "Pindutin ang Mag-upload ng BOM o Magdagdag ng Materyales para magsimula.")
                  : t("Ask an executive to upload the site BOM.", "Humingi sa ehekutibo ng upload ng BOM para sa site.")}
              </Empty>
            ) : (
              <Card className="overflow-hidden p-0">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-[12px]">
                    <thead className="border-b border-line bg-fg/[0.03] font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
                      <tr>
                        <th className="px-4 py-3">{t("Material / Category", "Materyales / Kategorya")}</th>
                        <th className="px-3 py-3 text-right">{t("Est. Qty", "Tantyang Dami")}</th>
                        <th className="px-3 py-3 text-right">{t("Bought Qty", "Nabiling Dami")}</th>
                        <th className="px-3 py-3 text-right">{t("Est. Unit", "Presyo/Piraso")}</th>
                        <th className="px-3 py-3 text-right">{t("Est. Total", "Tantyang Kabuuan")}</th>
                        <th className="px-3 py-3 text-right">{t("Actual Spent", "Aktwal na Gastos")}</th>
                        <th className="px-3 py-3 text-right">{t("Variance", "Pagkakaiba")}</th>
                        {isCeo && <th className="px-3 py-3 text-right">{t("Actions", "Aksyon")}</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {activeSummary.itemBreakdown.map((row) => (
                        <tr key={row.item.id} className="hover:bg-fg/[0.02]">
                          <td className="px-4 py-3">
                            <p className="font-semibold text-fg">{row.item.itemName}</p>
                            <p className="text-[11px] text-muted">
                              {translateBomCategory(row.item.category, lang)}
                              {row.item.notes ? ` · ${row.item.notes}` : ""}
                            </p>
                          </td>
                          <td className="px-3 py-3 text-right font-mono">
                            {row.item.estimatedQty} <span className="text-muted">{row.item.unit}</span>
                          </td>
                          <td className={cx("px-3 py-3 text-right font-mono font-semibold", row.qtyOver ? "text-absent-ink" : "")}>
                            {row.actualQty} <span className="font-normal text-muted">{row.item.unit}</span>
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-muted">
                            {fmtMoney(row.item.estimatedUnitCost, cur, 2)}
                            {row.avgActualUnitPrice != null && (
                              <span className="block text-[10px] text-fg/70">
                                {t("avg", "prom.")} {fmtMoney(row.avgActualUnitPrice, cur, 2)}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-mono">{fmtMoney(row.item.estimatedTotal, cur, 0)}</td>
                          <td className="px-3 py-3 text-right font-mono font-semibold">{fmtMoney(row.actualSpent, cur, 0)}</td>
                          <td
                            className={cx(
                              "px-3 py-3 text-right font-mono font-semibold",
                              row.varianceCost < 0 ? "text-absent-ink" : "text-gold-ink",
                            )}
                          >
                            {row.varianceCost < 0 ? `−${fmtMoney(Math.abs(row.varianceCost), cur, 0)}` : `+${fmtMoney(row.varianceCost, cur, 0)}`}
                          </td>
                          {isCeo && (
                            <td className="px-3 py-3 text-right">
                              <div className="inline-flex gap-1">
                                <button
                                  type="button"
                                  onClick={() => setBomEdit(row.item)}
                                  className="rounded-full p-1.5 text-fg/65 hover:bg-fg/[0.08] hover:text-fg"
                                  title={t("Edit material", "I-edit ang materyales")}
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === row.item.id}
                                  onClick={() => deleteBomItem(row.item)}
                                  className="rounded-full p-1.5 text-absent-ink/75 hover:bg-absent/15"
                                  title={t("Delete material", "Burahin ang materyales")}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )
          )}

          {subTab === "receipts" && (
            siteReceipts.length === 0 ? (
              <Empty icon={Receipt}>
                {t(`No receipts scanned for ${activeSummary.siteName} yet. Click`, `Wala pang na-scan na resibo para sa ${activeSummary.siteName}. Pindutin ang`)}{" "}
                <strong>{t("Scan Receipt", "I-scan ang Resibo")}</strong>{" "}
                {t("to scan a hardware receipt and match it to the BOM.", "para i-scan ang resibo at itugma sa BOM.")}
              </Empty>
            ) : (
              <div className="space-y-3">
                {siteReceipts.map((r) => {
                  const matchedCount = r.items.filter((i) => i.matchedBomItemId).length;
                  return (
                    <Card key={r.id} className="p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-[15px] font-semibold">{r.vendor}</p>
                            {r.receiptNo && (
                              <span className="rounded-full bg-fg/[0.06] px-2 py-0.5 font-mono text-[10px] text-muted">
                                #{r.receiptNo}
                              </span>
                            )}
                          </div>
                          <p className="text-[12px] text-muted">
                            {fmtDate(r.date, { month: "short", day: "numeric", year: "numeric" })} · {t("Logged by", "Naitala ni")}{" "}
                            {r.recordedByName || t("Staff", "Tauhan")} · {matchedCount}/{r.items.length} {t("matched to BOM", "tumugma sa BOM")}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[16px] font-semibold text-gold-ink">{fmtMoney(r.totalAmount, cur, 2)}</span>
                          {r.photoId && (
                            <button
                              type="button"
                              onClick={() => setPhotoPreview({ photoId: r.photoId!, title: `${r.vendor} · ${fmtDate(r.date)}` })}
                              className="inline-flex items-center gap-1 rounded-full bg-fg/[0.07] px-2.5 py-1 text-[11px] font-medium hover:bg-fg/12"
                            >
                              <ImageIcon size={12} /> {t("Photo", "Larawan")}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === r.id}
                            onClick={() => deleteReceipt(r)}
                            className="rounded-full p-1.5 text-absent-ink/80 hover:bg-absent/15"
                            title={t("Delete receipt", "Burahin ang resibo")}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      <div className="mt-3 divide-y divide-line rounded-2xl bg-fg/[0.03] px-3">
                        {r.items.map((line) => (
                          <div key={line.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[12px]">
                            <div className="min-w-0 flex-1">
                              <p className="font-medium text-fg">{line.scannedName}</p>
                              <p className="text-[11px] text-muted">
                                {line.quantity} × {fmtMoney(line.unitPrice, cur, 2)} ·{" "}
                                {line.matchedBomName ? (
                                  <span className="font-medium text-gold-ink">
                                    {t("Matched BOM:", "Tumugma sa BOM:")} {line.matchedBomName}
                                    {line.matchScore ? ` (${Math.round(line.matchScore * 100)}%)` : ""}
                                  </span>
                                ) : (
                                  <span className="font-medium text-clay-ink">{t("Unbudgeted / Not in BOM", "Wala sa Badyet / Wala sa BOM")}</span>
                                )}
                              </p>
                            </div>
                            <span className="font-mono font-semibold">{fmtMoney(line.lineTotal, cur, 2)}</span>
                          </div>
                        ))}
                      </div>
                    </Card>
                  );
                })}
              </div>
            )
          )}

          {subTab === "alerts" && (
            <div className="space-y-4">
              {activeSummary.overBudgetItems.length === 0 && activeSummary.unbudgetedLines.length === 0 ? (
                <Empty icon={CheckCircle2}>
                  {t(
                    `No over-budget materials or unbudgeted receipt items on ${activeSummary.siteName}.`,
                    `Walang lagpas sa badyet o wala sa BOM na item sa ${activeSummary.siteName}.`,
                  )}
                </Empty>
              ) : (
                <>
                  {activeSummary.overBudgetItems.length > 0 && (
                    <Card className="p-4">
                      <SectionTitle>{t("BOM Materials Over Estimate", "Materyales na Lampas sa Tantya")} ({activeSummary.overBudgetItems.length})</SectionTitle>
                      <div className="space-y-2">
                        {activeSummary.overBudgetItems.map((row) => (
                          <div key={row.item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-absent/10 px-3.5 py-2.5 text-[12px]">
                            <div>
                              <p className="font-semibold text-absent-ink">{row.item.itemName}</p>
                              <p className="text-muted">
                                {t("Qty:", "Dami:")} {row.actualQty} / {row.item.estimatedQty} {row.item.unit} · {t("Cost:", "Gastos:")} {fmtMoney(row.actualSpent, cur, 0)} /{" "}
                                {fmtMoney(row.item.estimatedTotal, cur, 0)}
                              </p>
                            </div>
                            <span className="rounded-full bg-absent/20 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-absent-ink">
                              {row.varianceCost < 0
                                ? t(`Over by ${fmtMoney(Math.abs(row.varianceCost), cur, 0)}`, `Sobra ng ${fmtMoney(Math.abs(row.varianceCost), cur, 0)}`)
                                : t("Qty exceeded", "Lumampas sa dami")}
                            </span>
                          </div>
                        ))}
                      </div>
                    </Card>
                  )}

                  {activeSummary.unbudgetedLines.length > 0 && (
                    <Card className="p-4">
                      <SectionTitle>{t("Unbudgeted / Non-BOM Purchases", "Mga Biniling Wala sa BOM")} ({activeSummary.unbudgetedLines.length})</SectionTitle>
                      <div className="space-y-2">
                        {activeSummary.unbudgetedLines.map((u) => (
                          <div key={u.line.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-clay/12 px-3.5 py-2.5 text-[12px]">
                            <div>
                              <p className="font-semibold text-clay-ink">{u.line.scannedName}</p>
                              <p className="text-muted">
                                {u.vendor} · {fmtDate(u.date)} · {u.line.quantity} × {fmtMoney(u.line.unitPrice, cur, 2)}
                              </p>
                            </div>
                            <span className="font-mono font-semibold text-clay-ink">{fmtMoney(u.line.lineTotal, cur, 2)}</span>
                          </div>
                        ))}
                      </div>
                    </Card>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {uploadOpen && activeSite && <UploadBomSheet site={activeSite} currency={cur} onClose={() => setUploadOpen(false)} />}
      {scannerOpen && activeSite && activeSummary && (
        <ReceiptScannerSheet
          site={activeSite}
          bomItems={siteBom}
          summary={activeSummary}
          currency={cur}
          onClose={() => setScannerOpen(false)}
        />
      )}
      {bomEdit && activeSite && (
        <BomItemSheet site={activeSite} item={bomEdit === "new" ? null : bomEdit} onClose={() => setBomEdit(null)} />
      )}
      {budgetCfgOpen && activeSite && activeSummary && (
        <BudgetSettingsSheet site={activeSite} summary={activeSummary} currency={cur} onClose={() => setBudgetCfgOpen(false)} />
      )}
      {photoPreview && (
        <Sheet title={photoPreview.title} onClose={() => setPhotoPreview(null)} maxWidth="sm:max-w-lg">
          <ProofPhoto id={photoPreview.photoId} alt={photoPreview.title} className="max-h-[70vh] w-full rounded-2xl object-contain" />
        </Sheet>
      )}
    </>
  );
}

/* ---------- Upload BOM Sheet (CSV / TSV / JSON / Paste) ---------- */

function UploadBomSheet({ site, currency, onClose }: { site: VisionPerson; currency: string; onClose: () => void }) {
  const { call } = useStore();
  const { lang, t } = useLang();
  const fileRef = useRef<HTMLInputElement>(null);
  const [rawText, setRawText] = useState("");
  const [mode, setMode] = useState<"replace" | "append">("replace");
  const [customBudget, setCustomBudget] = useState(site.estimatedBudget ? String(site.estimatedBudget) : "");
  const [warnPct, setWarnPct] = useState(String(site.budgetWarnPercent ?? DEFAULT_BUDGET_WARN_PCT));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const preview = useMemo(() => parseBomFileText(rawText), [rawText]);
  const previewTotal = useMemo(() => preview.reduce((s, r) => s + r.estimatedTotal, 0), [preview]);

  const downloadTemplate = () => {
    const blob = new Blob([BOM_CSV_TEMPLATE], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(site.siteName || site.name).toLowerCase().replace(/[^a-z0-9]+/g, "-")}-bom-template.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const submit = async () => {
    if (preview.length === 0) return setErr(t("Upload a CSV/JSON file or paste BOM rows first.", "Mag-upload muna ng CSV/JSON o mag-paste ng BOM."));
    setBusy(true);
    setErr("");
    try {
      await call("/api/vision/bom/import", "POST", {
        siteId: site.id,
        mode,
        items: preview,
        ...(customBudget.trim() ? { estimatedBudget: Number(customBudget) || 0 } : {}),
        budgetWarnPercent: Number(warnPct) || DEFAULT_BUDGET_WARN_PCT,
      });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("Could not import BOM", "Hindi ma-import ang BOM"));
      setBusy(false);
    }
  };

  return (
    <Sheet title={`${t("Upload BOM", "Mag-upload ng BOM")} · ${site.siteName || site.name}`} onClose={onClose} maxWidth="sm:max-w-2xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-full bg-hero px-4 py-2 text-[12px] font-semibold text-on-hero hover:brightness-110"
          >
            <Upload size={14} className="text-gold" /> {t("Choose CSV / JSON File", "Pumili ng CSV / JSON File")}
          </button>
          <button
            type="button"
            onClick={downloadTemplate}
            className="inline-flex items-center gap-1.5 rounded-full bg-fg/[0.07] px-3.5 py-2 text-[12px] font-semibold hover:bg-fg/12"
          >
            <Download size={14} /> {t("Download CSV Template", "I-download ang Template")}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.tsv,.txt,.json,text/csv,application/json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setRawText(await f.text());
              setErr("");
            }}
          />
        </div>

        <Field
          label={t(
            "Or paste BOM rows from Excel / Google Sheets (Item, Category, Unit, Qty, Unit Cost, Total)",
            "O i-paste ang mga hilera ng BOM mula sa Excel / Sheets (Item, Kategorya, Unit, Dami, Presyo, Kabuuan)",
          )}
        >
          <textarea
            rows={5}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={BOM_CSV_TEMPLATE}
            className={cx(inputCls, "font-mono text-[12px]")}
          />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label={t("Import mode", "Paraan ng pag-import")}>
            <select value={mode} onChange={(e) => setMode(e.target.value as "replace" | "append")} className={inputCls}>
              <option value="replace">{t("Replace existing site BOM", "Palitan ang kasalukuyang BOM")}</option>
              <option value="append">{t("Append to existing BOM", "Idagdag sa kasalukuyang BOM")}</option>
            </select>
          </Field>
          <Field label={`${t("Site budget cap (optional,", "Limit ng badyet (opsyonal,")} ${currency})`}>
            <input
              type="number"
              min={0}
              step="any"
              value={customBudget}
              onChange={(e) => setCustomBudget(e.target.value)}
              placeholder={previewTotal > 0 ? `${t("Auto", "Awtomatiko")} (${previewTotal})` : t("Auto from BOM", "Awtomatiko sa BOM")}
              className={cx(inputCls, "font-mono")}
            />
          </Field>
          <Field label={t("Alert warning at (%)", "Babala sa (%)")}>
            <input
              type="number"
              min={10}
              max={100}
              value={warnPct}
              onChange={(e) => setWarnPct(e.target.value)}
              className={cx(inputCls, "font-mono")}
            />
          </Field>
        </div>

        {preview.length > 0 && (
          <div className="rounded-2xl border border-line bg-fg/[0.02] p-3">
            <div className="mb-2 flex items-center justify-between text-[12px]">
              <span className="font-semibold">
                {t(`Preview (${preview.length} materials parsed)`, `Silip (${preview.length} materyales na nabasa)`)}
              </span>
              <span className="font-mono font-semibold text-gold-ink">
                {t("Est. Total:", "Tantyang Kabuuan:")} {fmtMoney(previewTotal, currency, 2)}
              </span>
            </div>
            <div className="max-h-44 overflow-y-auto divide-y divide-line text-[11px]">
              {preview.slice(0, 30).map((row: ParsedBomRow, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="truncate font-medium">
                    {row.itemName} <span className="text-muted">({translateBomCategory(row.category, lang)})</span>
                  </span>
                  <span className="shrink-0 font-mono text-muted">
                    {row.estimatedQty} {row.unit} × {fmtMoney(row.estimatedUnitCost, currency, 0)} ={" "}
                    <strong className="text-fg">{fmtMoney(row.estimatedTotal, currency, 0)}</strong>
                  </span>
                </div>
              ))}
              {preview.length > 30 && (
                <p className="pt-1.5 text-center text-muted">
                  + {preview.length - 30} {t("more rows…", "pang hilera…")}
                </p>
              )}
            </div>
          </div>
        )}

        <ErrorNote>{err}</ErrorNote>

        <PrimaryButton tone="gold" disabled={busy || preview.length === 0} onClick={submit}>
          {busy
            ? t("Importing BOM…", "Ini-import ang BOM…")
            : t(`Import ${preview.length} BOM Material${preview.length === 1 ? "" : "s"}`, `I-import ang ${preview.length} Materyales`)}
        </PrimaryButton>
      </div>
    </Sheet>
  );
}

/* ---------- Single BOM Item Add / Edit Sheet ---------- */

function BomItemSheet({ site, item, onClose }: { site: VisionPerson; item: VisionBomItem | null; onClose: () => void }) {
  const { call } = useStore();
  const { lang, t } = useLang();
  const [itemName, setItemName] = useState(item?.itemName ?? "");
  const [category, setCategory] = useState(item?.category ?? "Masonry & Concrete");
  const [unit, setUnit] = useState(item?.unit ?? "pcs");
  const [qty, setQty] = useState(item ? String(item.estimatedQty) : "1");
  const [unitCost, setUnitCost] = useState(item ? String(item.estimatedUnitCost) : "");
  const [notes, setNotes] = useState(item?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const total = Math.round((Number(qty) || 0) * (Number(unitCost) || 0) * 100) / 100;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemName.trim()) return setErr(t("Enter a material name.", "Ilagay ang pangalan ng materyales."));
    setBusy(true);
    setErr("");
    try {
      const payload = {
        siteId: site.id,
        itemName: itemName.trim(),
        category,
        unit: unit.trim() || "pcs",
        estimatedQty: Number(qty) || 0,
        estimatedUnitCost: Number(unitCost) || 0,
        estimatedTotal: total,
        notes: notes.trim(),
      };
      if (item) await call(`/api/vision/bom/${item.id}`, "PATCH", payload);
      else await call("/api/vision/bom", "POST", payload);
      onClose();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : t("Could not save BOM item", "Hindi ma-save ang item sa BOM"));
      setBusy(false);
    }
  };

  return (
    <Sheet title={item ? t("Edit BOM Material", "I-edit ang Materyales") : t("Add BOM Material", "Magdagdag sa BOM")} onClose={onClose} maxWidth="sm:max-w-md">
      <form onSubmit={save} className="space-y-3.5">
        <Field label={t("Material name", "Pangalan ng materyales")}>
          <input required value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder={t("e.g. Portland Cement (40kg)", "hal. Portland Cement (40kg)")} className={inputCls} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("Category", "Kategorya")}>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
              {BOM_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {translateBomCategory(c, lang)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("Unit", "Yunit")}>
            <input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder={t("bags, pcs, sheets…", "sako, piraso, sheet…")} className={inputCls} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("Estimated quantity", "Tantyang dami")}>
            <input type="number" min={0} step="any" value={qty} onChange={(e) => setQty(e.target.value)} className={cx(inputCls, "font-mono")} />
          </Field>
          <Field label={t("Estimated unit cost", "Presyo bawat yunit")}>
            <input type="number" min={0} step="any" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} className={cx(inputCls, "font-mono")} />
          </Field>
        </div>
        <Field label={t("Notes (optional)", "Mga tala (opsyonal)")}>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("Specs, brand, grade…", "Klase, brand, sukat…")} className={inputCls} />
        </Field>
        <p className="rounded-2xl bg-fg/[0.04] px-3.5 py-2 font-mono text-[12px]">
          {t("Estimated Line Total:", "Tantyang Kabuuan:")}{" "}
          <strong>{total.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
        </p>
        <ErrorNote>{err}</ErrorNote>
        <PrimaryButton type="submit" tone="gold" disabled={busy}>
          {busy ? t("Saving…", "Sine-save…") : item ? t("Save changes", "I-save ang pagbabago") : t("Add to BOM", "Idagdag sa BOM")}
        </PrimaryButton>
      </form>
    </Sheet>
  );
}

/* ---------- Site Budget Cap & Alert Threshold Sheet ---------- */

function BudgetSettingsSheet({
  site,
  summary,
  currency,
  onClose,
}: {
  site: VisionPerson;
  summary: SiteBudgetSummary;
  currency: string;
  onClose: () => void;
}) {
  const { call } = useStore();
  const { t } = useLang();
  const [estimatedBudget, setEstimatedBudget] = useState(site.estimatedBudget ? String(site.estimatedBudget) : "");
  const [warnPercent, setWarnPercent] = useState(String(summary.warnPercent));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await call(`/api/vision/sites/${site.id}/budget`, "POST", {
        estimatedBudget: estimatedBudget.trim() ? Number(estimatedBudget) || 0 : 0,
        budgetWarnPercent: Number(warnPercent) || DEFAULT_BUDGET_WARN_PCT,
      });
      onClose();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : t("Could not update budget settings", "Hindi ma-update ang badyet"));
      setBusy(false);
    }
  };

  return (
    <Sheet title={`${t("Budget Settings", "Mga Setting ng Badyet")} · ${summary.siteName}`} onClose={onClose} maxWidth="sm:max-w-md">
      <form onSubmit={save} className="space-y-4">
        <Field
          label={t(
            `Estimated Site Budget (${currency}) — leave blank to auto-sum BOM (${fmtMoney(summary.bomEstimatedTotal, currency, 0)})`,
            `Tinatayang Badyet (${currency}) — iwanang blangko para awtomatikong kunin sa BOM (${fmtMoney(summary.bomEstimatedTotal, currency, 0)})`,
          )}
        >
          <input
            type="number"
            min={0}
            step="any"
            value={estimatedBudget}
            onChange={(e) => setEstimatedBudget(e.target.value)}
            placeholder={String(summary.bomEstimatedTotal || 0)}
            className={cx(inputCls, "font-mono")}
          />
        </Field>
        <Field label={t("Executive Warning Notifier Threshold (%)", "Antas ng Babala sa Badyet (%)")}>
          <input
            type="number"
            min={10}
            max={100}
            value={warnPercent}
            onChange={(e) => setWarnPercent(e.target.value)}
            className={cx(inputCls, "font-mono")}
          />
        </Field>
        <p className="text-[12px] text-muted">
          {t("Executives will see a", "Makikita ng ehekutibo ang abisong")}{" "}
          <strong>{t("Near Limit", "Malapit sa Limit")}</strong>{" "}
          {t(`alert once actual spend reaches ${warnPercent || 80}% of the budget, and an`, `kapag umabot sa ${warnPercent || 80}% ang gastos, at`)}{" "}
          <strong>{t("Over Budget", "Lagpas sa Badyet")}</strong> {t("alert past 100%.", "kapag lumampas sa 100%.")}
        </p>
        <ErrorNote>{err}</ErrorNote>
        <PrimaryButton type="submit" tone="gold" disabled={busy}>
          {busy ? t("Saving…", "Sine-save…") : t("Save Budget Settings", "I-save ang Badyet")}
        </PrimaryButton>
      </form>
    </Sheet>
  );
}

/* ---------- Receipt Scanner Sheet (Camera OCR + Upload + BOM Matcher) ---------- */

function ReceiptScannerSheet({
  site,
  bomItems,
  summary,
  currency,
  onClose,
}: {
  site: VisionPerson;
  bomItems: VisionBomItem[];
  summary: SiteBudgetSummary;
  currency: string;
  onClose: () => void;
}) {
  const { call } = useStore();
  const { lang, t } = useLang();
  const [mode, setMode] = useState<"camera" | "upload" | "manual">("upload");
  const cam = useCamera("environment");
  const fileRef = useRef<HTMLInputElement>(null);

  const [photo, setPhoto] = useState<string>("");
  const [scanning, setScanning] = useState(false);
  const [scanPct, setScanPct] = useState(0);
  const [scanStatus, setScanStatus] = useState("");
  const [rawText, setRawText] = useState("");
  const [showRaw, setShowRaw] = useState(false);

  const [vendor, setVendor] = useState("");
  const [date, setDate] = useState(todayKey());
  const [receiptNo, setReceiptNo] = useState("");
  const [items, setItems] = useState<VisionReceiptLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const runOcr = async (dataUrl: string) => {
    setErr("");
    setScanning(true);
    setScanPct(5);
    setScanStatus("Preparing receipt…");
    try {
      const compressed = await compressReceiptPhoto(dataUrl);
      setPhoto(compressed);
      const parsed = await scanReceiptImage(compressed, bomItems, (pct, st) => {
        setScanPct(pct);
        setScanStatus(st);
      });
      setRawText(parsed.rawText);
      if (parsed.vendor) setVendor(parsed.vendor);
      if (parsed.date) setDate(parsed.date);
      if (parsed.receiptNo) setReceiptNo(parsed.receiptNo);
      if (parsed.items.length > 0) {
        setItems(parsed.items);
      } else {
        setItems([
          { id: `rl-${uid()}`, scannedName: "", quantity: 1, unitPrice: 0, lineTotal: 0 },
        ]);
        setErr(
          t(
            "OCR read the receipt text, but couldn't auto-split line items. Review raw OCR text or enter items below.",
            "Nabasa ng OCR ang resibo pero hindi maihiwalay ang bawat item. Suriin ang teksto o ilagay ang mga item sa ibaba.",
          ),
        );
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("Could not scan receipt image", "Hindi ma-scan ang larawan ng resibo"));
    } finally {
      setScanning(false);
    }
  };

  const captureFromCamera = () => {
    const v = cam.videoRef.current;
    if (!v || !v.videoWidth) {
      setErr(t("Camera not ready yet. You can also switch to Upload Photo.", "Hindi pa handa ang camera. Puwede ring lumipat sa Mag-upload ng Larawan."));
      return;
    }
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
    void runOcr(c.toDataURL("image/jpeg", 0.9));
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") void runOcr(reader.result);
    };
    reader.readAsDataURL(f);
  };

  const parseManualText = () => {
    const parsed = parseReceiptOcrText(rawText, bomItems);
    if (parsed.vendor && !vendor) setVendor(parsed.vendor);
    if (parsed.date) setDate(parsed.date);
    if (parsed.receiptNo && !receiptNo) setReceiptNo(parsed.receiptNo);
    if (parsed.items.length === 0) {
      setErr(
        t(
          "No priced items detected. Use format like: '10 Portland Cement 40kg 265.00' or add rows below.",
          "Walang nakitang item na may presyo. Gamitin ang format na: '10 Portland Cement 40kg 265.00' o magdagdag sa ibaba.",
        ),
      );
      return;
    }
    setErr("");
    setItems(parsed.items);
  };

  const updateLine = (id: string, patch: Partial<VisionReceiptLine>, autoMatchName = false) => {
    setItems((prev) =>
      prev.map((line) => {
        if (line.id !== id) return line;
        const next: VisionReceiptLine = { ...line, ...patch };
        if (patch.quantity !== undefined || patch.unitPrice !== undefined) {
          next.lineTotal = Math.round(next.quantity * next.unitPrice * 100) / 100;
        }
        if (autoMatchName && next.scannedName.trim().length >= 2) {
          const m = matchReceiptItemToBom(next.scannedName, bomItems);
          next.matchedBomItemId = m?.item.id;
          next.matchedBomName = m?.item.itemName;
          next.matchScore = m?.score;
        }
        return next;
      }),
    );
  };

  const addEmptyLine = () => {
    setItems((prev) => [...prev, { id: `rl-${uid()}`, scannedName: "", quantity: 1, unitPrice: 0, lineTotal: 0 }]);
  };

  const removeLine = (id: string) => {
    setItems((prev) => prev.filter((l) => l.id !== id));
  };

  const receiptTotal = Math.round(items.reduce((s, l) => s + (Number(l.lineTotal) || 0), 0) * 100) / 100;
  const projectedSpent = Math.round((summary.actualSpent + receiptTotal) * 100) / 100;
  const projectedPct = summary.estimatedBudget > 0 ? Math.round((projectedSpent / summary.estimatedBudget) * 1000) / 10 : 0;

  const saveReceipt = async () => {
    const valid = items.filter((l) => l.scannedName.trim().length > 0 && l.lineTotal > 0);
    if (valid.length === 0) return setErr(t("Add at least one item with a name and price.", "Magdagdag ng kahit isang item na may pangalan at presyo."));
    setBusy(true);
    setErr("");
    try {
      await call("/api/vision/receipts", "POST", {
        siteId: site.id,
        date,
        vendor: vendor.trim() || t("Hardware Supplier", "Tindahan ng Hardware"),
        receiptNo: receiptNo.trim() || undefined,
        photo: photo || undefined,
        rawOcrText: rawText || undefined,
        items: valid.map((l) => ({
          scannedName: l.scannedName.trim(),
          quantity: Number(l.quantity) || 1,
          unitPrice: Number(l.unitPrice) || 0,
          lineTotal: Number(l.lineTotal) || 0,
          matchedBomItemId: l.matchedBomItemId || "__none__",
          matchScore: l.matchScore,
        })),
      });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("Could not save receipt", "Hindi ma-save ang resibo"));
      setBusy(false);
    }
  };

  return (
    <Sheet title={`${t("Receipt Scanner", "Scanner ng Resibo")} · ${summary.siteName}`} onClose={onClose} maxWidth="sm:max-w-2xl">
      <div className="space-y-4">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: "upload", label: t("Upload Photo", "Mag-upload") },
            { value: "camera", label: t("Live Camera", "Camera") },
            { value: "manual", label: t("Paste / Manual", "I-paste / Manwal") },
          ]}
        />

        {mode === "upload" && (
          <div className="rounded-2xl border border-dashed border-line bg-fg/[0.02] p-5 text-center">
            <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleFilePick} />
            {photo ? (
              <div className="space-y-3">
                <img src={photo} alt={t("Scanned receipt", "Na-scan na resibo")} className="mx-auto max-h-48 rounded-xl object-contain ring-1 ring-line" />
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-fg/[0.08] px-4 py-2 text-[12px] font-semibold hover:bg-fg/14"
                >
                  <Upload size={14} /> {t("Scan Another Photo", "Mag-scan ng Ibang Larawan")}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <ScanLine size={28} className="mx-auto text-gold-ink" />
                <p className="text-[13px] font-medium">{t("Upload or snap a hardware receipt", "Mag-upload o kumuha ng larawan ng resibo")}</p>
                <p className="text-[11px] text-muted">
                  {t(
                    `On-device OCR extracts item names, quantities & prices and matches them against your ${bomItems.length} BOM materials.`,
                    `Kinukuha ng OCR ang pangalan, dami, at presyo ng mga item at itinutugma sa ${bomItems.length} materyales ng BOM.`,
                  )}
                </p>
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-gold px-4 py-2.5 text-[13px] font-semibold text-on-accent"
                >
                  <Upload size={15} /> {t("Select Receipt Image", "Pumili ng Larawan ng Resibo")}
                </button>
              </div>
            )}
          </div>
        )}

        {mode === "camera" && (
          <div className="space-y-2.5">
            <CameraFeed cam={cam} className="aspect-[4/3] w-full rounded-2xl">
              <div className="pointer-events-none absolute inset-4 rounded-2xl border-2 border-dashed border-gold/75" />
              <span className="absolute bottom-3 left-3 z-20 rounded-full bg-black/50 px-2.5 py-1 font-mono text-[10px] font-medium text-on-hero backdrop-blur">
                {t("Receipt OCR · Rear Camera", "OCR ng Resibo · Rear Camera")}
              </span>
            </CameraFeed>
            <PrimaryButton tone="gold" disabled={scanning || cam.state !== "live"} onClick={captureFromCamera}>
              <Camera size={16} /> {t("Capture & Scan Receipt", "Kunan at I-scan ang Resibo")}
            </PrimaryButton>
          </div>
        )}

        {mode === "manual" && (
          <div className="space-y-2">
            <Field label={t("Paste receipt text (optional) — or add items directly below", "I-paste ang teksto ng resibo (opsyonal) — o magdagdag ng item sa ibaba")}>
              <textarea
                rows={4}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={"WILCON DEPOT\n10 Portland Cement 40kg  265.00  2,650.00\n20 Deformed Steel Bar 10mm  198.00  3,960.00"}
                className={cx(inputCls, "font-mono text-[12px]")}
              />
            </Field>
            <button
              type="button"
              onClick={parseManualText}
              className="inline-flex items-center gap-1.5 rounded-full bg-hero px-4 py-2 text-[12px] font-semibold text-on-hero"
            >
              <Sparkles size={13} className="text-gold" /> {t("Parse & Match to BOM", "Basahin at Itugma sa BOM")}
            </button>
          </div>
        )}

        {scanning && (
          <div className="rounded-2xl bg-gold/15 p-3.5">
            <div className="flex items-center justify-between text-[12px] font-semibold text-gold-ink">
              <span className="inline-flex items-center gap-2">
                <Loader2 size={14} className="animate-spin" />{" "}
                {scanStatus
                  ? translateOcrStatus(scanStatus === "Preparing receipt…" ? "Enhancing receipt image…" : scanStatus, lang)
                  : t("Scanning receipt…", "Ini-scan ang resibo…")}
              </span>
              <span className="font-mono">{scanPct}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-gold/25">
              <div className="h-full rounded-full bg-gold transition-all" style={{ width: `${scanPct}%` }} />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label={t("Supplier / Store", "Tindahan / Supplier")}>
            <input value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder={t("e.g. Wilcon Depot", "hal. Wilcon Depot")} className={inputCls} />
          </Field>
          <Field label={t("Receipt Date", "Petsa ng Resibo")}>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={cx(inputCls, "font-mono")} />
          </Field>
          <Field label={t("OR / SI # (optional)", "OR / SI # (opsyonal)")}>
            <input value={receiptNo} onChange={(e) => setReceiptNo(e.target.value)} placeholder="SI-40912" className={cx(inputCls, "font-mono")} />
          </Field>
        </div>

        {/* Scanned / Editable Line Items + BOM Match */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              {t("Receipt Items & BOM Matches", "Mga Item sa Resibo at Tugma sa BOM")} ({items.length})
            </span>
            <div className="flex items-center gap-2">
              {rawText && (
                <button type="button" onClick={() => setShowRaw((s) => !s)} className="inline-flex items-center gap-1 text-[11px] font-medium text-muted hover:text-fg">
                  <FileText size={12} /> {showRaw ? t("Hide OCR text", "Itago ang OCR") : t("View OCR text", "Tingnan ang OCR")}
                </button>
              )}
              <button
                type="button"
                onClick={addEmptyLine}
                className="inline-flex items-center gap-1 rounded-full bg-fg/[0.07] px-3 py-1 text-[11px] font-semibold hover:bg-fg/12"
              >
                <Plus size={12} /> {t("Add Item", "Magdagdag")}
              </button>
            </div>
          </div>

          {showRaw && rawText && (
            <pre className="max-h-32 overflow-auto rounded-2xl bg-fg/[0.05] p-3 font-mono text-[10px] text-muted whitespace-pre-wrap">
              {rawText}
            </pre>
          )}

          {items.length === 0 ? (
            <p className="rounded-2xl bg-fg/[0.03] px-4 py-3 text-[12px] text-muted">
              {t("Scan a receipt photo above or click", "Mag-scan ng resibo sa itaas o pindutin ang")}{" "}
              <strong>{t("Add Item", "Magdagdag")}</strong>{" "}
              {t("to log materials and match them to your BOM.", "para itala ang mga materyales at itugma sa BOM.")}
            </p>
          ) : (
            <div className="space-y-2.5">
              {items.map((line) => {
                const matchedBom = bomItems.find((b) => b.id === line.matchedBomItemId);
                return (
                  <div key={line.id} className="space-y-2 rounded-2xl bg-fg/[0.03] p-3 ring-1 ring-line">
                    <div className="flex items-center gap-2">
                      <input
                        value={line.scannedName}
                        onChange={(e) => updateLine(line.id, { scannedName: e.target.value }, true)}
                        placeholder={t("Scanned item name", "Pangalan ng item")}
                        className={cx(inputCls, "py-2 text-[13px]")}
                      />
                      <button
                        type="button"
                        onClick={() => removeLine(line.id)}
                        className="shrink-0 rounded-full p-2 text-absent-ink/80 hover:bg-absent/15"
                        title={t("Remove line", "Tanggalin")}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <label className="text-[10px] font-medium text-muted">
                        {t("Qty", "Dami")}
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={line.quantity}
                          onChange={(e) => updateLine(line.id, { quantity: Number(e.target.value) || 0 })}
                          className={cx(inputCls, "mt-0.5 py-1.5 font-mono text-[12px]")}
                        />
                      </label>
                      <label className="text-[10px] font-medium text-muted">
                        {t("Unit Price", "Presyo/Piraso")} ({currency})
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={line.unitPrice}
                          onChange={(e) => updateLine(line.id, { unitPrice: Number(e.target.value) || 0 })}
                          className={cx(inputCls, "mt-0.5 py-1.5 font-mono text-[12px]")}
                        />
                      </label>
                      <label className="text-[10px] font-medium text-muted">
                        {t("Line Total", "Kabuuan")} ({currency})
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={line.lineTotal}
                          onChange={(e) => updateLine(line.id, { lineTotal: Number(e.target.value) || 0 })}
                          className={cx(inputCls, "mt-0.5 py-1.5 font-mono text-[12px] font-semibold")}
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cx(
                          "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold",
                          matchedBom ? "bg-gold/20 text-gold-ink" : "bg-clay/18 text-clay-ink",
                        )}
                      >
                        {matchedBom ? (
                          <>
                            <Check size={11} /> {t("BOM Match", "Tugma sa BOM")}
                            {line.matchScore ? ` · ${Math.round(line.matchScore * 100)}%` : ""}
                          </>
                        ) : (
                          <>
                            <AlertTriangle size={11} /> {t("Unbudgeted", "Wala sa BOM")}
                          </>
                        )}
                      </span>
                      <select
                        value={line.matchedBomItemId || "__none__"}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "__none__") {
                            updateLine(line.id, { matchedBomItemId: undefined, matchedBomName: undefined, matchScore: undefined });
                          } else {
                            const found = bomItems.find((b) => b.id === val);
                            updateLine(line.id, { matchedBomItemId: found?.id, matchedBomName: found?.itemName, matchScore: 1 });
                          }
                        }}
                        className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-2.5 py-1 text-[11px]"
                      >
                        <option value="__none__">{t("— Not in BOM (Unbudgeted Expense) —", "— Wala sa BOM (Gastos na Wala sa Badyet) —")}</option>
                        {bomItems.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.itemName} ({t("Est", "Tantya")}: {b.estimatedQty} {b.unit} @ {fmtMoney(b.estimatedUnitCost, currency, 0)})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Live Budget Impact Preview */}
        {receiptTotal > 0 && (
          <div
            className={cx(
              "rounded-2xl p-3.5 text-[12px]",
              summary.estimatedBudget > 0 && projectedSpent > summary.estimatedBudget
                ? "bg-absent/12 text-absent-ink"
                : summary.estimatedBudget > 0 && projectedPct >= summary.warnPercent
                  ? "bg-clay/15 text-clay-ink"
                  : "bg-gold/15 text-gold-ink",
            )}
          >
            <div className="flex items-center justify-between font-semibold">
              <span>{t("Receipt Total", "Kabuuan ng Resibo")}</span>
              <span className="font-mono text-[15px]">{fmtMoney(receiptTotal, currency, 2)}</span>
            </div>
            {summary.estimatedBudget > 0 && (
              <p className="mt-1 text-[11px]">
                {t("Projected site spend:", "Inaasahang kabuuang gastos:")}{" "}
                <strong>{fmtMoney(projectedSpent, currency, 0)}</strong> / {fmtMoney(summary.estimatedBudget, currency, 0)} ({projectedPct}%)
                {projectedSpent > summary.estimatedBudget
                  ? t(
                      ` — Exceeds budget by ${fmtMoney(projectedSpent - summary.estimatedBudget, currency, 0)}!`,
                      ` — Lalampas sa badyet nang ${fmtMoney(projectedSpent - summary.estimatedBudget, currency, 0)}!`,
                    )
                  : projectedPct >= summary.warnPercent
                    ? t(" — Triggers Near-Limit budget alert", " — Magti-trigger ng babalang Malapit sa Limit")
                    : t(" — Still on track", " — Nasa tamang badyet pa rin")}
              </p>
            )}
          </div>
        )}

        <ErrorNote>{err}</ErrorNote>

        <PrimaryButton tone="gold" disabled={busy || scanning || items.length === 0} onClick={saveReceipt}>
          {busy
            ? t("Saving receipt…", "Sine-save ang resibo…")
            : t(
                `Save Receipt & Update Budget (${fmtMoney(receiptTotal, currency, 2)})`,
                `I-save ang Resibo at Badyet (${fmtMoney(receiptTotal, currency, 2)})`,
              )}
        </PrimaryButton>
      </div>
    </Sheet>
  );
}
