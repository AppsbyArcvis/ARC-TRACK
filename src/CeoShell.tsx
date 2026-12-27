import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  HardHat,
  KeyRound,
  LayoutDashboard,
  QrCode,
  Receipt,
  RotateCcw,
  ScanFace,
  Settings as SettingsIcon,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wallet,
} from "lucide-react";
import { BadgeModal } from "./BadgeModal";
import { FaceEnrollModal } from "./FaceEnrollModal";
import {
  ceoAsCoreWorker,
  computePayroll,
  coreWorkedMinutes,
  fmtHours,
  fmtMoney,
  fmtTime,
  hasEnrolledBiometrics,
  todayKey,
  weekEndFor,
  weekLabel,
} from "./data";
import { useLang } from "./i18n";
import { useStore, type CeoWorkspace } from "./store";
import {
  Avatar,
  Card,
  cx,
  Field,
  inputCls,
  PageTitle,
  PrimaryButton,
  ResponsiveShell,
  SectionTitle,
  Segmented,
  Sheet,
  Stat,
  ToggleRow,
  useNow,
  type NavItem,
} from "./ui";
import { CoreOverview, CoreRequestsList, CoreTrackingTab, CoreWorkersTab } from "./core/CoreCeoViews";
import { CoreClockFlow } from "./core/CoreClockFlow";
import { CoreReports } from "./core/CoreReports";
import {
  VisionFinanceRequests,
  VisionOvertimeRequests,
  VisionOverview,
  VisionRequests,
  VisionTracker,
} from "./vision/VisionCeoViews";
import { BudgetAlertBanner, useSiteBudgetSummaries, VisionBudgetTab } from "./vision/VisionBudget";
import { PayrollTab } from "./vision/VisionPayroll";
import { VisionSitesTab, VisionWorkersTab } from "./vision/VisionPeople";

type AllTab = "home" | "approvals" | "settings";
type CoreTab = "overview" | "workers" | "tracking" | "requests" | "reports" | "settings";
type VisionTab = "overview" | "tracker" | "workers" | "sites" | "budget" | "requests" | "payroll" | "settings";

