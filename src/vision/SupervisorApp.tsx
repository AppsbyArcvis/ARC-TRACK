import { useMemo, useState, type ReactNode } from "react";
import {
  Banknote,
  CalendarClock,
  Check,
  ChevronRight,
  ClipboardList,
  Clock3,
  HandCoins,
  HardHat,
  LogIn,
  LogOut,
  NotebookPen,
  Phone,
  Plus,
  QrCode,
  Receipt,
  ScanFace,
  Search,
  ShieldCheck,
  Timer,
  TimerOff,
  Trash2,
  Users,
  Wallet,
} from "lucide-react";
import { BadgeModal } from "../BadgeModal";
import { FaceEnrollModal } from "../FaceEnrollModal";
import {
  addDays,
  CASH_ADVANCE_AMOUNTS,
  cashAdvanceWednesdayFor,
  computePayroll,
  deductionSchedule,
  fmtDate,
  fmtHours,
  fmtK,
  fmtMoney,
  fmtTime,
  fromHHMM,
  hasEnrolledBiometrics,
  isCashAdvanceWindowOpen,
  LIVE_DOT,
  liveStatus,
  LOAN_AMOUNTS,
  loanBalance,
  nextCashAdvanceWindowStart,
  NOTE_TAGS,
  overtimeMinutes,
  overtimePhase,
  todayKey,
  toHHMM,
  weekEndFor,
  type FinanceKind,
  type NoteTag,
  type VisionOvertime,
  type VisionPerson,
} from "../data";
import { translateLiveStatus, translateNoteTag, translateWorkerRole, useLang } from "../i18n";
import { useStore } from "../store";
import {
  ApprovalChip,
  Avatar,
  Card,
  cx,
  Empty,
  ErrorNote,
  Field,
  inputCls,
  KindTag,
  PageHeader,
  PhaseChip,
  PrimaryButton,
  ProofPhoto,
  ResponsiveShell,
  SectionTitle,
  Segmented,
  Sheet,
  Stat,
  StatusChip,
  useNow,
  type NavItem,
} from "../ui";
import { VisionBudgetTab } from "./VisionBudget";
import { CrewFlow, type CrewAction } from "./VisionClockFlow";
import { PayrollTab } from "./VisionPayroll";

type Tab = "site" | "crew" | "overtime" | "advances" | "budget" | "payroll" | "notes";
type SheetKind = "cash" | "loan" | "ot" | "detail" | "badge" | "enroll";

export function SupervisorApp() {
  const { meVisionSupervisor: me, visionWorkers, vision, settings, signOut } = useStore();
  const { t } = useLang();
  const [tab, setTab] = useState<Tab>("site");
  const [flow, setFlow] = useState<{ action: CrewAction; worker?: VisionPerson } | null>(null);
  const [sheet, setSheet] = useState<{ kind: SheetKind; worker?: VisionPerson } | null>(null);

  if (!me) return null;

  const myCrew = useMemo(() => visionWorkers.filter((w) => w.supervisorId === me.id), [visionWorkers, me.id]);
  const today = todayKey();
  const otReadyCount = vision.overtime.filter((o) => ["ready", "in-progress"].includes(overtimePhase(o, today))).length;
  const finPendingCount = vision.finance.filter((f) => f.status === "pending").length;

  const navItems: NavItem<Tab>[] = [
    { key: "site", label: t("Site Board", "Board ng Site"), shortLabel: t("Site", "Site"), icon: HardHat },
    { key: "crew", label: t("Crew", "Tauhan"), icon: Users, badge: myCrew.length || undefined },
    { key: "overtime", label: t("Overtime", "Overtime"), shortLabel: "OT", icon: Timer, badge: otReadyCount || undefined },
    { key: "advances", label: t("Advances", "Bale"), icon: Wallet, badge: finPendingCount || undefined },
    { key: "budget", label: t("Budget & Receipts", "Badyet at Resibo"), shortLabel: t("Budget", "Badyet"), icon: Receipt },
    { key: "payroll", label: t("Payroll", "Pasahod"), icon: Banknote },
    { key: "notes", label: t("Site Log", "Talaan"), icon: NotebookPen },
  ];

  return (
    <>
      <ResponsiveShell
        appName="ARC-VISION"
        companyName={settings.companyName}
        user={{
          name: me.name,
          subtitle: `${me.siteName || t("Field Site", "Site sa Field")} · ${me.employeeNo}`,
          kind: "supervisor",
          photo: me.avatarPhoto,
        }}
        navItems={navItems}
        activeKey={tab}
        onSelect={setTab}
        showNav
        onSignOut={() => signOut()}
      >
        {tab === "site" && (
          <SiteTab
            workers={myCrew}
            onAction={(action, worker) => setFlow({ action, worker })}
            onSheet={(kind, worker) => setSheet({ kind, worker })}
            onTab={setTab}
          />
        )}
        {tab === "crew" && <CrewTab workers={myCrew} onSheet={(kind, worker) => setSheet({ kind, worker })} />}
        {tab === "overtime" && <OvertimeTab onAction={(action, worker) => setFlow({ action, worker })} onRequest={(worker) => setSheet({ kind: "ot", worker })} />}
        {tab === "advances" && <AdvancesTab workers={myCrew} onSheet={(kind, worker) => setSheet({ kind, worker })} />}
        {tab === "budget" && <VisionBudgetTab lockedSiteId={me.id} />}
        {tab === "payroll" && <PayrollTab workers={[me, ...myCrew]} lockedSiteName={me.siteName} />}
        {tab === "notes" && <NotesTab workers={myCrew} />}
      </ResponsiveShell>

      {flow && <CrewFlow action={flow.action} worker={flow.worker} onClose={() => setFlow(null)} />}

      {sheet?.kind === "detail" && sheet.worker && (
        <WorkerSheet
          worker={sheet.worker}
          onClose={() => setSheet(null)}
          onSheet={(k) => setSheet({ kind: k, worker: sheet.worker })}
          onAction={(a) => {
            const w = sheet.worker;
            setSheet(null);
            setFlow({ action: a, worker: w });
          }}
        />
      )}
      {sheet?.kind === "cash" && sheet.worker && <CashAdvanceSheet worker={sheet.worker} onClose={() => setSheet(null)} />}
      {sheet?.kind === "loan" && sheet.worker && <LoanSheet worker={sheet.worker} onClose={() => setSheet(null)} />}
      {sheet?.kind === "ot" && <OvertimeRequestSheet worker={sheet.worker} crew={myCrew} onClose={() => setSheet(null)} />}
      {sheet?.kind === "badge" && sheet.worker && <BadgeModal subject={{ division: "vision", person: sheet.worker }} onClose={() => setSheet(null)} />}
      {sheet?.kind === "enroll" && sheet.worker && <SupervisorWorkerEnrollSheet worker={sheet.worker} onClose={() => setSheet(null)} />}
    </>
  );
}

