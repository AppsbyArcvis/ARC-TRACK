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
  Languages,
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
import { LanguageSelect, useLang } from "./i18n";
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
        { key: "home", label: t("Command Center", "Sentro ng Kontrol"), icon: LayoutDashboard },
        { key: "approvals", label: t("Approvals", "Mga Aprobasyon"), icon: ClipboardCheck, badge: totalPending || undefined },
        { key: "settings", label: t("Settings", "Mga Setting"), shortLabel: t("Settings", "Setting"), icon: SettingsIcon },
      ];
      return { items, active: allTab, onSelect: (k: AllTab) => setAllTab(k) };
    }
    if (ceoWorkspace === "core") {
      const items: NavItem<CoreTab>[] = [
        { key: "overview", label: t("CORE Home", "Buod · CORE"), shortLabel: t("Home", "Buod"), icon: Building2 },
        { key: "workers", label: t("Workers", "Mga Tauhan"), icon: Users },
        { key: "tracking", label: t("Tracker", "Tagasubaybay"), shortLabel: t("Tracker", "Talaan"), icon: Activity },
        { key: "requests", label: t("Requests", "Mga Hiling"), shortLabel: t("Inbox", "Hiling"), icon: CalendarClock, badge: corePending || undefined },
        { key: "reports", label: t("Reports", "Mga Ulat"), icon: BarChart3 },
        { key: "settings", label: t("Settings", "Mga Setting"), shortLabel: t("Settings", "Setting"), icon: SettingsIcon },
      ];
      return { items, active: coreTab, onSelect: (k: CoreTab) => setCoreTab(k) };
    }
    const items: NavItem<VisionTab>[] = [
      { key: "overview", label: t("VISION Home", "Buod · VISION"), shortLabel: t("Home", "Buod"), icon: HardHat },
      { key: "tracker", label: t("Tracker", "Tagasubaybay"), shortLabel: t("Tracker", "Talaan"), icon: Activity },
      { key: "workers", label: t("Crew", "Tauhan"), icon: Users },
      { key: "sites", label: t("Sites", "Mga Site"), shortLabel: t("Sites", "Site"), icon: Building2 },
      { key: "budget", label: t("Budget & BOM", "Badyet at BOM"), shortLabel: t("Budget", "Badyet"), icon: Receipt, badge: budgetAlerts.length || undefined },
      { key: "requests", label: t("Requests", "Mga Hiling"), shortLabel: t("Inbox", "Hiling"), icon: CalendarClock, badge: visionPending || undefined },
      { key: "payroll", label: t("Payroll", "Pasahod"), icon: Wallet },
      { key: "settings", label: t("Settings", "Mga Setting"), shortLabel: t("Settings", "Setting"), icon: SettingsIcon },
    ];
    return { items, active: visionTab, onSelect: (k: VisionTab) => setVisionTab(k) };
  })();

  const SwitcherPill = (
    <div className="grid w-full grid-cols-3 gap-1 rounded-2xl border border-line/60 bg-fg/[0.06] p-1 lg:inline-grid lg:w-auto">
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
              "whitespace-nowrap rounded-xl px-3.5 py-1.5 font-mono text-[12px] font-semibold transition",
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
          name: ceo?.name ?? t("Executive", "Ehekutibo"),
          subtitle: ceo?.position ?? t("Administrator", "Tagapamahala"),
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
              className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-line bg-bg/85 px-3 text-[12.5px] font-semibold text-fg/85 transition hover:bg-fg/[0.08]"
            >
              <QrCode size={14} className="shrink-0 text-gold-ink" /> {t("CEO QR ID Badge", "QR ID Badge ng CEO")}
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
  const { t } = useLang();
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
      <PageTitle
        kicker={`${t("Single Sign-On", "Isang Sign-In")} · ${settings.companyName}`}
        title={t("Executive Command Center", "Sentro ng Kontrol ng Ehekutibo")}
        showMobileLogo
      />

      <BudgetAlertBanner onOpenBudget={() => onJumpVision("budget")} compact />

      {ceoWorker && (
        <Card dark className="mb-4 flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex min-w-0 items-center gap-3.5">
            <Avatar name={ceoWorker.name} kind="ceo" size={48} photo={ceoWorker.avatarPhoto} />
            <div className="min-w-0">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-gold">
                {t("CEO Daily Shift", "Araw-araw na Shift ng CEO")}
              </p>
              <p className="truncate text-[18px] font-semibold">{ceoWorker.name}</p>
              <p className="text-[13px] text-on-hero/78">
                {ceoRec
                  ? ceoRec.timeOut != null
                    ? `${t("Completed", "Tapos na")} · ${fmtTime(ceoRec.timeIn)} – ${fmtTime(ceoRec.timeOut)}`
                    : `${t("Clocked in at", "Nag-time in noong")} ${fmtTime(ceoRec.timeIn)} · ${fmtHours(coreWorkedMinutes(ceoRec, nowMins))} ${t("elapsed", "lumipas")}`
                  : t("Not clocked in yet", "Hindi pa naka-time in")}
              </p>
            </div>
          </div>
          {!ceoRec ? (
            <button type="button" onClick={() => setCeoClockAction("in")} className="h-10 rounded-xl bg-gold px-4 text-[13.5px] font-semibold text-on-accent">
              {t("Clock in", "Mag-time in")}
            </button>
          ) : ceoRec.timeOut == null ? (
            <button type="button" onClick={() => setCeoClockAction("out")} className="h-10 rounded-xl border border-on-hero/20 bg-on-hero/15 px-4 text-[13.5px] font-semibold text-on-hero">
              {t("Clock out", "Mag-time out")}
            </button>
          ) : (
            <span className="rounded-xl bg-gold/20 px-3 py-1.5 font-mono text-[12px] font-semibold text-gold">
              {t("Shift Complete", "Tapos na ang Shift")}
            </span>
          )}
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={t("CORE Today", "CORE Ngayon")} value={coreTodayRecs.length} sub={t(`of ${core.workers.length} office & OJT`, `sa ${core.workers.length} opisina at OJT`)} tone="gold" />
        <Stat label={t("VISION Today", "VISION Ngayon")} value={visionTodayRecs.length} sub={t(`across ${visionSupervisors.length} field sites`, `sa ${visionSupervisors.length} na site`)} tone="gold" />
        <Stat label={t("Week Payroll", "Lingguhang Pasahod")} value={fmtMoney(weeklyNet, cur, 0)} sub={weekLabel(weekEnd)} />
        <button type="button" onClick={onOpenApprovals} className="text-left">
          <Stat
            label={t("Approvals", "Mga Aprobasyon")}
            value={totalPending}
            sub={t(`${corePending} leave · ${visionOtPending} OT · ${visionFinPending} finance`, `${corePending} leave · ${visionOtPending} OT · ${visionFinPending} bale/loan`)}
            tone={totalPending > 0 ? "clay" : "gold"}
          />
        </button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Card className="flex flex-col justify-between p-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-fg/[0.06] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.1em]">
                <Building2 size={13} className="text-gold-ink" /> {t("ARC-CORE Division", "Dibisyong ARC-CORE")}
              </span>
              <span className="font-mono text-[12px] text-muted">{core.workers.length} {t("personnel", "tauhan")}</span>
            </div>
            <h3 className="mt-3 text-[20px] font-bold">{t("Office, Part-time & OJT", "Opisina, Part-time at OJT")}</h3>
            <p className="mt-1 text-[13.5px] text-muted">
              {core.workers.filter((w) => w.role === "ojt").length} {t("OJT trainees", "OJT trainee")} · {corePending}{" "}
              {t(`pending attendance request${corePending === 1 ? "" : "s"}.`, "nakabinbing request sa attendance.")}
            </p>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <PrimaryButton tone="hero" className="min-w-[160px] flex-1" onClick={() => onJumpCore("overview")}>
              {t("Open ARC-CORE", "Buksan ang ARC-CORE")}
            </PrimaryButton>
            <button type="button" onClick={() => onJumpCore("reports")} className="min-h-[46px] rounded-2xl border border-line bg-fg/[0.06] px-4 text-[13.5px] font-semibold hover:bg-fg/10">
              {t("Reports", "Mga Ulat")}
            </button>
          </div>
        </Card>

        <Card className="flex flex-col justify-between p-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-gold/20 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-gold-ink">
                <HardHat size={13} /> {t("ARC-VISION Division", "Dibisyong ARC-VISION")}
              </span>
              <span className="font-mono text-[12px] text-muted">
                {visionSupervisors.length} {t("sites", "site")} · {visionWorkers.length} {t("crew", "tauhan")}
              </span>
            </div>
            <h3 className="mt-3 text-[20px] font-bold">{t("Sites, Overtime & Payroll", "Mga Site, Overtime at Pasahod")}</h3>
            <p className="mt-1 text-[13.5px] text-muted">
              {visionOtPending} OT · {visionFinPending} {t("finance pending", "nakabinbing bale/loan")} · {fmtMoney(weeklyNet, cur, 0)}{" "}
              {t("net payroll this week.", "kabuuang sahod ngayong linggo.")}
            </p>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <PrimaryButton tone="gold" className="min-w-[160px] flex-1" onClick={() => onJumpVision("overview")}>
              {t("Open ARC-VISION", "Buksan ang ARC-VISION")}
            </PrimaryButton>
            <button type="button" onClick={() => onJumpVision("budget")} className="min-h-[46px] rounded-2xl border border-line bg-fg/[0.06] px-4 text-[13.5px] font-semibold hover:bg-fg/10">
              {t("Budget & BOM", "Badyet at BOM")}
            </button>
            <button type="button" onClick={() => onJumpVision("payroll")} className="min-h-[46px] rounded-2xl border border-line bg-fg/[0.06] px-4 text-[13.5px] font-semibold hover:bg-fg/10">
              {t("Payroll Sheet", "Pasahod")}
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
  const { t } = useLang();
  const [scope, setScope] = useState<"core" | "overtime" | "cash-advance" | "loan">("core");
  const [onlyPending, setOnlyPending] = useState(true);

  const cCore = core.requests.filter((r) => r.status === "pending").length;
  const cOt = vision.overtime.filter((o) => o.status === "pending").length;
  const cCa = vision.finance.filter((f) => f.kind === "cash-advance" && f.status === "pending").length;
  const cLoan = vision.finance.filter((f) => f.kind === "loan" && f.status === "pending").length;

  return (
    <>
      <PageTitle
        kicker={t("Unified Approvals Inbox", "Pinagsamang Inbox ng Aprobasyon")}
        title={t("CORE & VISION Requests", "Mga Request ng CORE at VISION")}
        showMobileLogo
        action={
          <label className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-fg/80">
            <input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} className="h-4 w-4 accent-[var(--gold)]" />
            {t("Pending only", "Nakabinbin lang")}
          </label>
        }
      />

      <Segmented
        value={scope}
        onChange={setScope}
        options={[
          { value: "core", label: t("CORE Leave/Late", "CORE Leave/Huli"), badge: cCore || undefined },
          { value: "overtime", label: t("VISION OT", "VISION OT"), badge: cOt || undefined },
          { value: "cash-advance", label: t("Cash Advance", "Bale"), badge: cCa || undefined },
          { value: "loan", label: t("Loans", "Pautang"), badge: cLoan || undefined },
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
  const { t } = useLang();
  const [onlyPending, setOnlyPending] = useState(true);
  return (
    <>
      <PageTitle
        kicker={t("ARC-CORE · Attendance Notices", "ARC-CORE · Mga Abiso sa Attendance")}
        title={t("Leave, Late & Absence", "Leave, Late at Pagliban")}
        showMobileLogo
        action={
          <label className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-fg/80">
            <input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} className="h-4 w-4 accent-[var(--gold)]" />
            {t("Pending only", "Nakabinbin lang")}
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
  const { t } = useLang();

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
      setOrgSaved(
        t(
          "All organization, policy & biometric settings saved.",
          "Na-save na ang lahat ng setting ng organisasyon, patakaran, at biometrics.",
        ),
      );
      setTimeout(() => setOrgSaved(""), 3500);
    } catch (err) {
      setOrgErr(err instanceof Error ? err.message : t("Could not save settings", "Hindi ma-save ang mga setting"));
    } finally {
      setSavingOrg(false);
    }
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinForm.newPin !== pinForm.confirmPin) {
      setPinMsg({ ok: false, text: t("New passcodes do not match.", "Hindi magkatugma ang bagong passcode.") });
      return;
    }
    setSavingPin(true);
    setPinMsg(null);
    try {
      await call("/api/settings", "PUT", { currentPin: pinForm.currentPin, newPin: pinForm.newPin });
      setPinForm({ currentPin: "", newPin: "", confirmPin: "" });
      setPinMsg({ ok: true, text: t("Administrator passcode updated.", "Napalitan na ang passcode ng administrator.") });
    } catch (err) {
      setPinMsg({ ok: false, text: err instanceof Error ? err.message : t("Failed to update passcode", "Hindi napalitan ang passcode") });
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
      setBackupMsg(t("Unified backup exported.", "Na-export na ang backup."));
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
      <PageTitle
        kicker={t("Unified Settings · CORE + VISION", "Mga Setting · CORE + VISION")}
        title={t("Workspace & Security", "Workspace at Seguridad")}
        showMobileLogo
      />

      {/* Explicit Language Selector Card */}
      <Card className="mb-5 flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-fg/[0.05] text-gold-ink">
            <Languages size={18} />
          </span>
          <div className="min-w-0">
            <h3 className="text-[16px] font-bold">{t("Language / Wika", "Wika / Language")}</h3>
            <p className="text-[13px] text-muted">
              {t(
                "Switch the entire app interface between English and Tagalog.",
                "Ilipat ang buong wika ng app sa English o Tagalog.",
              )}
            </p>
          </div>
        </div>
        <LanguageSelect />
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Organization & Division Policy */}
        <Card className="space-y-4 p-5">
          <h3 className="text-[17px] font-bold">{t("Organization & Division Policies", "Mga Patakaran ng Organisasyon")}</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={t("Platform name", "Pangalan ng platform")}>
              <input value={orgForm.appName} onChange={(e) => setOrgForm({ ...orgForm, appName: e.target.value })} className={inputCls} />
            </Field>
            <Field label={t("Company name", "Pangalan ng kumpanya")}>
              <input value={orgForm.companyName} onChange={(e) => setOrgForm({ ...orgForm, companyName: e.target.value })} className={inputCls} />
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={t("Station code", "Code ng istasyon")}>
              <input value={orgForm.stationCode} onChange={(e) => setOrgForm({ ...orgForm, stationCode: e.target.value.toUpperCase() })} className={cx(inputCls, "font-mono")} />
            </Field>
            <Field label={t("Email domain (CORE)", "Email domain (CORE)")}>
              <input value={orgForm.emailDomain} onChange={(e) => setOrgForm({ ...orgForm, emailDomain: e.target.value })} className={inputCls} />
            </Field>
          </div>
          <Field label={t("Office address", "Address ng opisina")}>
            <input value={orgForm.officeAddress} onChange={(e) => setOrgForm({ ...orgForm, officeAddress: e.target.value })} className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label={t("Grace (min)", "Palugit (min)")}>
              <input type="number" min={0} max={60} value={orgForm.graceMinutes} onChange={(e) => setOrgForm({ ...orgForm, graceMinutes: Math.max(0, Number(e.target.value) || 0) })} className={cx(inputCls, "font-mono")} />
            </Field>
            <Field label={t("OJT Hours", "Oras ng OJT")}>
              <input type="number" min={1} value={orgForm.ojtRequiredHours} onChange={(e) => setOrgForm({ ...orgForm, ojtRequiredHours: Math.max(1, Number(e.target.value) || 600) })} className={cx(inputCls, "font-mono")} />
            </Field>
            <Field label={t("Currency", "Pera")}>
              <input value={orgForm.currency} onChange={(e) => setOrgForm({ ...orgForm, currency: e.target.value || "₱" })} className={cx(inputCls, "font-mono")} />
            </Field>
            <Field label={t("Days/Wk", "Araw/Linggo")}>
              <input type="number" min={1} max={7} value={orgForm.workDaysPerWeek} onChange={(e) => setOrgForm({ ...orgForm, workDaysPerWeek: Math.max(1, Math.min(7, Number(e.target.value) || 6)) })} className={cx(inputCls, "font-mono")} />
            </Field>
          </div>
          <ToggleRow
            title={t("Enforce Wednesday cash-advance cutoff (VISION)", "Ipatupad ang cut-off ng bale tuwing Miyerkules (VISION)")}
            subtitle={t(
              "Requests must be filed Sunday–Tuesday before Wednesday release",
              "Kailangang mag-file Linggo–Martes bago ang bigayan sa Miyerkules",
            )}
            checked={orgForm.cashAdvanceWednesdayOnly}
            onChange={(v) => setOrgForm({ ...orgForm, cashAdvanceWednesdayOnly: v })}
          />

          <div className="space-y-2.5 border-t border-line pt-4">
            <p className="font-mono text-[11.5px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t("Shared Biometric Guards", "Seguridad sa Biometrics")}
            </p>
            <ToggleRow
              title={t("Require 128-D face verification", "I-require ang 128-D face verification")}
              subtitle={t(
                "Reject unrecognized faces across both CORE & VISION",
                "Tanggihan ang hindi kilalang mukha sa CORE at VISION",
              )}
              checked={orgForm.requireFaceMatch}
              onChange={(v) => setOrgForm({ ...orgForm, requireFaceMatch: v })}
            />
            {orgForm.requireFaceMatch && (
              <div className="grid grid-cols-2 gap-2.5">
                {(["strict", "standard"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setOrgForm({ ...orgForm, faceStrictness: s })}
                    className={cx(
                      "rounded-xl border p-3 text-left text-[13px] font-semibold transition",
                      orgForm.faceStrictness === s
                        ? "border-hero bg-hero text-gold"
                        : "border-line bg-fg/[0.04] text-fg/80 hover:bg-fg/[0.08]",
                    )}
                  >
                    {s === "strict"
                      ? t("Strict threshold", "Mahigpit (Strict)")
                      : t("Standard threshold", "Katamtaman (Standard)")}
                  </button>
                ))}
              </div>
            )}
            <ToggleRow
              title={t("3D active parallax liveness check", "3D active parallax liveness check")}
              subtitle={t(
                "Requires multi-pose live movement & blocks flat screen replays",
                "Kailangan ng totoong galaw at hinaharang ang larawan sa screen",
              )}
              checked={orgForm.requireLiveness}
              onChange={(v) => setOrgForm({ ...orgForm, requireLiveness: v })}
            />
            <ToggleRow
              title={t("Auto-enroll biometrics on first scan", "Awtomatikong mag-enroll sa unang scan")}
              subtitle={t(
                "If enabled, unenrolled personnel capture 5-sample Face ID on first shift",
                "Kapag naka-on, mag-e-enroll ang bagong tauhan sa unang shift",
              )}
              checked={orgForm.autoEnrollFirstClock}
              onChange={(v) => setOrgForm({ ...orgForm, autoEnrollFirstClock: v })}
            />
            <ToggleRow
              title={t("Require physical camera hardware", "I-require ang totoong camera")}
              subtitle={t(
                "Disable fallback when no camera is available",
                "I-off ang fallback kung walang camera ang device",
              )}
              checked={orgForm.strictHardwareCamera}
              onChange={(v) => setOrgForm({ ...orgForm, strictHardwareCamera: v })}
            />
          </div>

          {orgErr && <p className="rounded-xl border border-clay/35 bg-clay/15 px-3.5 py-2.5 text-[13px] text-clay-ink">{orgErr}</p>}
          {orgSaved && (
            <p className="flex items-center gap-1.5 rounded-xl border border-gold/35 bg-gold/20 px-3.5 py-2.5 text-[13px] font-semibold text-gold-ink">
              <CheckCircle2 size={15} /> {orgSaved}
            </p>
          )}
          <PrimaryButton tone="gold" disabled={savingOrg} onClick={handleSaveOrg}>
            {savingOrg ? t("Saving…", "Sine-save…") : t("Save Organization Settings", "I-save ang Mga Setting")}
          </PrimaryButton>
        </Card>

        <div className="space-y-5">
          {/* Executive Profile & Passcode */}
          <Card className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[17px] font-bold">{t("Executive Profile & Badge", "Profile at Badge ng CEO")}</h3>
              {ceo && (
                <button
                  type="button"
                  onClick={onShowCeoBadge}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-fg/[0.06] px-3 text-[12.5px] font-semibold hover:bg-fg/12"
                >
                  <QrCode size={14} className="text-gold-ink" /> {t("CEO QR Badge", "QR Badge ng CEO")}
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={t("Executive name", "Pangalan ng CEO")}>
                <input value={ceoForm.name} onChange={(e) => setCeoForm({ ...ceoForm, name: e.target.value })} className={inputCls} />
              </Field>
              <Field label={t("Employee ID", "Employee ID")}>
                <input value={ceoForm.employeeNo} onChange={(e) => setCeoForm({ ...ceoForm, employeeNo: e.target.value.toUpperCase() })} className={cx(inputCls, "font-mono")} />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={t("Title", "Posisyon")}>
                <input value={ceoForm.position} onChange={(e) => setCeoForm({ ...ceoForm, position: e.target.value })} className={inputCls} />
              </Field>
              <Field label={t("Phone", "Telepono")}>
                <input value={ceoForm.phone} onChange={(e) => setCeoForm({ ...ceoForm, phone: e.target.value })} className={inputCls} />
              </Field>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-fg/[0.04] p-3.5">
              <div className="flex min-w-0 items-center gap-3">
                {ceo?.avatarPhoto ? (
                  <Avatar name={ceo.name} kind="ceo" size={40} photo={ceo.avatarPhoto} />
                ) : (
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-surface">
                    <ScanFace size={18} />
                  </span>
                )}
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold">
                    {hasEnrolledBiometrics(ceo)
                      ? t("CEO 3D Face ID active", "Aktibo ang 3D Face ID ng CEO")
                      : t("Enroll CEO 3D Face ID", "I-enroll ang 3D Face ID ng CEO")}
                  </p>
                  <p className="text-[12px] text-muted">{t("Shared for executive attendance", "Ginagamit para sa attendance ng CEO")}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEnrollingCeoFace(true)}
                className="h-9 shrink-0 rounded-xl border border-line/50 bg-hero px-3.5 text-[12.5px] font-semibold text-on-hero hover:brightness-110"
              >
                {hasEnrolledBiometrics(ceo) ? t("Re-enroll", "I-enroll ulit") : t("Enroll", "I-enroll")}
              </button>
            </div>

            <form onSubmit={handleChangePin} className="space-y-3 border-t border-line pt-4">
              <p className="flex items-center gap-1.5 text-[14px] font-semibold">
                <KeyRound size={15} className="text-gold-ink" /> {t("Change Administrator Passcode", "Palitan ang Passcode ng Admin")}
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <input
                  type="password"
                  placeholder={t("Current", "Kasalukuyan")}
                  value={pinForm.currentPin}
                  onChange={(e) => setPinForm({ ...pinForm, currentPin: e.target.value })}
                  className={inputCls}
                />
                <input
                  type="password"
                  placeholder={t("New (min 4)", "Bago (min 4)")}
                  value={pinForm.newPin}
                  onChange={(e) => setPinForm({ ...pinForm, newPin: e.target.value })}
                  className={inputCls}
                />
                <input
                  type="password"
                  placeholder={t("Confirm", "Kumpirmahin")}
                  value={pinForm.confirmPin}
                  onChange={(e) => setPinForm({ ...pinForm, confirmPin: e.target.value })}
                  className={inputCls}
                />
              </div>
              {pinMsg && <p className={cx("text-[13px] font-medium", pinMsg.ok ? "text-gold-ink" : "text-clay-ink")}>{pinMsg.text}</p>}
              <button
                type="submit"
                disabled={savingPin || !pinForm.currentPin || pinForm.newPin.length < 4}
                className="h-10 rounded-xl border border-line bg-fg/[0.08] px-4 text-[13px] font-semibold hover:bg-fg/14 disabled:opacity-40"
              >
                {savingPin ? t("Updating…", "Pinapalitan…") : t("Update Passcode", "I-update ang Passcode")}
              </button>
            </form>
          </Card>

          {/* Database, Backup, Sample Data & Reset */}
          <Card className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-[17px] font-bold">
                <Database size={18} className="text-gold-ink" /> {t("Shared Vault & Data", "Vault at Data")}
              </h3>
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-gold/30 bg-gold/15 px-3 py-1 font-mono text-[11px] font-semibold text-gold-ink">
                <ShieldCheck size={13} /> {engineLabel}
              </span>
            </div>
            <p className="text-[13.5px] leading-relaxed text-muted">
              {t("CORE roster:", "Tauhan sa CORE:")} <strong className="text-fg">{core.workers.length}</strong> ·{" "}
              {t("VISION sites:", "Mga site sa VISION:")} <strong className="text-fg">{visionSupervisors.length}</strong> ·{" "}
              {t("VISION crew:", "Crew sa VISION:")} <strong className="text-fg">{visionWorkers.length}</strong>.{" "}
              {t(
                "Import supports ARC-TRACK, ARC-CORE & ARC-VISION backups.",
                "Tumatanggap ito ng backup mula sa ARC-TRACK, ARC-CORE at ARC-VISION.",
              )}
            </p>

            {/* Fixed uniform row: Export, Import, and Merge/Replace dropdown */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_1fr_auto]">
              <button
                type="button"
                disabled={dataBusy}
                onClick={handleExport}
                className="flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-line/60 bg-hero px-4 text-[13.5px] font-semibold text-on-hero transition hover:brightness-110 disabled:opacity-40"
              >
                <Download size={15} /> {t("Export JSON", "I-export (JSON)")}
              </button>
              <button
                type="button"
                disabled={dataBusy}
                onClick={() => fileRef.current?.click()}
                className="flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-line bg-fg/[0.08] px-4 text-[13.5px] font-semibold text-fg transition hover:bg-fg/14 disabled:opacity-40"
              >
                <Upload size={15} /> {t("Import", "I-import")} ({importMode === "merge" ? t("Merge", "Pagsamahin") : t("Replace", "Palitan")})
              </button>
              <select
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as "replace" | "merge")}
                aria-label={t("Import mode", "Paraan ng pag-import")}
                className="h-11 rounded-xl border border-line bg-surface px-3.5 text-[13.5px] font-semibold text-fg focus:border-gold"
              >
                <option value="merge">{t("Merge", "Pagsamahin")}</option>
                <option value="replace">{t("Replace", "Palitan")}</option>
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
                    setBackupMsg(
                      t(
                        `Backup imported (${importMode}) successfully.`,
                        `Matagumpay na na-import ang backup (${importMode === "merge" ? "pinagsama" : "pinalitan"}).`,
                      ),
                    );
                  } catch (err) {
                    setBackupMsg(err instanceof Error ? err.message : t("Could not import backup", "Hindi ma-import ang backup"));
                  } finally {
                    setDataBusy(false);
                  }
                }}
              />
            </div>

            {backupMsg && <p className="rounded-xl border border-gold/30 bg-gold/15 px-3.5 py-2.5 text-[13px] font-medium text-gold-ink">{backupMsg}</p>}

            <div className="flex flex-col gap-3 rounded-2xl border border-line bg-fg/[0.04] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold">{t("Clock-In/Out Face Token Retention", "Tagal ng Larawan ng Face Token")}</p>
                <p className="mt-0.5 text-[12.5px] leading-snug text-muted">
                  {t(
                    "Attendance face photos expire at the end of each month and are auto-purged by background jobs (enrolled 3D Face IDs stay active).",
                    "Ang mga larawan ng attendance ay nag-e-expire sa katapusan ng buwan at awtomatikong binubura (mananatiling aktibo ang naka-enroll na Face ID).",
                  )}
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
                        ? t(
                            `Cleanup complete: purged ${m.purgedFaceTokens} expired face token(s) and ${m.prunedSessions} expired session(s).`,
                            `Tapos na ang paglilinis: nabura ang ${m.purgedFaceTokens} expired na token at ${m.prunedSessions} lumang session.`,
                          )
                        : t("Cleanup completed.", "Tapos na ang paglilinis."),
                    );
                  } catch (err) {
                    setBackupMsg(err instanceof Error ? err.message : t("Could not run maintenance sweep", "Hindi patakbuhin ang paglilinis"));
                  } finally {
                    setDataBusy(false);
                  }
                }}
                className="h-10 shrink-0 whitespace-nowrap rounded-xl border border-line/50 bg-hero px-4 text-[13px] font-semibold text-on-hero hover:brightness-110 disabled:opacity-40"
              >
                {t("Run Cleanup Now", "Maglinis Ngayon")}
              </button>
            </div>

            <div className="border-t border-line pt-4">
              <p className="mb-3 text-[12px] font-bold uppercase tracking-[0.08em] text-fg/70">
                {t("Starter & Division Cleanup", "Sample Data at Paglilinis")}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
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
                        setBackupMsg(
                          t(`Loaded sample ${sc.toUpperCase()} workforce.`, `Na-load ang sample data ng ${sc.toUpperCase()}.`),
                        );
                      } finally {
                        setDataBusy(false);
                      }
                    }}
                    className="flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-line bg-fg/[0.06] px-3 text-[13px] font-semibold hover:bg-fg/12 disabled:opacity-40"
                  >
                    <Sparkles size={14} className="shrink-0 text-gold-ink" />
                    {sc === "both" ? t("Load Both", "I-load Lahat") : `${t("Load", "I-load")} ${sc.toUpperCase()}`}
                  </button>
                ))}
              </div>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {(["core", "vision", "both"] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setConfirmClearScope(sc)}
                    className="flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-absent/30 bg-absent/12 px-3 text-[13px] font-semibold text-absent-ink hover:bg-absent/20"
                  >
                    <Trash2 size={14} className="shrink-0" />
                    {sc === "both" ? t("Clear All", "Burahin Lahat") : `${t("Clear", "Burahin")} ${sc.toUpperCase()}`}
                  </button>
                ))}
              </div>
              <div className="mt-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setResetPin("");
                    setResetError("");
                    setResetModal(true);
                  }}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-clay/35 bg-clay/15 px-4 text-[13px] font-semibold text-clay-ink hover:bg-clay/25"
                >
                  <RotateCcw size={14} /> {t("Factory Reset Workspace", "Factory Reset ng Workspace")}
                </button>
              </div>
            </div>

            {confirmClearScope && (
              <div className="rounded-2xl border border-clay/35 bg-clay/12 p-4 text-[13px]">
                <p className="font-bold text-clay-ink">
                  {t(
                    `Clear ${confirmClearScope.toUpperCase()} roster & logs?`,
                    `Burahin ang talaan ng ${confirmClearScope.toUpperCase()}?`,
                  )}
                </p>
                <p className="mt-0.5 text-muted">
                  {t("Organization settings & CEO sign-on stay intact.", "Hindi mabubura ang mga setting at account ng CEO.")}
                </p>
                <div className="mt-3 flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => setConfirmClearScope(null)}
                    className="h-10 flex-1 rounded-xl border border-line bg-surface font-semibold"
                  >
                    {t("Cancel", "Kanselahin")}
                  </button>
                  <button
                    type="button"
                    disabled={dataBusy}
                    onClick={async () => {
                      setDataBusy(true);
                      try {
                        await call("/api/admin/clear", "POST", { scope: confirmClearScope });
                        setConfirmClearScope(null);
                        setBackupMsg(t(`Cleared ${confirmClearScope.toUpperCase()} data.`, `Nabura na ang data ng ${confirmClearScope.toUpperCase()}.`));
                      } finally {
                        setDataBusy(false);
                      }
                    }}
                    className="h-10 flex-1 rounded-xl bg-clay font-semibold text-on-hero"
                  >
                    {t("Confirm Clear", "Kumpirmahin")}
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
        <Sheet title={t("Factory Reset Workspace", "Factory Reset ng Workspace")} onClose={() => setResetModal(false)} maxWidth="sm:max-w-md">
          <p className="text-[14px] text-fg/80">
            {t(
              `This permanently erases all CORE & VISION records and returns ${settings.appName} to first-run setup. Enter your administrator passcode to confirm.`,
              `Permanenteng buburahin nito ang lahat ng record ng CORE at VISION at ibabalik ang ${settings.appName} sa simula. Ilagay ang passcode ng admin para kumpirmahin.`,
            )}
          </p>
          <div className="mt-4">
            <Field label={t("Administrator Passcode", "Passcode ng Administrator")}>
              <input
                type="password"
                value={resetPin}
                onChange={(e) => {
                  setResetPin(e.target.value);
                  setResetError("");
                }}
                placeholder={t("Enter passcode", "Ilagay ang passcode")}
                className={inputCls}
              />
            </Field>
            {resetError && (
              <p className="mt-2 flex items-center gap-1.5 text-[13px] text-clay-ink">
                <ShieldAlert size={15} /> {resetError}
              </p>
            )}
          </div>
          <div className="mt-5 flex gap-2.5">
            <button
              type="button"
              onClick={() => setResetModal(false)}
              className="h-11 flex-1 rounded-xl border border-line bg-fg/[0.07] text-[14px] font-semibold"
            >
              {t("Cancel", "Kanselahin")}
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
                  setResetError(err instanceof Error ? err.message : t("Reset failed", "Nabigo ang reset"));
                } finally {
                  setDataBusy(false);
                }
              }}
              className="h-11 flex-1 rounded-xl bg-clay text-[14px] font-semibold text-on-hero disabled:opacity-40"
            >
              {t("Erase & Reset", "Burahin at I-reset")}
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