export function CeoShell() {
  const {
    settings,
    ceo,
    core,
    vision,
    visionSupervisors,
    ceoWorkspace,
    setCeoWorkspace,
    signOut,
  } = useStore();
  const { t } = useLang();

  const [allTab, setAllTab] = useState<AllTab>("home");
  const [coreTab, setCoreTab] = useState<CoreTab>("overview");
  const [visionTab, setVisionTab] = useState<VisionTab>("overview");
  const [ceoBadgeOpen, setCeoBadgeOpen] = useState(false);

  const corePending = core.requests.filter((r) => r.status === "pending").length;
  const visionOtPending = vision.overtime.filter((o) => o.status === "pending").length;
  const visionFinPending = vision.finance.filter((f) => f.status === "pending").length;
  const visionPending = visionOtPending + visionFinPending;
  const totalPending = corePending + visionPending;
  const { alerts: budgetAlerts } = useSiteBudgetSummaries();

  const navConfig = (() => {
    if (ceoWorkspace === "all") {
      const items: NavItem<AllTab>[] = [
        { key: "home", label: t("Command Center", "Command Center"), icon: LayoutDashboard },
        { key: "approvals", label: t("Approvals", "Mga Aprobasyon"), icon: ClipboardCheck, badge: totalPending || undefined },
        { key: "settings", label: t("Settings", "Mga Setting"), icon: SettingsIcon },
      ];
      return { items, active: allTab, onSelect: (k: AllTab) => setAllTab(k) };
    }
    if (ceoWorkspace === "core") {
      const items: NavItem<CoreTab>[] = [
        { key: "overview", label: t("CORE Home", "CORE Home"), shortLabel: "Home", icon: Building2 },
        { key: "workers", label: t("Workers", "Mga Tauhan"), icon: Users },
        { key: "tracking", label: t("Tracker", "Tracker"), icon: Activity },
        { key: "requests", label: t("Requests", "Mga Request"), shortLabel: t("Inbox", "Inbox"), icon: CalendarClock, badge: corePending || undefined },
        { key: "reports", label: t("Reports", "Mga Ulat"), icon: BarChart3 },
        { key: "settings", label: t("Settings", "Setting"), icon: SettingsIcon },
      ];
      return { items, active: coreTab, onSelect: (k: CoreTab) => setCoreTab(k) };
    }
    const items: NavItem<VisionTab>[] = [
      { key: "overview", label: t("VISION Home", "VISION Home"), shortLabel: "Home", icon: HardHat },
      { key: "tracker", label: "Tracker", icon: Activity },
      { key: "workers", label: t("Crew", "Tauhan"), icon: Users },
      { key: "sites", label: t("Sites", "Mga Site"), icon: Building2 },
      { key: "budget", label: t("Budget & BOM", "Badyet at BOM"), shortLabel: t("Budget", "Badyet"), icon: Receipt, badge: budgetAlerts.length || undefined },
      { key: "requests", label: t("Requests", "Mga Request"), shortLabel: "Inbox", icon: CalendarClock, badge: visionPending || undefined },
      { key: "payroll", label: "Payroll", icon: Wallet },
      { key: "settings", label: t("Settings", "Setting"), icon: SettingsIcon },
    ];
    return { items, active: visionTab, onSelect: (k: VisionTab) => setVisionTab(k) };
  })();

  const SwitcherPill = (
    <div className="grid grid-cols-3 gap-1 rounded-2xl bg-fg/[0.06] p-1">
      {(
        [
          { k: "all", label: t("All", "Lahat") },
          { k: "core", label: "CORE" },
          { k: "vision", label: "VISION" },
        ] as { k: CeoWorkspace; label: string }[]
      ).map((item) => {
        const active = ceoWorkspace === item.k;
        return (
          <button
            key={item.k}
            type="button"
            onClick={() => setCeoWorkspace(item.k)}
            className={cx(
              "rounded-xl py-1.5 font-mono text-[11px] font-semibold transition",
              active ? "bg-hero text-gold shadow-sm" : "text-fg/70 hover:text-fg",
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      <ResponsiveShell
        appName={settings.appName}
        companyName={settings.companyName}
        user={{
          name: ceo?.name ?? "Executive",
          subtitle: ceo?.position ?? "Administrator",
          kind: "ceo",
          photo: ceo?.avatarPhoto,
        }}
        navItems={navConfig.items as NavItem<string>[]}
        activeKey={navConfig.active}
        onSelect={navConfig.onSelect as (k: string) => void}
        showNav
        onSignOut={() => signOut()}
        workspaceSwitcher={SwitcherPill}
        sidebarFooter={
          ceo ? (
            <button
              type="button"
              onClick={() => setCeoBadgeOpen(true)}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-fg/[0.06] px-3 py-2 text-[12px] font-medium text-fg/80 hover:bg-fg/10"
            >
              <QrCode size={14} className="text-gold-ink" /> CEO QR ID Badge
            </button>
          ) : undefined
        }
      >
        {ceoWorkspace === "all" && allTab === "home" && (
          <CombinedHome
            onJumpCore={(t) => {
              setCeoWorkspace("core");
              if (t) setCoreTab(t);
            }}
            onJumpVision={(t) => {
              setCeoWorkspace("vision");
              if (t) setVisionTab(t);
            }}
            onOpenApprovals={() => setAllTab("approvals")}
          />
        )}
        {ceoWorkspace === "all" && allTab === "approvals" && <UnifiedApprovals />}
        {ceoWorkspace === "all" && allTab === "settings" && <UnifiedSettingsTab onShowCeoBadge={() => setCeoBadgeOpen(true)} />}

        {ceoWorkspace === "core" && coreTab === "overview" && <CoreOverview onNavigate={(t) => setCoreTab(t)} />}
        {ceoWorkspace === "core" && coreTab === "workers" && <CoreWorkersTab />}
        {ceoWorkspace === "core" && coreTab === "tracking" && <CoreTrackingTab />}
        {ceoWorkspace === "core" && coreTab === "requests" && <CoreRequestsPage />}
        {ceoWorkspace === "core" && coreTab === "reports" && <CoreReports />}
        {ceoWorkspace === "core" && coreTab === "settings" && <UnifiedSettingsTab onShowCeoBadge={() => setCeoBadgeOpen(true)} />}

        {ceoWorkspace === "vision" && visionTab === "overview" && <VisionOverview onNavigate={(t) => setVisionTab(t)} />}
        {ceoWorkspace === "vision" && visionTab === "tracker" && <VisionTracker />}
        {ceoWorkspace === "vision" && visionTab === "workers" && <VisionWorkersTab />}
        {ceoWorkspace === "vision" && visionTab === "sites" && <VisionSitesTab />}
        {ceoWorkspace === "vision" && visionTab === "budget" && <VisionBudgetTab />}
        {ceoWorkspace === "vision" && visionTab === "requests" && <VisionRequests />}
        {ceoWorkspace === "vision" && visionTab === "payroll" && (
          <PayrollTab workers={vision.people} supervisors={visionSupervisors} siteFilter />
        )}
        {ceoWorkspace === "vision" && visionTab === "settings" && <UnifiedSettingsTab onShowCeoBadge={() => setCeoBadgeOpen(true)} />}
      </ResponsiveShell>

      {ceoBadgeOpen && ceo && <BadgeModal subject={{ division: "ceo", ceo }} canReissue onClose={() => setCeoBadgeOpen(false)} />}
    </>
  );
}

function CombinedHome({
  onJumpCore,
  onJumpVision,
  onOpenApprovals,
}: {
  onJumpCore: (tab?: CoreTab) => void;
  onJumpVision: (tab?: VisionTab) => void;
  onOpenApprovals: () => void;
}) {
  const { settings, ceo, core, vision, visionWorkers, visionSupervisors } = useStore();
  const today = todayKey();
  const weekEnd = weekEndFor(today);
  const now = useNow(30000);
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const cur = settings.currency;
  const [ceoClockAction, setCeoClockAction] = useState<"in" | "out" | null>(null);

  const ceoWorker = useMemo(() => (ceo ? ceoAsCoreWorker(ceo) : null), [ceo]);
  const ceoRec = ceoWorker ? core.attendance.find((a) => a.workerId === ceoWorker.id && a.date === today) : undefined;

  const coreTodayRecs = core.attendance.filter((a) => a.date === today && a.timeIn != null);
  const visionTodayRecs = vision.attendance.filter((a) => a.date === today);
  const weeklyNet = vision.people.reduce((s, p) => s + computePayroll(p, weekEnd, vision, settings).net, 0);

  const corePending = core.requests.filter((r) => r.status === "pending").length;
  const visionOtPending = vision.overtime.filter((o) => o.status === "pending").length;
  const visionFinPending = vision.finance.filter((f) => f.status === "pending").length;
  const totalPending = corePending + visionOtPending + visionFinPending;

  return (
    <>
      <PageTitle kicker={`Single Sign-On · ${settings.companyName}`} title="Executive Command Center" showMobileLogo />

      <BudgetAlertBanner onOpenBudget={() => onJumpVision("budget")} compact />

      {ceoWorker && (
        <Card dark className="mb-4 flex flex-wrap items-center justify-between gap-4 border-0 p-5">
          <div className="flex min-w-0 items-center gap-3.5">
            <Avatar name={ceoWorker.name} kind="ceo" size={48} photo={ceoWorker.avatarPhoto} />
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-gold">CEO Daily Shift</p>
              <p className="truncate text-[17px] font-semibold">{ceoWorker.name}</p>
              <p className="text-[12px] text-on-hero/72">
                {ceoRec
                  ? ceoRec.timeOut != null
                    ? `Completed · ${fmtTime(ceoRec.timeIn)} – ${fmtTime(ceoRec.timeOut)}`
                    : `Clocked in at ${fmtTime(ceoRec.timeIn)} · ${fmtHours(coreWorkedMinutes(ceoRec, nowMins))} elapsed`
                  : "Not clocked in yet"}
              </p>
            </div>
          </div>
          {!ceoRec ? (
            <button type="button" onClick={() => setCeoClockAction("in")} className="rounded-full bg-gold px-4 py-2 text-[13px] font-semibold text-on-accent">
              Clock in
            </button>
          ) : ceoRec.timeOut == null ? (
            <button type="button" onClick={() => setCeoClockAction("out")} className="rounded-full bg-on-hero/15 px-4 py-2 text-[13px] font-semibold text-on-hero">
              Clock out
            </button>
          ) : (
            <span className="rounded-full bg-gold/20 px-3 py-1 font-mono text-[11px] font-semibold text-gold">Shift Complete</span>
          )}
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="CORE Today" value={coreTodayRecs.length} sub={`of ${core.workers.length} office & OJT`} tone="gold" />
        <Stat label="VISION Today" value={visionTodayRecs.length} sub={`across ${visionSupervisors.length} field sites`} tone="gold" />
        <Stat label="Week Payroll" value={fmtMoney(weeklyNet, cur, 0)} sub={weekLabel(weekEnd)} />
        <button type="button" onClick={onOpenApprovals} className="text-left">
          <Stat
            label="Approvals"
            value={totalPending}
            sub={`${corePending} leave · ${visionOtPending} OT · ${visionFinPending} finance`}
            tone={totalPending > 0 ? "clay" : "gold"}
          />
        </button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Card className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-fg/[0.06] px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em]">
                <Building2 size={12} className="text-gold-ink" /> ARC-CORE Division
              </span>
              <span className="font-mono text-[12px] text-muted">{core.workers.length} personnel</span>
            </div>
            <h3 className="mt-3 text-[19px] font-semibold">Office, Part-time &amp; OJT</h3>
            <p className="mt-1 text-[13px] text-muted">
              {core.workers.filter((w) => w.role === "ojt").length} OJT trainees · {corePending} pending attendance request{corePending === 1 ? "" : "s"}.
            </p>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <PrimaryButton tone="hero" className="flex-1 py-2.5 text-[13px]" onClick={() => onJumpCore("overview")}>
              Open ARC-CORE
            </PrimaryButton>
            <button type="button" onClick={() => onJumpCore("reports")} className="rounded-full bg-fg/[0.06] px-4 py-2.5 text-[12px] font-semibold hover:bg-fg/10">
              Reports
            </button>
          </div>
        </Card>

        <Card className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-gold/20 px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-gold-ink">
                <HardHat size={12} /> ARC-VISION Division
              </span>
              <span className="font-mono text-[12px] text-muted">
                {visionSupervisors.length} sites · {visionWorkers.length} crew
              </span>
            </div>
            <h3 className="mt-3 text-[19px] font-semibold">Sites, Overtime &amp; Payroll</h3>
            <p className="mt-1 text-[13px] text-muted">
              {visionOtPending} OT &amp; {visionFinPending} finance pending · {fmtMoney(weeklyNet, cur, 0)} net payroll this week.
            </p>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <PrimaryButton tone="gold" className="flex-1 py-2.5 text-[13px]" onClick={() => onJumpVision("overview")}>
              Open ARC-VISION
            </PrimaryButton>
            <button type="button" onClick={() => onJumpVision("budget")} className="rounded-full bg-fg/[0.06] px-4 py-2.5 text-[12px] font-semibold hover:bg-fg/10">
              Budget &amp; BOM
            </button>
            <button type="button" onClick={() => onJumpVision("payroll")} className="rounded-full bg-fg/[0.06] px-4 py-2.5 text-[12px] font-semibold hover:bg-fg/10">
              Payroll Sheet
            </button>
          </div>
        </Card>
      </div>

      {ceoClockAction && ceoWorker && (
        <CoreClockFlow
          initialMode={ceoClockAction}
          presetWorker={ceoWorker}
          lockToWorker
          isSelfPortal
          onClose={() => setCeoClockAction(null)}
        />
      )}
    </>
  );
}

function UnifiedApprovals() {
  const { core, vision } = useStore();
  const [scope, setScope] = useState<"core" | "overtime" | "cash-advance" | "loan">("core");
  const [onlyPending, setOnlyPending] = useState(true);

  const cCore = core.requests.filter((r) => r.status === "pending").length;
  const cOt = vision.overtime.filter((o) => o.status === "pending").length;
  const cCa = vision.finance.filter((f) => f.kind === "cash-advance" && f.status === "pending").length;
  const cLoan = vision.finance.filter((f) => f.kind === "loan" && f.status === "pending").length;

  return (
    <>
      <PageTitle
        kicker="Unified Approvals Inbox"
        title="CORE & VISION Requests"
        showMobileLogo
        action={
          <label className="flex items-center gap-2 rounded-full bg-surface px-3.5 py-2 text-[12px] font-medium text-fg/75 ring-1 ring-line">
            <input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} className="h-4 w-4 accent-[var(--gold)]" />
            Pending only
          </label>
        }
      />

      <Segmented
        value={scope}
        onChange={setScope}
        options={[
          { value: "core", label: "CORE Leave/Late", badge: cCore || undefined },
          { value: "overtime", label: "VISION OT", badge: cOt || undefined },
          { value: "cash-advance", label: "Cash Advance", badge: cCa || undefined },
          { value: "loan", label: "Loans", badge: cLoan || undefined },
        ]}
      />

      <div className="mt-4">
        {scope === "core" && <CoreRequestsList onlyPending={onlyPending} />}
        {scope === "overtime" && <VisionOvertimeRequests onlyPending={onlyPending} />}
        {(scope === "cash-advance" || scope === "loan") && <VisionFinanceRequests kind={scope} onlyPending={onlyPending} />}
      </div>
    </>
  );
}

function CoreRequestsPage() {
  const [onlyPending, setOnlyPending] = useState(true);
  return (
    <>
      <PageTitle
        kicker="ARC-CORE · Attendance Notices"
        title="Leave, Late & Absence"
        showMobileLogo
        action={
          <label className="flex items-center gap-2 rounded-full bg-surface px-3.5 py-2 text-[12px] font-medium text-fg/75 ring-1 ring-line">
            <input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} className="h-4 w-4 accent-[var(--gold)]" />
            Pending only
          </label>
        }
      />
      <CoreRequestsList onlyPending={onlyPending} />
    </>
  );
}

function UnifiedSettingsTab({ onShowCeoBadge }: { onShowCeoBadge: () => void }) {
  const {
    settings,
    ceo,
    core,
    visionWorkers,
    visionSupervisors,
    dbEngine,
    dbProvider,
    photoStorage,
    call,
    query,
    exportBackupJson,
    importBackupJson,
    factoryReset,
  } = useStore();

  const [orgForm, setOrgForm] = useState({
    appName: settings.appName,
    companyName: settings.companyName,
    stationCode: settings.stationCode,
    officeAddress: settings.officeAddress,
    emailDomain: settings.emailDomain,
    graceMinutes: settings.graceMinutes,
    ojtRequiredHours: settings.ojtRequiredHours,
    currency: settings.currency,
    workDaysPerWeek: settings.workDaysPerWeek,
    cashAdvanceWednesdayOnly: settings.cashAdvanceWednesdayOnly,
    requireFaceMatch: settings.requireFaceMatch,
    faceStrictness: settings.faceStrictness || "strict",
    requireLiveness: settings.requireLiveness !== false,
    autoEnrollFirstClock: settings.autoEnrollFirstClock,
    strictHardwareCamera: settings.strictHardwareCamera,
  });

  const [ceoForm, setCeoForm] = useState({
    name: ceo?.name ?? "",
    position: ceo?.position ?? "Chief Executive Officer",
    department: ceo?.department ?? "Executive Office",
    employeeNo: ceo?.employeeNo ?? "ARC-0001",
    email: ceo?.email ?? "",
    phone: ceo?.phone ?? "",
  });

  useEffect(() => {
    setOrgForm({
      appName: settings.appName,
      companyName: settings.companyName,
      stationCode: settings.stationCode,
      officeAddress: settings.officeAddress,
      emailDomain: settings.emailDomain,
      graceMinutes: settings.graceMinutes,
      ojtRequiredHours: settings.ojtRequiredHours,
      currency: settings.currency,
      workDaysPerWeek: settings.workDaysPerWeek,
      cashAdvanceWednesdayOnly: settings.cashAdvanceWednesdayOnly,
      requireFaceMatch: settings.requireFaceMatch,
      faceStrictness: settings.faceStrictness || "strict",
      requireLiveness: settings.requireLiveness !== false,
      autoEnrollFirstClock: settings.autoEnrollFirstClock,
      strictHardwareCamera: settings.strictHardwareCamera,
    });
  }, [settings]);

  useEffect(() => {
    if (!ceo) return;
    setCeoForm({
      name: ceo.name,
      position: ceo.position,
      department: ceo.department,
      employeeNo: ceo.employeeNo,
      email: ceo.email,
      phone: ceo.phone,
    });
  }, [ceo]);

  const [pinForm, setPinForm] = useState({ currentPin: "", newPin: "", confirmPin: "" });
  const [savingOrg, setSavingOrg] = useState(false);
  const [orgSaved, setOrgSaved] = useState("");
  const [orgErr, setOrgErr] = useState("");
  const [savingPin, setSavingPin] = useState(false);
  const [pinMsg, setPinMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [enrollingCeoFace, setEnrollingCeoFace] = useState(false);
  const [importMode, setImportMode] = useState<"replace" | "merge">("merge");
  const [confirmClearScope, setConfirmClearScope] = useState<"core" | "vision" | "both" | null>(null);
  const [resetModal, setResetModal] = useState(false);
  const [resetPin, setResetPin] = useState("");
  const [resetError, setResetError] = useState("");
  const [dataBusy, setDataBusy] = useState(false);
  const [backupMsg, setBackupMsg] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const handleSaveOrg = async () => {
    setSavingOrg(true);
    setOrgSaved("");
    setOrgErr("");
    try {
      await call("/api/settings", "PUT", { settings: orgForm, ceoProfile: ceoForm });
      setOrgSaved("All organization, policy & biometric settings saved.");
      setTimeout(() => setOrgSaved(""), 3500);
    } catch (err) {
      setOrgErr(err instanceof Error ? err.message : "Could not save settings");
    } finally {
      setSavingOrg(false);
    }
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinForm.newPin !== pinForm.confirmPin) {
      setPinMsg({ ok: false, text: "New passcodes do not match." });
      return;
    }
    setSavingPin(true);
    setPinMsg(null);
    try {
      await call("/api/settings", "PUT", { currentPin: pinForm.currentPin, newPin: pinForm.newPin });
      setPinForm({ currentPin: "", newPin: "", confirmPin: "" });
      setPinMsg({ ok: true, text: "Administrator passcode updated." });
    } catch (err) {
      setPinMsg({ ok: false, text: err instanceof Error ? err.message : "Failed to update passcode" });
    } finally {
      setSavingPin(false);
    }
  };

  const handleExport = async () => {
    setDataBusy(true);
    setBackupMsg("");
    try {
      const json = await exportBackupJson();
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${settings.appName.toLowerCase()}-backup-${todayKey()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setBackupMsg("Unified backup exported.");
    } finally {
      setDataBusy(false);
    }
  };

  const engineLabel =
    dbEngine === "device"
      ? "Browser IndexedDB"
      : dbProvider === "supabase" && photoStorage === "supabase-storage"
        ? "Supabase Postgres + Storage"
        : dbProvider === "supabase"
          ? "Supabase PostgreSQL"
          : dbEngine === "postgres" && photoStorage === "supabase-storage"
            ? "PostgreSQL + Supabase Storage"
            : dbEngine === "postgres"
              ? "PostgreSQL (Shared Vault)"
              : photoStorage === "supabase-storage"
                ? "SQLite + Supabase Storage"
                : "SQLite WAL Database";

  return (
    <>
      <PageTitle kicker="Unified Settings · CORE + VISION" title="Workspace & Security" showMobileLogo />

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Organization & Division Policy */}
        <Card className="space-y-4 p-5">
          <h3 className="text-[16px] font-semibold">Organization &amp; Division Policies</h3>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Platform name">
              <input value={orgForm.appName} onChange={(e) => setOrgForm({ ...orgForm, appName: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Company name">
              <input value={orgForm.companyName} onChange={(e) => setOrgForm({ ...orgForm, companyName: e.target.value })} className={inputCls} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Station code">
              <input value={orgForm.stationCode} onChange={(e) => setOrgForm({ ...orgForm, stationCode: e.target.value.toUpperCase() })} className={cx(inputCls, "font-mono")} />
            </Field>
            <Field label="Email domain (CORE)">
              <input value={orgForm.emailDomain} onChange={(e) => setOrgForm({ ...orgForm, emailDomain: e.target.value })} className={inputCls} />
            </Field>
          </div>
          <Field label="Office address">
            <input value={orgForm.officeAddress} onChange={(e) => setOrgForm({ ...orgForm, officeAddress: e.target.value })} className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Grace (min)">
              <input type="number" min={0} max={60} value={orgForm.graceMinutes} onChange={(e) => setOrgForm({ ...orgForm, graceMinutes: Math.max(0, Number(e.target.value) || 0) })} className={cx(inputCls, "font-mono")} />
            </Field>
            <Field label="OJT Hours">
              <input type="number" min={1} value={orgForm.ojtRequiredHours} onChange={(e) => setOrgForm({ ...orgForm, ojtRequiredHours: Math.max(1, Number(e.target.value) || 600) })} className={cx(inputCls, "font-mono")} />
            </Field>
            <Field label="Currency">
              <input value={orgForm.currency} onChange={(e) => setOrgForm({ ...orgForm, currency: e.target.value || "₱" })} className={cx(inputCls, "font-mono")} />
            </Field>
            <Field label="Days/Wk">
              <input type="number" min={1} max={7} value={orgForm.workDaysPerWeek} onChange={(e) => setOrgForm({ ...orgForm, workDaysPerWeek: Math.max(1, Math.min(7, Number(e.target.value) || 6)) })} className={cx(inputCls, "font-mono")} />
            </Field>
          </div>
          <ToggleRow
            title="Enforce Wednesday cash-advance cutoff (VISION)"
            subtitle="Requests must be filed Sunday–Tuesday before Wednesday release"
            checked={orgForm.cashAdvanceWednesdayOnly}
            onChange={(v) => setOrgForm({ ...orgForm, cashAdvanceWednesdayOnly: v })}
          />

          <div className="space-y-2.5 border-t border-line pt-4">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">Shared Biometric Guards</p>
            <ToggleRow
              title="Require 128-D face verification"
              subtitle="Reject unrecognized faces across both CORE & VISION"
              checked={orgForm.requireFaceMatch}
              onChange={(v) => setOrgForm({ ...orgForm, requireFaceMatch: v })}
            />
            {orgForm.requireFaceMatch && (
              <div className="grid grid-cols-2 gap-2">
                {(["strict", "standard"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setOrgForm({ ...orgForm, faceStrictness: s })}
                    className={cx(
                      "rounded-2xl p-2.5 text-left text-[12px] font-semibold capitalize ring-1 transition",
                      orgForm.faceStrictness === s ? "bg-hero text-gold ring-hero" : "bg-fg/[0.04] ring-line",
                    )}
                  >
                    {s} threshold
                  </button>
                ))}
              </div>
            )}
            <ToggleRow
              title="3D active parallax liveness check"
              subtitle="Requires multi-pose live movement & blocks flat screen replays"
              checked={orgForm.requireLiveness}
              onChange={(v) => setOrgForm({ ...orgForm, requireLiveness: v })}
            />
            <ToggleRow
              title="Auto-enroll biometrics on first scan"
              subtitle="If enabled, unenrolled personnel capture 5-sample Face ID on first shift"
              checked={orgForm.autoEnrollFirstClock}
              onChange={(v) => setOrgForm({ ...orgForm, autoEnrollFirstClock: v })}
            />
            <ToggleRow
              title="Require physical camera hardware"
              subtitle="Disable fallback when no camera is available"
              checked={orgForm.strictHardwareCamera}
              onChange={(v) => setOrgForm({ ...orgForm, strictHardwareCamera: v })}
            />
          </div>

          {orgErr && <p className="rounded-2xl bg-clay/15 px-3.5 py-2.5 text-[12px] text-clay-ink">{orgErr}</p>}
          {orgSaved && (
            <p className="flex items-center gap-1.5 rounded-2xl bg-gold/20 px-3.5 py-2.5 text-[12px] font-semibold text-gold-ink">
              <CheckCircle2 size={14} /> {orgSaved}
            </p>
          )}
          <PrimaryButton tone="gold" disabled={savingOrg} onClick={handleSaveOrg}>
            {savingOrg ? "Saving…" : "Save Organization Settings"}
          </PrimaryButton>
        </Card>

        <div className="space-y-5">
          {/* Executive Profile & Passcode */}
          <Card className="space-y-4 p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[16px] font-semibold">Executive Profile &amp; Badge</h3>
              {ceo && (
                <button type="button" onClick={onShowCeoBadge} className="flex items-center gap-1.5 rounded-full bg-fg/[0.06] px-3 py-1.5 text-[12px] font-semibold">
                  <QrCode size={13} className="text-gold-ink" /> CEO QR Badge
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Executive name">
                <input value={ceoForm.name} onChange={(e) => setCeoForm({ ...ceoForm, name: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Employee ID">
                <input value={ceoForm.employeeNo} onChange={(e) => setCeoForm({ ...ceoForm, employeeNo: e.target.value.toUpperCase() })} className={cx(inputCls, "font-mono")} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Title">
                <input value={ceoForm.position} onChange={(e) => setCeoForm({ ...ceoForm, position: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Phone">
                <input value={ceoForm.phone} onChange={(e) => setCeoForm({ ...ceoForm, phone: e.target.value })} className={inputCls} />
              </Field>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-fg/[0.04] p-3">
              <div className="flex items-center gap-2.5">
                {ceo?.avatarPhoto ? (
                  <Avatar name={ceo.name} kind="ceo" size={38} photo={ceo.avatarPhoto} />
                ) : (
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-surface ring-1 ring-line">
                    <ScanFace size={16} />
                  </span>
                )}
                <div>
                  <p className="text-[13px] font-medium">
                    {hasEnrolledBiometrics(ceo) ? "CEO 3D Face ID active" : "Enroll CEO 3D Face ID"}
                  </p>
                  <p className="text-[11px] text-muted">Shared for executive attendance</p>
                </div>
              </div>
              <button type="button" onClick={() => setEnrollingCeoFace(true)} className="rounded-full bg-hero px-3 py-1.5 text-[12px] font-semibold text-on-hero">
                {hasEnrolledBiometrics(ceo) ? "Re-enroll" : "Enroll"}
              </button>
            </div>

            <form onSubmit={handleChangePin} className="space-y-3 border-t border-line pt-4">
              <p className="flex items-center gap-1.5 text-[13px] font-semibold">
                <KeyRound size={14} className="text-gold-ink" /> Change Administrator Passcode
              </p>
              <div className="grid grid-cols-3 gap-2">
                <input type="password" placeholder="Current" value={pinForm.currentPin} onChange={(e) => setPinForm({ ...pinForm, currentPin: e.target.value })} className={inputCls} />
                <input type="password" placeholder="New (min 4)" value={pinForm.newPin} onChange={(e) => setPinForm({ ...pinForm, newPin: e.target.value })} className={inputCls} />
                <input type="password" placeholder="Confirm" value={pinForm.confirmPin} onChange={(e) => setPinForm({ ...pinForm, confirmPin: e.target.value })} className={inputCls} />
              </div>
              {pinMsg && <p className={cx("text-[12px] font-medium", pinMsg.ok ? "text-gold-ink" : "text-clay-ink")}>{pinMsg.text}</p>}
              <button type="submit" disabled={savingPin || !pinForm.currentPin || pinForm.newPin.length < 4} className="rounded-full bg-fg/[0.08] px-4 py-2 text-[12px] font-semibold hover:bg-fg/14 disabled:opacity-40">
                {savingPin ? "Updating…" : "Update Passcode"}
              </button>
            </form>
          </Card>

          {/* Database, Backup, Sample Data & Reset */}
          <Card className="space-y-4 p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-[16px] font-semibold">
                <Database size={16} className="text-gold-ink" /> Shared Vault &amp; Data
              </h3>
              <span className="inline-flex items-center gap-1 rounded-full bg-gold/20 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-gold-ink">
                <ShieldCheck size={11} /> {engineLabel}
              </span>
            </div>
            <p className="text-[12px] text-muted">
              CORE roster: <strong>{core.workers.length}</strong> · VISION sites: <strong>{visionSupervisors.length}</strong> · VISION crew:{" "}
              <strong>{visionWorkers.length}</strong>. Import supports ARC-TRACK, ARC-CORE &amp; ARC-VISION backups.
            </p>

            <div className="flex flex-wrap gap-2">
              <PrimaryButton tone="hero" className="flex-1 py-2.5 text-[12px]" disabled={dataBusy} onClick={handleExport}>
                <Download size={14} /> Export Unified JSON
              </PrimaryButton>
              <button
                type="button"
                disabled={dataBusy}
                onClick={() => fileRef.current?.click()}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-fg/[0.08] px-4 py-2.5 text-[12px] font-semibold hover:bg-fg/14"
              >
                <Upload size={14} /> Import ({importMode})
              </button>
              <select value={importMode} onChange={(e) => setImportMode(e.target.value as "replace" | "merge")} className="rounded-full border border-line bg-surface px-3 py-2 text-[12px]">
                <option value="merge">Merge</option>
                <option value="replace">Replace</option>
              </select>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  setDataBusy(true);
                  setBackupMsg("");
                  try {
                    await importBackupJson(await file.text(), importMode);
                    setBackupMsg(`Backup imported (${importMode}) successfully.`);
                  } catch (err) {
                    setBackupMsg(err instanceof Error ? err.message : "Could not import backup");
                  } finally {
                    setDataBusy(false);
                  }
                }}
              />
            </div>

            {backupMsg && <p className="rounded-2xl bg-gold/15 px-3.5 py-2 text-[12px] font-medium text-gold-ink">{backupMsg}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-fg/[0.04] px-3.5 py-2.5 text-[12px]">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">Clock-In/Out Face Token Retention</p>
                <p className="text-[11px] text-muted">
                  Attendance face photos expire at the end of each month and are auto-purged by background jobs (enrolled 3D Face IDs stay active).
                </p>
              </div>
              <button
                type="button"
                disabled={dataBusy}
                onClick={async () => {
                  setDataBusy(true);
                  setBackupMsg("");
                  try {
                    const res = await query<{ maintenance?: { purgedFaceTokens: number; prunedSessions: number } }>(
                      "/api/admin/maintenance",
                      {},
                    );
                    const m = res?.maintenance;
                    setBackupMsg(
                      m
                        ? `Cleanup complete: purged ${m.purgedFaceTokens} expired face token(s) and ${m.prunedSessions} expired session(s).`
                        : "Cleanup completed.",
                    );
                  } catch (err) {
                    setBackupMsg(err instanceof Error ? err.message : "Could not run maintenance sweep");
                  } finally {
                    setDataBusy(false);
                  }
                }}
                className="shrink-0 rounded-full bg-hero px-3 py-1.5 text-[11px] font-semibold text-on-hero hover:brightness-110"
              >
                Run Cleanup Now
              </button>
            </div>

            <div className="border-t border-line pt-3">
              <SectionTitle>Starter &amp; Division Cleanup</SectionTitle>
              <div className="flex flex-wrap gap-2">
                {(["core", "vision", "both"] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    disabled={dataBusy}
                    onClick={async () => {
                      setDataBusy(true);
                      setBackupMsg("");
                      try {
                        await call("/api/admin/seed", "POST", { scope: sc });
                        setBackupMsg(`Loaded sample ${sc.toUpperCase()} workforce.`);
                      } finally {
                        setDataBusy(false);
                      }
                    }}
                    className="flex items-center gap-1 rounded-full bg-fg/[0.06] px-3 py-1.5 text-[11px] font-semibold hover:bg-fg/12"
                  >
                    <Sparkles size={12} className="text-gold-ink" /> Load {sc === "both" ? "Both Samples" : sc.toUpperCase()}
                  </button>
                ))}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {(["core", "vision", "both"] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setConfirmClearScope(sc)}
                    className="flex items-center gap-1 rounded-full bg-absent/12 px-3 py-1.5 text-[11px] font-semibold text-absent-ink hover:bg-absent/20"
                  >
                    <Trash2 size={12} /> Clear {sc === "both" ? "All Workforce" : sc.toUpperCase()}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setResetPin("");
                    setResetError("");
                    setResetModal(true);
                  }}
                  className="ml-auto flex items-center gap-1 rounded-full bg-clay/15 px-3 py-1.5 text-[11px] font-semibold text-clay-ink hover:bg-clay/25"
                >
                  <RotateCcw size={12} /> Factory Reset
                </button>
              </div>
            </div>

            {confirmClearScope && (
              <div className="rounded-2xl bg-clay/12 p-3.5 text-[12px]">
                <p className="font-semibold text-clay-ink">Clear {confirmClearScope.toUpperCase()} roster &amp; logs?</p>
                <p className="mt-0.5 text-muted">Organization settings &amp; CEO sign-on stay intact.</p>
                <div className="mt-2.5 flex gap-2">
                  <button type="button" onClick={() => setConfirmClearScope(null)} className="flex-1 rounded-full bg-surface py-1.5 font-medium ring-1 ring-line">
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={dataBusy}
                    onClick={async () => {
                      setDataBusy(true);
                      try {
                        await call("/api/admin/clear", "POST", { scope: confirmClearScope });
                        setConfirmClearScope(null);
                        setBackupMsg(`Cleared ${confirmClearScope.toUpperCase()} data.`);
                      } finally {
                        setDataBusy(false);
                      }
                    }}
                    className="flex-1 rounded-full bg-clay py-1.5 font-semibold text-on-hero"
                  >
                    Confirm Clear
                  </button>
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>

      {enrollingCeoFace && ceo && (
        <FaceEnrollModal
          personName={ceo.name}
          hasExisting={hasEnrolledBiometrics(ceo)}
          canReset
          allowPhotoUpload
          onSave={async ({ descriptor, descriptors, photo }) => {
            await call("/api/ceo/enroll-face", "POST", {
              descriptor,
              descriptors,
              photo,
              clearFace: descriptor === null,
            });
          }}
          onClose={() => setEnrollingCeoFace(false)}
        />
      )}

      {resetModal && (
        <Sheet title="Factory Reset Workspace" onClose={() => setResetModal(false)} maxWidth="sm:max-w-md">
          <p className="text-[13px] text-fg/75">
            This permanently erases all CORE &amp; VISION records and returns {settings.appName} to first-run setup. Enter your administrator passcode to confirm.
          </p>
          <div className="mt-4">
            <Field label="Administrator Passcode">
              <input
                type="password"
                value={resetPin}
                onChange={(e) => {
                  setResetPin(e.target.value);
                  setResetError("");
                }}
                placeholder="Enter passcode"
                className={inputCls}
              />
            </Field>
            {resetError && (
              <p className="mt-2 flex items-center gap-1.5 text-[12px] text-clay-ink">
                <ShieldAlert size={14} /> {resetError}
              </p>
            )}
          </div>
          <div className="mt-5 flex gap-2">
            <button type="button" onClick={() => setResetModal(false)} className="flex-1 rounded-full bg-fg/[0.07] py-3 text-[14px] font-medium">
              Cancel
            </button>
            <button
              type="button"
              disabled={resetPin.length < 4 || dataBusy}
              onClick={async () => {
                setDataBusy(true);
                try {
                  await factoryReset(resetPin);
                  setResetModal(false);
                } catch (err) {
                  setResetError(err instanceof Error ? err.message : "Reset failed");
                } finally {
                  setDataBusy(false);
                }
              }}
              className="flex-1 rounded-full bg-clay py-3 text-[14px] font-semibold text-on-hero disabled:opacity-40"
            >
              Erase &amp; Reset
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