function SupervisorWorkerEnrollSheet({ worker, onClose }: { worker: VisionPerson; onClose: () => void }) {
  const { call } = useStore();
  return (
    <FaceEnrollModal
      personName={worker.name}
      hasExisting={hasEnrolledBiometrics(worker)}
      canReset={false}
      allowPhotoUpload
      onSave={async ({ descriptor, descriptors, photo, livenessProof }) => {
        await call(`/api/vision/people/${worker.id}/enroll-face`, "POST", {
          descriptor,
          descriptors,
          photo,
          livenessProof,
        });
      }}
      onClose={onClose}
    />
  );
}

function SiteTab({
  workers,
  onAction,
  onSheet,
  onTab,
}: {
  workers: VisionPerson[];
  onAction: (a: CrewAction, w?: VisionPerson) => void;
  onSheet: (k: SheetKind, w?: VisionPerson) => void;
  onTab: (t: Tab) => void;
}) {
  const { meVisionSupervisor: me, vision, settings } = useStore();
  const { lang, t } = useLang();
  const today = todayKey();
  const cur = settings.currency;
  if (!me) return null;

  const selfStatus = liveStatus(me.id, vision.attendance, vision.overtime, today);
  const inNow = workers.filter((w) => {
    const s = liveStatus(w.id, vision.attendance, vision.overtime, today);
    return s.tone === "on" || s.tone === "late" || s.tone === "ot";
  }).length;
  const otReady = vision.overtime.filter((o) => overtimePhase(o, today) === "ready");
  const myWeekNet = computePayroll(me, weekEndFor(today), vision, settings).net;

  return (
    <>
      <PageHeader
        kicker={`ARC-VISION · ${me.siteName || t("Project Site", "Site ng Proyekto")}`}
        title={`${t("Site Manager", "Site Manager")} · ${me.name.split(" ")[0]}`}
        action={
          <button
            type="button"
            onClick={() => onSheet("badge", me)}
            className="flex items-center gap-1.5 rounded-full bg-surface px-3.5 py-2 text-[12px] font-medium ring-1 ring-line"
          >
            <QrCode size={14} /> {t("My badge", "Aking badge")}
          </button>
        }
      />

      <Card dark className="border-0 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <Avatar name={me.name} kind="supervisor" size={48} photo={me.avatarPhoto} />
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-gold">
                {t("Manager Self-Shift", "Sariling Shift ng Manager")}
              </p>
              <p className="text-[16px] font-semibold">{me.name}</p>
              <p className="text-[12px] text-on-hero/70">
                {translateLiveStatus(selfStatus.label, lang)} · {t("Est. week net", "Tantyang sahod ngayong linggo")} {fmtMoney(myWeekNet, cur, 0)}
              </p>
            </div>
          </div>
          {!selfStatus.rec ? (
            <button type="button" onClick={() => onAction("in", me)} className="rounded-full bg-gold px-4 py-2 text-[13px] font-semibold text-on-accent">
              {t("Clock in", "Mag-time in")}
            </button>
          ) : selfStatus.rec.timeOut == null ? (
            <button type="button" onClick={() => onAction("out", me)} className="rounded-full bg-on-hero/15 px-4 py-2 text-[13px] font-semibold text-on-hero">
              {t("Clock out", "Mag-time out")}
            </button>
          ) : null}
        </div>
      </Card>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onAction("in")}
          className="flex items-center justify-center gap-2 rounded-[22px] bg-gold py-4 text-[14px] font-semibold text-on-accent shadow-sm transition hover:brightness-105"
        >
          <LogIn size={18} /> {t("Clock In Crew", "Time In ng Crew")}
        </button>
        <button
          type="button"
          onClick={() => onAction("out")}
          className="flex items-center justify-center gap-2 rounded-[22px] bg-hero py-4 text-[14px] font-semibold text-on-hero shadow-sm"
        >
          <LogOut size={18} /> {t("Clock Out Crew", "Time Out ng Crew")}
        </button>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2.5">
        <Stat label={t("Crew On Site", "Nasa Site")} value={inNow} sub={t(`of ${workers.length}`, `sa ${workers.length}`)} tone="gold" />
        <Stat label={t("OT Ready", "Handang OT")} value={otReady.length} sub={t("approved today", "aprubado ngayon")} tone={otReady.length > 0 ? "clay" : "gold"} />
        <button
          type="button"
          onClick={() => onTab("notes")}
          className="flex flex-col justify-between rounded-[24px] bg-surface p-3.5 text-left ring-1 ring-line hover:bg-fg/[0.03]"
        >
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-fg/60">{t("Site Log", "Talaan")}</span>
          <span className="mt-2 flex items-center justify-between text-[13px] font-semibold">
            {vision.notes.length} {t("entries", "tala")} <ChevronRight size={14} />
          </span>
        </button>
      </div>

      <SectionTitle
        action={
          <button type="button" onClick={() => onTab("crew")} className="text-[12px] font-semibold text-gold-ink">
            {t("All crew", "Lahat ng tauhan")} ({workers.length}) ›
          </button>
        }
      >
        {t("Today's Crew Status", "Estado ng Crew Ngayon")}
      </SectionTitle>
      {workers.length === 0 ? (
        <Empty icon={Users}>{t("No workers assigned to your site yet.", "Wala pang tauhang nakatalaga sa iyong site.")}</Empty>
      ) : (
        <div className="space-y-2">
          {workers.map((w) => {
            const s = liveStatus(w.id, vision.attendance, vision.overtime, today);
            return (
              <Card key={w.id} className="flex items-center gap-3 p-3.5">
                <button type="button" onClick={() => onSheet("detail", w)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <Avatar name={w.name} kind="worker" size={40} photo={w.avatarPhoto} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-semibold">{w.name}</p>
                    <p className="text-[12px] text-muted">
                      {translateWorkerRole(w.role, lang)} · <span className={cx("inline-block h-2 w-2 rounded-full", LIVE_DOT[s.tone])} /> {translateLiveStatus(s.label, lang)}
                    </p>
                  </div>
                </button>
                {s.tone === "ot" ? (
                  <button type="button" onClick={() => onAction("ot-end", w)} className="h-9 rounded-xl bg-gold px-3.5 text-[12px] font-semibold text-on-accent">
                    {t("End OT", "Tapusin OT")}
                  </button>
                ) : !s.rec ? (
                  <button type="button" onClick={() => onAction("in", w)} className="h-9 rounded-xl bg-hero px-3.5 text-[12px] font-semibold text-on-hero">
                    {t("In", "Pasok")}
                  </button>
                ) : s.rec.timeOut == null ? (
                  <button type="button" onClick={() => onAction("out", w)} className="h-9 rounded-xl border border-line bg-fg/[0.08] px-3.5 text-[12px] font-semibold">
                    {t("Out", "Labas")}
                  </button>
                ) : s.otPhase === "ready" ? (
                  <button type="button" onClick={() => onAction("ot-start", w)} className="h-9 rounded-xl bg-gold px-3.5 text-[12px] font-semibold text-on-accent">
                    {t("Start OT", "Simulan OT")}
                  </button>
                ) : (
                  <StatusChip status={s.rec.status} />
                )}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

function CrewTab({ workers, onSheet }: { workers: VisionPerson[]; onSheet: (k: SheetKind, w?: VisionPerson) => void }) {
  const { vision, settings } = useStore();
  const { lang, t } = useLang();
  const [q, setQ] = useState("");
  const today = todayKey();
  const cur = settings.currency;
  const list = workers.filter((w) => `${w.name} ${w.role} ${w.employeeNo}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <PageHeader kicker={`${workers.length} ${t("workers under you", "tauhan sa ilalim mo")}`} title={t("Crew", "Mga Tauhan")} />
      <div className="relative flex h-11 items-center rounded-xl border border-line bg-surface px-3.5 focus-within:border-gold">
        <Search size={16} className="shrink-0 text-fg/45" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("Search name, role or ID", "Maghanap ng pangalan, trabaho o ID")}
          className="w-full bg-transparent px-3 text-[14px] text-fg placeholder:text-fg/45 focus:outline-none"
        />
      </div>
      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        {list.map((w) => {
          const s = liveStatus(w.id, vision.attendance, vision.overtime, today);
          const activeLoan = vision.finance.find((f) => f.workerId === w.id && f.kind === "loan" && f.status === "approved" && loanBalance(f, today) > 0);
          const enrolled = hasEnrolledBiometrics(w);
          return (
            <Card key={w.id} className="overflow-hidden p-0">
              <button type="button" onClick={() => onSheet("detail", w)} className="flex w-full items-center gap-3 p-4 text-left">
                <Avatar name={w.name} kind="worker" size={48} photo={w.avatarPhoto} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15.5px] font-bold">{w.name}</p>
                  <p className="truncate text-[12.5px] text-muted">
                    {translateWorkerRole(w.role, lang)} · <span className="font-mono">{w.employeeNo}</span>
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px]">
                    <span className={cx("h-2 w-2 rounded-full", LIVE_DOT[s.tone])} /> {translateLiveStatus(s.label, lang)}
                    {enrolled ? (
                      <span className="ml-1 rounded-lg bg-gold/20 px-2 py-0.5 text-[11px] font-semibold text-gold-ink">3D Face ID</span>
                    ) : (
                      <span className="ml-1 rounded-lg bg-clay/20 px-2 py-0.5 text-[11px] font-semibold text-clay-ink">{t("No Face ID", "Walang Face ID")}</span>
                    )}
                  </p>
                </div>
                <ChevronRight size={18} className="text-fg/40" />
              </button>
              {activeLoan && (
                <p className="mx-4 -mt-1 mb-3 rounded-xl bg-mauve/15 px-3 py-1.5 text-[12px] text-mauve-ink">
                  {t("Loan balance", "Balanse ng utang")} {fmtMoney(loanBalance(activeLoan, today), cur, 0)} / {fmtMoney(activeLoan.amount, cur, 0)}
                </p>
              )}
              <div className="grid grid-cols-3 border-t border-line">
                {[
                  { k: "cash" as const, label: t("Cash advance", "Bale"), icon: Banknote },
                  { k: "loan" as const, label: t("Loan", "Pautang"), icon: HandCoins },
                  { k: "ot" as const, label: t("Request OT", "Humingi ng OT"), icon: CalendarClock },
                ].map((a) => (
                  <button
                    key={a.k}
                    type="button"
                    onClick={() => onSheet(a.k, w)}
                    className="flex items-center justify-center gap-1.5 border-r border-line py-3 text-[12px] font-medium text-fg/80 last:border-r-0 hover:bg-fg/[0.04] hover:text-fg"
                  >
                    <a.icon size={15} className="text-gold-ink" /> {a.label}
                  </button>
                ))}
              </div>
            </Card>
          );
        })}
      </div>
      {list.length === 0 && (
        <Empty icon={Users}>
          {workers.length
            ? t("No workers match your search.", "Walang tauhang tumugma sa paghahanap.")
            : t("No workers are assigned to your site yet.", "Wala pang tauhang nakatalaga sa iyong site.")}
        </Empty>
      )}
    </>
  );
}

function WorkerSheet({
  worker,
  onClose,
  onSheet,
  onAction,
}: {
  worker: VisionPerson;
  onClose: () => void;
  onSheet: (k: "cash" | "loan" | "ot" | "badge" | "enroll") => void;
  onAction: (a: CrewAction) => void;
}) {
  const { vision, settings } = useStore();
  const { lang, t } = useLang();
  const today = todayKey();
  const cur = settings.currency;
  const s = liveStatus(worker.id, vision.attendance, vision.overtime, today);
  const week = vision.attendance.filter((a) => a.workerId === worker.id && a.date >= addDays(weekEndFor(today), -6)).sort((a, b) => b.date.localeCompare(a.date));
  const fin = vision.finance.filter((f) => f.workerId === worker.id).sort((a, b) => b.filedAt.localeCompare(a.filedAt)).slice(0, 4);
  const enrolled = hasEnrolledBiometrics(worker);

  return (
    <Sheet title={t("Worker", "Tauhan")} onClose={onClose}>
      <div className="flex items-center gap-3.5">
        <Avatar name={worker.name} kind="worker" size={58} photo={worker.avatarPhoto} />
        <div className="min-w-0">
          <p className="truncate text-[20px] font-semibold tracking-tight">{worker.name}</p>
          <p className="mt-0.5 text-[13px] text-muted">
            {translateWorkerRole(worker.role, lang)} · <span className="font-mono">{worker.employeeNo}</span>
          </p>
          <p className="mt-0.5 text-[12px] text-muted">
            Shift {fmtTime(worker.shiftStart)} – {fmtTime(worker.shiftEnd)}
            {worker.phone && (
              <>
                {" · "}
                <a href={`tel:${worker.phone}`} className="inline-flex items-center gap-1 text-gold-ink">
                  <Phone size={11} /> {worker.phone}
                </a>
              </>
            )}
          </p>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between rounded-2xl bg-fg/[0.04] px-4 py-3 text-[13px]">
        <span className="flex items-center gap-2 font-semibold">
          <span className={cx("h-2.5 w-2.5 rounded-full", LIVE_DOT[s.tone])} /> {translateLiveStatus(s.label, lang)}
        </span>
        {s.tone === "ot" ? (
          <button type="button" onClick={() => onAction("ot-end")} className="rounded-full bg-gold px-3.5 py-1.5 text-[12px] font-semibold text-on-accent">
            {t("End OT", "Tapusin OT")}
          </button>
        ) : !s.rec ? (
          <button type="button" onClick={() => onAction("in")} className="rounded-full bg-hero px-3.5 py-1.5 text-[12px] font-semibold text-on-hero">
            {t("Clock in", "Mag-time in")}
          </button>
        ) : s.rec.timeOut == null ? (
          <button type="button" onClick={() => onAction("out")} className="rounded-full bg-hero px-3.5 py-1.5 text-[12px] font-semibold text-on-hero">
            {t("Clock out", "Mag-time out")}
          </button>
        ) : s.otPhase === "ready" ? (
          <button type="button" onClick={() => onAction("ot-start")} className="rounded-full bg-gold px-3.5 py-1.5 text-[12px] font-semibold text-on-accent">
            {t("Start OT", "Simulan OT")}
          </button>
        ) : null}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {[
          { k: "cash" as const, label: t("Cash advance", "Bale"), icon: Banknote },
          { k: "loan" as const, label: t("Loan", "Pautang"), icon: HandCoins },
          { k: "ot" as const, label: t("Request OT", "Humingi ng OT"), icon: CalendarClock },
        ].map((a) => (
          <button key={a.k} type="button" onClick={() => onSheet(a.k)} className="flex flex-col items-center gap-1.5 rounded-2xl bg-surface py-3 text-[12px] font-medium ring-1 ring-line transition hover:bg-fg/[0.04]">
            <a.icon size={18} className="text-gold-ink" /> {a.label}
          </button>
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button type="button" onClick={() => onSheet("badge")} className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-fg/[0.06] px-4 py-2.5 text-[12px] font-medium text-fg/80 hover:bg-fg/10">
          <ScanFace size={14} /> {t("View QR badge", "Tingnan ang QR badge")}
        </button>
        {!enrolled ? (
          <button
            type="button"
            onClick={() => onSheet("enroll")}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-gold px-4 py-2.5 text-[12px] font-semibold text-on-accent hover:brightness-105"
          >
            <ShieldCheck size={14} /> {t("Enroll 3D Face ID", "I-enroll ang Face ID")}
          </button>
        ) : (
          <span className="flex items-center justify-center gap-1.5 rounded-full bg-gold/18 px-3.5 py-2.5 text-[12px] font-medium text-gold-ink">
            <ShieldCheck size={14} /> {t("3D Face ID active", "Aktibo ang Face ID")}
          </span>
        )}
      </div>

      <SectionTitle>{t("This week", "Ngayong linggo")}</SectionTitle>
      {week.length === 0 ? (
        <Empty>{t("No attendance yet this week.", "Wala pang attendance ngayong linggo.")}</Empty>
      ) : (
        <div className="divide-y divide-line rounded-2xl bg-surface ring-1 ring-line">
          {week.map((a) => (
            <div key={a.id} className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
              <span className="font-semibold">{fmtDate(a.date, { weekday: "short", month: "short", day: "numeric" })}</span>
              <span className="font-mono text-[12px] text-muted">
                {fmtTime(a.timeIn)} – {fmtTime(a.timeOut)}
              </span>
              <StatusChip status={a.status} />
            </div>
          ))}
        </div>
      )}
      {fin.length > 0 && (
        <>
          <SectionTitle>{t("Advances & loans", "Mga bale at pautang")}</SectionTitle>
          <div className="space-y-2">
            {fin.map((f) => (
              <div key={f.id} className="flex items-center justify-between rounded-2xl bg-surface px-3.5 py-2.5 text-[13px] ring-1 ring-line">
                <span>
                  <span className="font-semibold">{f.kind === "loan" ? t("Loan", "Pautang") : t("Cash advance", "Bale")}</span> · {fmtMoney(f.amount, cur, 0)}
                  <span className="block text-[11px] text-muted">{t("Filed", "Isinumite")} {fmtDate(f.filedAt)}</span>
                </span>
                <ApprovalChip status={f.status} />
              </div>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}

function AmountButtons({
  amounts,
  value,
  currency,
  onChange,
}: {
  amounts: readonly number[];
  value: number | null;
  currency: string;
  onChange: (n: number) => void;
}) {
  return (
    <div className={cx("grid gap-2", amounts.length === 3 ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-4")}>
      {amounts.map((a) => (
        <button
          key={a}
          type="button"
          onClick={() => onChange(a)}
          aria-pressed={value === a}
          className={cx(
            "rounded-2xl py-4 text-center transition active:scale-[0.97]",
            value === a ? "bg-hero text-on-hero shadow-sm" : "bg-surface ring-1 ring-line hover:bg-fg/[0.03]",
          )}
        >
          <span className={cx("block font-mono text-[24px] font-semibold leading-none", value === a && "text-gold")}>
            {currency}
            {fmtK(a)}
          </span>
          <span className={cx("mt-1.5 block font-mono text-[10px]", value === a ? "text-on-hero/70" : "text-muted")}>{fmtMoney(a, currency, 0)}</span>
        </button>
      ))}
    </div>
  );
}

function FinanceSubmit({
  worker,
  kind,
  amount,
  note,
  disabled,
  onClose,
}: {
  worker: VisionPerson;
  kind: FinanceKind;
  amount: number | null;
  note?: string;
  disabled?: boolean;
  onClose: () => void;
}) {
  const { call, settings } = useStore();
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  if (done) {
    return (
      <div className="anim-rise rounded-2xl bg-gold/20 p-4 text-center">
        <Check size={26} className="mx-auto text-gold-ink" />
        <p className="mt-1.5 font-semibold">{t("Sent for executive approval", "Ipinadala para sa aprobasyon")}</p>
        <p className="text-[12px] text-muted">{t("It stays pending until the CEO confirms it.", "Mananatiling nakabinbin hanggang aprubahan ng CEO.")}</p>
        <PrimaryButton tone="hero" className="mt-3" onClick={onClose}>
          {t("Done", "Tapos na")}
        </PrimaryButton>
      </div>
    );
  }
  return (
    <div className="space-y-2.5">
      <ErrorNote>{error}</ErrorNote>
      <PrimaryButton
        tone="gold"
        disabled={busy || disabled || !amount}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await call("/api/vision/finance", "POST", { workerId: worker.id, kind, amount, note });
            setDone(true);
          } catch (err) {
            setError(err instanceof Error ? err.message : t("Could not file request", "Hindi maisumite ang request"));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy
          ? t("Filing…", "Isinusumite…")
          : amount
            ? `${t("File", "Isumite ang")} ${kind === "loan" ? t("loan", "pautang") : t("cash advance", "bale")} · ${fmtMoney(amount, settings.currency, 0)}`
            : t("Choose an amount", "Pumili ng halaga")}
      </PrimaryButton>
    </div>
  );
}

function CashAdvanceSheet({ worker, onClose }: { worker: VisionPerson; onClose: () => void }) {
  const { settings, vision } = useStore();
  const { t } = useLang();
  const [amount, setAmount] = useState<number | null>(null);
  const today = todayKey();
  const cur = settings.currency;
  const open = isCashAdvanceWindowOpen(today, settings.cashAdvanceWednesdayOnly);
  const locked = !open;
  const nextOpen = nextCashAdvanceWindowStart(today);
  const targetWed = cashAdvanceWednesdayFor(today);
  const payday = weekEndFor(today);
  const already = vision.finance.find((f) => f.workerId === worker.id && f.kind === "cash-advance" && f.status !== "declined" && weekEndFor(f.filedAt) === payday);

  return (
    <Sheet title={t("Cash advance", "Bale (Cash advance)")} onClose={onClose}>
      <WorkerStrip worker={worker} />
      <div className={cx("mt-4 flex items-start gap-3 rounded-2xl p-3.5 text-[12px]", locked ? "bg-clay/15 text-clay-ink" : "bg-gold/20 text-gold-ink")}>
        <CalendarClock size={16} className="mt-0.5 shrink-0" />
        <p>
          {locked ? (
            <>
              {t("Cash advances must be requested", "Ang bale ay dapat isumite")}{" "}
              <strong>{t("before Wednesday (Sunday–Tuesday)", "bago ang Miyerkules (Linggo–Martes)")}</strong>{" "}
              {t("so they can be approved before", "para maaprubahan bago ang")}{" "}
              <strong>{fmtDate(targetWed, { weekday: "short", month: "short", day: "numeric" })}</strong>.{" "}
              {t("Next request window opens", "Susunod na pagbubukas:")}{" "}
              <strong>{fmtDate(nextOpen, { weekday: "long", month: "short", day: "numeric" })}</strong>.
            </>
          ) : (
            <>
              {settings.cashAdvanceWednesdayOnly
                ? t("Pre-Wednesday request window is open (Sun–Tue) for approval before Wednesday release.", "Bukas ang pag-file ng bale (Linggo–Martes) bago ang bigayan sa Miyerkules.")
                : t("Cash advances are open any day.", "Bukas ang bale kahit anong araw.")}{" "}
              {t("Deducted in full on the", "Ibabalik nang buo sa sahod sa")}{" "}
              <strong>{fmtDate(payday, { weekday: "long", month: "short", day: "numeric" })}</strong>.
            </>
          )}
        </p>
      </div>
      {already ? (
        <p className="mt-4 rounded-2xl bg-fg/[0.05] p-3.5 text-[13px]">
          {t(
            `${worker.name.split(" ")[0]} already has a ${fmtMoney(already.amount, cur, 0)} cash advance this week (${already.status}).`,
            `May ${fmtMoney(already.amount, cur, 0)} bale na si ${worker.name.split(" ")[0]} ngayong linggo (${already.status === "approved" ? "aprubado" : "nakabinbin"}).`,
          )}
        </p>
      ) : (
        <>
          <p className="mb-2 mt-5 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-fg/60">{t("Amount", "Halaga")}</p>
          <AmountButtons amounts={CASH_ADVANCE_AMOUNTS} value={amount} currency={cur} onChange={setAmount} />
          <div className="mt-5">
            <FinanceSubmit worker={worker} kind="cash-advance" amount={amount} disabled={locked} onClose={onClose} />
          </div>
        </>
      )}
    </Sheet>
  );
}

function LoanSheet({ worker, onClose }: { worker: VisionPerson; onClose: () => void }) {
  const { vision, settings } = useStore();
  const { t } = useLang();
  const [amount, setAmount] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const today = todayKey();
  const cur = settings.currency;
  const active = vision.finance.find((f) => f.workerId === worker.id && f.kind === "loan" && (f.status === "pending" || (f.status === "approved" && loanBalance(f, today) > 0)));
  const preview = amount ? deductionSchedule({ id: "preview", workerId: worker.id, requestedBy: "", kind: "loan", amount, filedAt: today, status: "approved" }) : [];

  return (
    <Sheet title={t("Cash loan", "Pautang (Loan)")} onClose={onClose}>
      <WorkerStrip worker={worker} />
      {active ? (
        <p className="mt-4 rounded-2xl bg-clay/15 p-3.5 text-[13px] text-clay-ink">
          {t(
            `${worker.name.split(" ")[0]} has a ${active.status === "pending" ? "pending" : "running"} ${fmtMoney(active.amount, cur, 0)} loan${active.status === "approved" ? ` with ${fmtMoney(loanBalance(active, today), cur, 0)} left to repay` : ""}. A new loan can be filed once it is settled.`,
            `May ${active.status === "pending" ? "nakabinbin" : "kasalukuyan"} nang ${fmtMoney(active.amount, cur, 0)} pautang si ${worker.name.split(" ")[0]}${active.status === "approved" ? ` (natitirang balanse: ${fmtMoney(loanBalance(active, today), cur, 0)})` : ""}. Puwede lang mag-file ulit kapag bayad na.`,
          )}
        </p>
      ) : (
        <>
          <p className="mt-4 text-[13px] text-muted">
            {t(
              "Repaid 25% every Saturday payday, starting the week after the request. Needs executive approval first.",
              "Babayaran ng 25% bawat Sabado, simula sa susunod na linggo. Kailangan ng aprobasyon ng CEO.",
            )}
          </p>
          <p className="mb-2 mt-4 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-fg/60">{t("Amount", "Halaga")}</p>
          <AmountButtons amounts={LOAN_AMOUNTS} value={amount} currency={cur} onChange={setAmount} />
          {preview.length > 0 && (
            <div className="anim-fade mt-4 rounded-2xl bg-surface p-3.5 ring-1 ring-line">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-fg/60">
                {t("Repayment schedule (if approved today)", "Iskedyul ng bayad (kung aprubahan ngayon)")}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {preview.map((d) => (
                  <div key={d.installment} className="rounded-xl bg-fg/[0.04] p-2 text-center">
                    <p className="font-mono text-[14px] font-semibold leading-none">{fmtMoney(d.amount, cur, 0)}</p>
                    <p className="mt-1 text-[10px] text-muted">{fmtDate(d.due, { month: "short", day: "numeric" })}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="mt-4">
            <Field label={t("Purpose (optional)", "Dahilan (opsyonal)")}>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("e.g. Medical bills", "hal. Gastos sa ospital")} className={inputCls} />
            </Field>
          </div>
          <div className="mt-5">
            <FinanceSubmit worker={worker} kind="loan" amount={amount} note={note} onClose={onClose} />
          </div>
        </>
      )}
    </Sheet>
  );
}

function WorkerStrip({ worker }: { worker: VisionPerson }) {
  const { lang } = useLang();
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-fg/[0.04] p-3">
      <Avatar name={worker.name} kind={worker.kind} size={40} photo={worker.avatarPhoto} />
      <div className="min-w-0">
        <p className="truncate text-[14px] font-semibold">{worker.name}</p>
        <p className="truncate text-[12px] text-muted">
          {translateWorkerRole(worker.role, lang)} · <span className="font-mono">{worker.employeeNo}</span>
        </p>
      </div>
    </div>
  );
}

function OvertimeRequestSheet({ worker: preset, crew, onClose }: { worker?: VisionPerson; crew: VisionPerson[]; onClose: () => void }) {
  const { meVisionSupervisor: me, call } = useStore();
  const { lang, t } = useLang();
  const today = todayKey();
  const selectable = me ? [me, ...crew] : crew;
  const [workerId, setWorkerId] = useState(preset?.id ?? "");
  const worker = selectable.find((w) => w.id === workerId);
  const [date, setDate] = useState(addDays(today, 1));
  const [start, setStart] = useState(toHHMM(worker?.shiftEnd ?? 960));
  const [end, setEnd] = useState(toHHMM((worker?.shiftEnd ?? 960) + 120));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const mins = fromHHMM(end) - fromHHMM(start);

  return (
    <Sheet title={t("Request overtime", "Humingi ng overtime")} onClose={onClose}>
      {done ? (
        <div className="anim-rise rounded-2xl bg-gold/20 p-5 text-center">
          <Check size={28} className="mx-auto text-gold-ink" />
          <p className="mt-2 font-semibold">
            {t("Overtime filed for", "Isinumite ang overtime para sa")} {fmtDate(date, { weekday: "long", month: "short", day: "numeric" })}
          </p>
          <p className="text-[12px] text-muted">
            {t("Once approved, start it on that day with QR, Face ID and a before photo.", "Kapag aprubado, simulan ito gamit ang QR, Face ID at larawan bago ang OT.")}
          </p>
          <PrimaryButton tone="hero" className="mt-4" onClick={onClose}>
            {t("Done", "Tapos na")}
          </PrimaryButton>
        </div>
      ) : (
        <div className="space-y-4">
          {preset ? (
            <WorkerStrip worker={preset} />
          ) : (
            <Field label={t("Personnel", "Tauhan")}>
              <select value={workerId} onChange={(e) => setWorkerId(e.target.value)} className={inputCls}>
                <option value="">{t("Select worker or site manager…", "Pumili ng tauhan o site manager…")}</option>
                {selectable.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} · {w.kind === "supervisor" ? `${w.role || "Site Manager"} (${t("Me", "Ako")})` : translateWorkerRole(w.role, lang)}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field
            label={t("Overtime date", "Petsa ng overtime")}
            hint={t("Overtime must be requested ahead of time — the earliest date is tomorrow.", "Kailangang i-request nang maaga ang OT — pinakamaaga ay bukas.")}
          >
            <input type="date" min={addDays(today, 1)} value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("Start", "Simula")}>
              <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} />
            </Field>
            <Field label={t("End", "Tapos")}>
              <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <p className="text-[12px] text-muted">
            {mins > 0
              ? t(
                  `${fmtHours(mins)} planned · paid at the worker's hourly rate (daily rate ÷ 8)`,
                  `${fmtHours(mins)} nakaplano · bayad sa orasang rate (arawan ÷ 8)`,
                )
              : t("End time must be after start time", "Ang oras ng tapos ay dapat mas huli sa simula")}
          </p>
          <Field label={t("Work to be done", "Gawaing tatapusin")}>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder={t("e.g. Finish slab formworks before Monday pour", "hal. Tapusin ang formworks bago magbuhos sa Lunes")}
              className={inputCls}
            />
          </Field>
          <ErrorNote>{error}</ErrorNote>
          <PrimaryButton
            tone="gold"
            disabled={busy || !workerId || mins <= 0 || reason.trim().length < 3 || date <= today}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await call("/api/vision/overtime", "POST", { workerId, date, plannedStart: fromHHMM(start), plannedEnd: fromHHMM(end), reason });
                setDone(true);
              } catch (err) {
                setError(err instanceof Error ? err.message : t("Could not file overtime", "Hindi maisumite ang overtime"));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? t("Filing…", "Isinusumite…") : t("Send for approval", "Ipadala para sa aprobasyon")}
          </PrimaryButton>
        </div>
      )}
    </Sheet>
  );
}

export function OvertimeCard({ o, worker, actions }: { o: VisionOvertime; worker?: VisionPerson; actions?: ReactNode }) {
  const { t } = useLang();
  const today = todayKey();
  const phase = overtimePhase(o, today);
  const now = useNow(30000);
  const mins = overtimeMinutes(o, phase === "in-progress" ? now.getHours() * 60 + now.getMinutes() : undefined);
  return (
    <Card className="overflow-hidden p-0">
      <div className="flex items-start gap-3 p-4">
        <Avatar name={worker?.name ?? "?"} kind={worker?.kind} size={40} photo={worker?.avatarPhoto} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-[14px] font-semibold">{worker?.name ?? t("Unknown worker", "Hindi kilalang tauhan")}</p>
            <PhaseChip phase={phase} />
          </div>
          <p className="mt-0.5 text-[12px] text-muted">
            {fmtDate(o.date, { weekday: "short", month: "short", day: "numeric" })} · {fmtTime(o.plannedStart)} – {fmtTime(o.plannedEnd)}
          </p>
          <p className="mt-1.5 text-[13px]">{o.reason}</p>
          {o.startedAt != null && (
            <p className="mt-1.5 flex items-center gap-1.5 font-mono text-[11px] text-gold-ink">
              <Clock3 size={12} /> {fmtTime(o.startedAt)} → {o.endedAt != null ? `${fmtTime(o.endedAt)} (${fmtHours(mins)})` : `${t("running", "kasalukuyan")} · ${fmtHours(mins)}`}
            </p>
          )}
        </div>
      </div>
      {(o.beforePhotoId || o.afterPhotoId) && (
        <div className="grid grid-cols-2 gap-2 px-4 pb-3">
          <ProofPhoto id={o.beforePhotoId} alt="Before OT" label={t("Before", "Bago")} className="aspect-[4/3] rounded-xl" />
          <ProofPhoto id={o.afterPhotoId} alt="After OT" label={t("After", "Pagkatapos")} className="aspect-[4/3] rounded-xl" />
        </div>
      )}
      {actions && <div className="border-t border-line bg-fg/[0.02] px-4 py-3">{actions}</div>}
    </Card>
  );
}

function OvertimeTab({ onAction, onRequest }: { onAction: (a: CrewAction, w: VisionPerson) => void; onRequest: (w?: VisionPerson) => void }) {
  const { vision, visionPeopleById, call } = useStore();
  const { t } = useLang();
  const [seg, setSeg] = useState<"today" | "upcoming" | "history">("today");
  const today = todayKey();
  const groups = useMemo(() => {
    const sorted = [...vision.overtime].sort((a, b) => a.date.localeCompare(b.date));
    return {
      today: sorted.filter((o) => ["ready", "in-progress"].includes(overtimePhase(o, today))),
      upcoming: sorted.filter((o) => ["pending", "scheduled"].includes(overtimePhase(o, today))),
      history: sorted.filter((o) => ["completed", "declined", "missed"].includes(overtimePhase(o, today))).reverse(),
    };
  }, [vision.overtime, today]);

  return (
    <>
      <PageHeader
        kicker={t("Request ahead · approve · verify", "I-request nang maaga · aprubahan · i-verify")}
        title="Overtime"
        action={
          <button type="button" onClick={() => onRequest()} className="flex items-center gap-1.5 rounded-full bg-gold px-4 py-2.5 text-[13px] font-semibold text-on-accent shadow-sm transition hover:brightness-105">
            <Plus size={16} /> {t("Request OT", "Humingi ng OT")}
          </button>
        }
      />
      <Segmented
        value={seg}
        onChange={setSeg}
        options={[
          { value: "today", label: t("Today", "Ngayon"), badge: groups.today.length || undefined },
          { value: "upcoming", label: t("Upcoming", "Paparating"), badge: groups.upcoming.filter((o) => o.status === "pending").length || undefined },
          { value: "history", label: t("History", "Kasaysayan") },
        ]}
      />
      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        {groups[seg].map((o) => {
          const w = visionPeopleById.get(o.workerId);
          const phase = overtimePhase(o, today);
          return (
            <OvertimeCard
              key={o.id}
              o={o}
              worker={w}
              actions={
                w && phase === "ready" ? (
                  <PrimaryButton tone="gold" className="py-2.5 text-[13px]" onClick={() => onAction("ot-start", w)}>
                    {t("Start · QR, Face ID & before photo", "Simulan · QR, Face ID at larawan")}
                  </PrimaryButton>
                ) : w && phase === "in-progress" ? (
                  <PrimaryButton tone="hero" className="py-2.5 text-[13px]" onClick={() => onAction("ot-end", w)}>
                    <TimerOff size={15} /> {t("End · QR, Face ID & after photo", "Tapusin · QR, Face ID at larawan")}
                  </PrimaryButton>
                ) : phase === "pending" ? (
                  <PrimaryButton tone="absent" className="py-2 text-[12px]" onClick={() => call(`/api/vision/overtime/${o.id}/cancel`)}>
                    {t("Withdraw request", "Bawiin ang request")}
                  </PrimaryButton>
                ) : undefined
              }
            />
          );
        })}
      </div>
      {groups[seg].length === 0 && (
        <Empty icon={Timer}>
          {seg === "today"
            ? t("No approved overtime scheduled for today.", "Walang aprubadong overtime ngayong araw.")
            : seg === "upcoming"
              ? t("No upcoming overtime requests.", "Walang paparating na request ng overtime.")
              : t("No overtime history yet.", "Wala pang tala ng overtime.")}
        </Empty>
      )}
    </>
  );
}

function AdvancesTab({ workers, onSheet }: { workers: VisionPerson[]; onSheet: (k: "cash" | "loan", w: VisionPerson) => void }) {
  const { meVisionSupervisor: me, vision, visionPeopleById, call, settings } = useStore();
  const { lang, t } = useLang();
  const [seg, setSeg] = useState<FinanceKind>("cash-advance");
  const today = todayKey();
  const cur = settings.currency;
  const list = vision.finance.filter((f) => f.kind === seg).sort((a, b) => b.filedAt.localeCompare(a.filedAt));
  const isOpen = isCashAdvanceWindowOpen(today, settings.cashAdvanceWednesdayOnly);
  const nextOpen = nextCashAdvanceWindowStart(today);
  const [pick, setPick] = useState(false);
  const selectable = me ? [me, ...workers] : workers;

  return (
    <>
      <PageHeader
        kicker={
          seg === "cash-advance"
            ? settings.cashAdvanceWednesdayOnly
              ? isOpen
                ? t("Sun–Tue window open (before Wed)", "Bukas ang bale (Lin–Mar bago Miy)")
                : `${t("Cutoff passed · opens", "Tapos na ang cut-off · magbubukas")} ${fmtDate(nextOpen, { weekday: "short", month: "short", day: "numeric" })}`
              : t("Open any day", "Bukas kahit anong araw")
            : t("25% weekly repayment", "25% bayad bawat linggo")
        }
        title={t("Advances", "Mga Bale at Pautang")}
        action={
          <button type="button" onClick={() => setPick(true)} className="flex items-center gap-1.5 rounded-full bg-gold px-4 py-2.5 text-[13px] font-semibold text-on-accent shadow-sm transition hover:brightness-105">
            <Plus size={16} /> {seg === "loan" ? t("New loan", "Bagong pautang") : t("New cash advance", "Bagong bale")}
          </button>
        }
      />
      <Segmented
        value={seg}
        onChange={setSeg}
        options={[
          { value: "cash-advance", label: t("Cash advance", "Bale"), badge: vision.finance.filter((f) => f.kind === "cash-advance" && f.status === "pending").length || undefined },
          { value: "loan", label: t("Loans", "Pautang"), badge: vision.finance.filter((f) => f.kind === "loan" && f.status === "pending").length || undefined },
        ]}
      />
      <div className="mt-4 space-y-2.5">
        {list.map((f) => {
          const w = visionPeopleById.get(f.workerId);
          const sched = deductionSchedule(f);
          return (
            <Card key={f.id} className="flex flex-wrap items-center gap-3">
              <Avatar name={w?.name ?? "?"} kind={w?.kind ?? "worker"} size={40} photo={w?.avatarPhoto} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate text-[14px] font-semibold">{w?.name}</p>
                  {w?.kind === "supervisor" && <KindTag kind="supervisor" />}
                </div>
                <p className="text-[12px] text-muted">
                  {t("Filed", "Isinumite")} {fmtDate(f.filedAt, { weekday: "short", month: "short", day: "numeric" })}
                  {f.note ? ` · ${f.note}` : ""}
                </p>
                {sched.length > 0 && (
                  <p className="mt-1 text-[12px] text-mauve-ink">
                    {f.kind === "cash-advance"
                      ? `${t("Deducted", "Kaltas sa")} ${fmtDate(sched[0].due, { weekday: "short", month: "short", day: "numeric" })} ${t("payroll", "sahod")}`
                      : `${fmtMoney(sched[0].amount, cur, 0)}/${t("week", "lgg")} · ${fmtDate(sched[0].due)} → ${fmtDate(sched[sched.length - 1].due)} · ${t("balance", "balanse")} ${fmtMoney(loanBalance(f, today), cur, 0)}`}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[18px] font-semibold">{fmtMoney(f.amount, cur, 0)}</span>
                <ApprovalChip status={f.status} />
              </div>
              {f.status === "pending" && (
                <button type="button" onClick={() => call(`/api/vision/finance/${f.id}/cancel`)} className="w-full rounded-full bg-fg/[0.06] py-2 text-[12px] font-medium text-fg/75 hover:bg-fg/10 sm:w-auto sm:px-3.5">
                  {t("Withdraw", "Bawiin")}
                </button>
              )}
            </Card>
          );
        })}
      </div>
      {list.length === 0 && (
        <Empty icon={Wallet}>
          {seg === "loan"
            ? t("No loans filed yet. Use the Crew list to file one.", "Wala pang naisumiteng pautang. Gamitin ang listahan ng Tauhan.")
            : t("No cash advances filed yet. Use the Crew list to file one.", "Wala pang naisumiteng bale. Gamitin ang listahan ng Tauhan.")}
        </Empty>
      )}

      {pick && (
        <Sheet title={t("Choose personnel", "Pumili ng tauhan")} onClose={() => setPick(false)}>
          <div className="space-y-2">
            {selectable.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => {
                  setPick(false);
                  onSheet(seg === "loan" ? "loan" : "cash", w);
                }}
                className="flex w-full items-center gap-3 rounded-2xl bg-surface p-3 text-left ring-1 ring-line transition hover:bg-fg/[0.03]"
              >
                <Avatar name={w.name} kind={w.kind} size={36} photo={w.avatarPhoto} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold">{w.name}</span>
                  <span className="block text-[12px] text-muted">
                    {w.kind === "supervisor" ? `${w.role || "Site Manager"} (${t("Me", "Ako")})` : translateWorkerRole(w.role, lang)}
                  </span>
                </span>
                <ChevronRight size={16} className="text-fg/35" />
              </button>
            ))}
            {selectable.length === 0 && <Empty>{t("No personnel assigned.", "Walang nakatalagang tauhan.")}</Empty>}
          </div>
        </Sheet>
      )}
    </>
  );
}

function NotesTab({ workers }: { workers: VisionPerson[] }) {
  const { vision, visionPeopleById, call, meVisionSupervisor: me } = useStore();
  const { lang, t } = useLang();
  const [text, setText] = useState("");
  const [tag, setTag] = useState<NoteTag>("progress");
  const [workerId, setWorkerId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const byDate = useMemo(() => {
    const m = new Map<string, typeof vision.notes>();
    for (const n of vision.notes) m.set(n.date, [...(m.get(n.date) ?? []), n]);
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [vision.notes]);

  return (
    <>
      <PageHeader kicker={t("Daily site log", "Araw-araw na talaan ng site")} title={t("Notes", "Mga Tala")} />
      <Card className="p-4">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          placeholder={t("Log progress, safety observations, deliveries or issues…", "Itala ang progreso, kaligtasan, mga delivery o isyu…")}
          className={cx(inputCls, "resize-none")}
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {NOTE_TAGS.map((tagSpec) => (
            <button
              key={tagSpec.value}
              type="button"
              onClick={() => setTag(tagSpec.value)}
              className={cx("rounded-full px-3 py-1.5 text-[12px] font-medium transition", tag === tagSpec.value ? "bg-hero text-on-hero" : tagSpec.cls)}
            >
              {translateNoteTag(tagSpec.value, lang)}
            </button>
          ))}
          <select value={workerId} onChange={(e) => setWorkerId(e.target.value)} className="ml-auto h-9 rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold text-fg focus:border-gold">
            <option value="">{t("Whole site", "Buong site")}</option>
            {workers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
        <div className="mt-3">
          <ErrorNote>{error}</ErrorNote>
        </div>
        <PrimaryButton
          tone="gold"
          className="mt-2"
          disabled={busy || text.trim().length < 2}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await call("/api/vision/notes", "POST", { text, tag, workerId: workerId || undefined });
              setText("");
            } catch (err) {
              setError(err instanceof Error ? err.message : t("Could not save note", "Hindi ma-save ang tala"));
            } finally {
              setBusy(false);
            }
          }}
        >
          <ClipboardList size={16} /> {busy ? t("Saving…", "Sine-save…") : t("Add to site log", "Idagdag sa talaan")}
        </PrimaryButton>
      </Card>

      {byDate.length === 0 && (
        <div className="mt-4">
          <Empty icon={NotebookPen}>{t("No notes yet.", "Wala pang tala.")}</Empty>
        </div>
      )}
      {byDate.map(([date, list]) => (
        <div key={date}>
          <SectionTitle>{date === todayKey() ? t("Today", "Ngayon") : fmtDate(date, { weekday: "long", month: "short", day: "numeric" })}</SectionTitle>
          <div className="space-y-2">
            {list.map((n) => {
              const tagSpec = NOTE_TAGS.find((x) => x.value === n.tag)!;
              const w = n.workerId ? visionPeopleById.get(n.workerId) : undefined;
              return (
                <div key={n.id} className="group flex gap-3 rounded-2xl bg-surface p-3.5 ring-1 ring-line">
                  <span className={cx("h-fit shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium", tagSpec.cls)}>{translateNoteTag(tagSpec.value, lang)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="whitespace-pre-wrap text-[14px]">{n.text}</p>
                    <p className="mt-1 text-[11px] text-muted">
                      {new Date(n.createdAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
                      {w ? ` · ${w.name}` : ` · ${t("Whole site", "Buong site")}`}
                    </p>
                  </div>
                  {n.authorId === me?.id && (
                    <button type="button" onClick={() => call(`/api/vision/notes/${n.id}`, "DELETE")} aria-label={t("Delete note", "Burahin ang tala")} className="h-fit rounded-full p-1.5 text-fg/35 hover:bg-fg/5 hover:text-absent-ink">
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );
}
