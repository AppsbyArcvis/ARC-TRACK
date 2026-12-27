import { useMemo, useState } from "react";
import {
  Banknote,
  Camera,
  Check,
  ChevronRight,
  HandCoins,
  HardHat,
  Search,
  Timer,
  Wallet,
  X,
} from "lucide-react";
import {
  addDays,
  buildRange,
  computePayroll,
  deductionSchedule,
  fmtDate,
  fmtMoney,
  fmtTime,
  hourlyRateOf,
  LIVE_DOT,
  liveStatus,
  loanBalance,
  overtimeMinutes,
  todayKey,
  weekEndFor,
  weekLabel,
  type VisionFinanceRequest,
  type VisionOvertime,
  type VisionPerson,
} from "../data";
import { useLang } from "../i18n";
import { useStore } from "../store";
import {
  ApprovalChip,
  Avatar,
  Card,
  cx,
  Empty,
  ErrorNote,
  KindTag,
  PageTitle,
  PrimaryButton,
  ProofPhoto,
  Ring,
  SectionTitle,
  Segmented,
  Sheet,
  Stat,
  StatusChip,
} from "../ui";
import { OvertimeCard } from "./SupervisorApp";
import { BudgetAlertBanner } from "./VisionBudget";

export function VisionOverview({
  onNavigate,
}: {
  onNavigate: (tab: "tracker" | "requests" | "payroll" | "sites" | "budget") => void;
}) {
  const { vision, visionWorkers, visionSupervisors, visionPeopleById, settings } = useStore();
  const today = todayKey();
  const weekEnd = weekEndFor(today);
  const cur = settings.currency;
  const [proof, setProof] = useState<{ worker: VisionPerson; day: string; supName?: string } | null>(null);

  const counts = useMemo(() => {
    let onTime = 0, late = 0, outCount = 0, notInCount = 0, otActive = 0;
    for (const w of visionWorkers) {
      const s = liveStatus(w.id, vision.attendance, vision.overtime, today);
      if (s.tone === "ot") otActive += 1;
      if (!s.rec) notInCount += 1;
      else if (s.rec.timeOut != null) outCount += 1;
      else if (s.rec.status === "late") late += 1;
      else onTime += 1;
    }
    const attended = onTime + late + outCount;
    const pct = visionWorkers.length ? Math.round((attended / visionWorkers.length) * 100) : 100;
    return { onTime, late, outCount, notInCount, otActive, attended, pct };
  }, [visionWorkers, vision.attendance, vision.overtime, today]);

  const weeklyNet = useMemo(
    () => vision.people.reduce((s, p) => s + computePayroll(p, weekEnd, vision, settings).net, 0),
    [vision, weekEnd, settings],
  );

  const pendingOt = vision.overtime.filter((o) => o.status === "pending").length;
  const pendingCa = vision.finance.filter((f) => f.kind === "cash-advance" && f.status === "pending").length;
  const pendingLoan = vision.finance.filter((f) => f.kind === "loan" && f.status === "pending").length;
  const totalPending = pendingOt + pendingCa + pendingLoan;

  return (
    <>
      <PageTitle kicker={`ARC-VISION · ${settings.companyName}`} title="Field & Payroll Overview" showMobileLogo />

      <BudgetAlertBanner onOpenBudget={() => onNavigate("budget")} compact />

      <div className="grid gap-3 md:grid-cols-[1.2fr_1fr]">
        <Card className="flex items-center gap-5 p-5">
          <Ring value={counts.pct} size={96} stroke={9} label="crew active" />
          <div className="grid flex-1 grid-cols-2 gap-x-4 gap-y-2.5 text-[12px]">
            <div>
              <p className="text-muted">On time now</p>
              <p className="font-mono text-[20px] font-semibold text-gold-ink">{counts.onTime}</p>
            </div>
            <div>
              <p className="text-muted">Late now</p>
              <p className="font-mono text-[20px] font-semibold text-clay-ink">{counts.late}</p>
            </div>
            <div>
              <p className="text-muted">Clocked out</p>
              <p className="font-mono text-[20px] font-semibold text-mauve-ink">{counts.outCount}</p>
            </div>
            <div>
              <p className="text-muted">Not in yet</p>
              <p className="font-mono text-[20px] font-semibold">{counts.notInCount}</p>
            </div>
          </div>
        </Card>

        <div className="grid grid-cols-2 gap-3">
          <Stat label="Saturday Payroll" value={fmtMoney(weeklyNet, cur, 0)} sub={weekLabel(weekEnd)} tone="gold" />
          <Stat
            label="Pending Approvals"
            value={totalPending}
            sub={`${pendingOt} OT · ${pendingCa + pendingLoan} Finance`}
            tone={totalPending > 0 ? "clay" : "gold"}
          />
          <button
            type="button"
            onClick={() => onNavigate("payroll")}
            className="flex items-center justify-between rounded-[22px] bg-surface px-4 py-3 text-left ring-1 ring-line transition hover:bg-fg/[0.03]"
          >
            <span className="flex items-center gap-2 text-[13px] font-semibold">
              <Wallet size={15} className="text-gold-ink" /> Payroll
            </span>
            <ChevronRight size={16} className="text-fg/40" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate("sites")}
            className="flex items-center justify-between rounded-[22px] bg-surface px-4 py-3 text-left ring-1 ring-line transition hover:bg-fg/[0.03]"
          >
            <span className="flex items-center gap-2 text-[13px] font-semibold">
              <HardHat size={15} className="text-gold-ink" /> {visionSupervisors.length} Sites
            </span>
            <ChevronRight size={16} className="text-fg/40" />
          </button>
        </div>
      </div>

      <SectionTitle
        action={
          <button type="button" onClick={() => onNavigate("sites")} className="text-[12px] font-semibold text-gold-ink">
            All sites ›
          </button>
        }
      >
        Active Project Sites
      </SectionTitle>
      {visionSupervisors.length === 0 ? (
        <Empty icon={HardHat}>No project sites created yet.</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {visionSupervisors.map((sup) => {
            const crew = visionWorkers.filter((w) => w.supervisorId === sup.id);
            const active = crew.filter((w) => vision.attendance.some((a) => a.workerId === w.id && a.date === today)).length;
            const latest = vision.checkins
              .filter((c) => c.supervisorId === sup.id)
              .sort((a, b) => b.date.localeCompare(a.date) || b.time - a.time)[0];
            return (
              <Card key={sup.id} className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold">{sup.siteName}</p>
                    <p className="text-[12px] text-muted">
                      Mgr: {sup.name} · {active}/{crew.length} crew today
                    </p>
                  </div>
                  <KindTag kind="supervisor" label={sup.employeeNo} />
                </div>
                {latest && (
                  <p className="mt-2 flex items-center gap-1.5 text-[11px] text-gold-ink">
                    <Camera size={12} /> Checked in {fmtDate(latest.date)} at {fmtTime(latest.time)}
                  </p>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <SectionTitle
        action={
          <button type="button" onClick={() => onNavigate("tracker")} className="text-[12px] font-semibold text-gold-ink">
            Full tracker ›
          </button>
        }
      >
        Recent Site Verification Proof
      </SectionTitle>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {vision.attendance
          .filter((a) => a.date === today)
          .slice(0, 6)
          .map((a) => {
            const w = visionPeopleById.get(a.workerId);
            if (!w) return null;
            const sup = w.supervisorId ? visionPeopleById.get(w.supervisorId) : undefined;
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => setProof({ worker: w, day: a.date, supName: sup?.name })}
                className="flex items-center gap-3 rounded-[22px] bg-surface p-3.5 text-left ring-1 ring-line transition hover:bg-fg/[0.03]"
              >
                <Avatar name={w.name} kind={w.kind} size={40} photo={w.avatarPhoto} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold">{w.name}</p>
                  <p className="text-[12px] text-muted">
                    {fmtTime(a.timeIn)} – {fmtTime(a.timeOut)} · {a.inScore != null ? `${a.inScore.toFixed(0)}% Face ID` : "Recorded"}
                  </p>
                </div>
                <StatusChip status={a.status} />
              </button>
            );
          })}
      </div>

      {proof && <VisionProofSheet worker={proof.worker} day={proof.day} supName={proof.supName} onClose={() => setProof(null)} />}
    </>
  );
}

export function VisionTracker() {
  const { vision, visionPeopleById, visionSupervisors } = useStore();
  const [date, setDate] = useState(todayKey());
  const [site, setSite] = useState("all");
  const [q, setQ] = useState("");
  const [proof, setProof] = useState<{ worker: VisionPerson; day: string; supName?: string } | null>(null);

  const scopedPeople = useMemo(
    () =>
      vision.people
        .filter((p) => (site === "all" ? true : site === "none" ? !p.supervisorId && p.kind !== "supervisor" : p.id === site || p.supervisorId === site))
        .filter((p) => `${p.name} ${p.role} ${p.employeeNo}`.toLowerCase().includes(q.toLowerCase())),
    [vision.people, site, q],
  );

  const weekDays = useMemo(() => buildRange(addDays(date, -6), date), [date]);
  const dayRecs = vision.attendance.filter((a) => a.date === date);
  const recMap = useMemo(() => new Map(dayRecs.map((a) => [a.workerId, a])), [dayRecs]);

  const onTimeCount = scopedPeople.filter((p) => recMap.get(p.id)?.status === "on-time").length;
  const lateCount = scopedPeople.filter((p) => recMap.get(p.id)?.status === "late").length;
  const absentCount = Math.max(0, scopedPeople.length - onTimeCount - lateCount);
  const pct = scopedPeople.length ? Math.round(((onTimeCount + lateCount) / scopedPeople.length) * 100) : 100;

  return (
    <>
      <PageTitle kicker="ARC-VISION · Biometric Field Audit" title="Site Attendance Tracker" showMobileLogo />

      <div className="grid gap-3 md:grid-cols-2">
        <Card className="p-4">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">7-Day Site Turnout</p>
          <div className="mt-3 flex h-24 items-end gap-2">
            {weekDays.map((d) => {
              const recs = vision.attendance.filter((a) => a.date === d);
              const on = recs.filter((r) => r.status === "on-time").length;
              const late = recs.filter((r) => r.status === "late").length;
              const maxH = Math.max(1, vision.people.length);
              const hOn = Math.round((on / maxH) * 100);
              const hLate = Math.round((late / maxH) * 100);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDate(d)}
                  className={cx("flex flex-1 flex-col items-center gap-1 rounded-xl p-1", d === date && "bg-gold/15 ring-1 ring-gold")}
                >
                  <div className="flex h-16 w-full flex-col justify-end overflow-hidden rounded-lg bg-fg/[0.06]">
                    <div className="w-full bg-clay" style={{ height: `${hLate}%` }} />
                    <div className="w-full bg-gold" style={{ height: `${hOn}%` }} />
                  </div>
                  <span className="font-mono text-[9px] text-muted">{fmtDate(d, { weekday: "narrow" })}</span>
                </button>
              );
            })}
          </div>
        </Card>

        <Card className="flex items-center gap-5 p-4">
          <Ring value={pct} size={88} stroke={8} label="turnout" />
          <div className="space-y-1.5 text-[12px]">
            <p className="font-mono text-[11px] font-semibold text-muted">{fmtDate(date, { weekday: "short", month: "short", day: "numeric" })}</p>
            <p className="font-medium text-gold-ink">{onTimeCount} on time</p>
            <p className="font-medium text-clay-ink">{lateCount} late</p>
            <p className="text-muted">{absentCount} absent / not clocked</p>
          </div>
        </Card>
      </div>

      <div className="mt-4 flex flex-wrap gap-2.5">
        <div className="relative flex min-w-[180px] flex-1 items-center rounded-2xl bg-surface px-3.5 ring-1 ring-line">
          <Search size={16} className="shrink-0 text-fg/40" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search personnel…" className="w-full bg-transparent px-3 py-2.5 text-[14px] text-fg focus:outline-none" />
        </div>
        <select value={site} onChange={(e) => setSite(e.target.value)} className="rounded-2xl border border-line bg-surface px-3 py-2.5 text-[12px] font-medium">
          <option value="all">All sites</option>
          {visionSupervisors.map((s) => (
            <option key={s.id} value={s.id}>
              {s.siteName}
            </option>
          ))}
        </select>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-2xl border border-line bg-surface px-3 py-2.5 font-mono text-[12px]" />
      </div>

      <div className="mt-4 space-y-2">
        {scopedPeople.map((p) => {
          const rec = recMap.get(p.id);
          const sup = p.supervisorId ? visionPeopleById.get(p.supervisorId) : p.kind === "supervisor" ? p : undefined;
          const st = liveStatus(p.id, vision.attendance, vision.overtime, date);
          const otRec = vision.overtime.find((o) => o.workerId === p.id && o.date === date && o.status === "approved");
          const hasOverride =
            rec?.captureMode === "manual-override" ||
            rec?.outCaptureMode === "manual-override" ||
            otRec?.startCaptureMode === "manual-override" ||
            otRec?.endCaptureMode === "manual-override";
          return (
            <button
              key={p.id}
              type="button"
              disabled={!rec}
              onClick={() => rec && setProof({ worker: p, day: date, supName: sup?.name })}
              className="flex w-full items-center gap-3 rounded-[22px] bg-surface p-3.5 text-left ring-1 ring-line transition hover:bg-fg/[0.03] disabled:opacity-70"
            >
              <Avatar name={p.name} kind={p.kind} size={42} photo={p.avatarPhoto} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate text-[14px] font-semibold">{p.name}</p>
                  {p.kind === "supervisor" && <KindTag kind="supervisor" />}
                  {hasOverride && (
                    <span className="rounded-full bg-clay/20 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wide text-clay-ink">
                      Manual Override
                    </span>
                  )}
                </div>
                <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
                  <span className={cx("h-2 w-2 rounded-full", LIVE_DOT[st.tone])} />
                  {rec ? `${fmtTime(rec.timeIn)} – ${fmtTime(rec.timeOut)}` : "Not in yet"} · {sup?.siteName || "Unassigned"}
                </p>
              </div>
              {rec ? <StatusChip status={rec.status} /> : <span className="text-[11px] text-muted">—</span>}
            </button>
          );
        })}
      </div>

      {proof && <VisionProofSheet worker={proof.worker} day={proof.day} supName={proof.supName} onClose={() => setProof(null)} />}
    </>
  );
}

export function VisionProofSheet({ worker, day, supName, onClose }: { worker: VisionPerson; day: string; supName?: string; onClose: () => void }) {
  const { vision } = useStore();
  const { t } = useLang();
  const rec = vision.attendance.find((a) => a.workerId === worker.id && a.date === day);
  const ot = vision.overtime.find((o) => o.workerId === worker.id && o.date === day && o.status === "approved");
  return (
    <Sheet title={t("Site Verification Proof", "Patunay ng Site Verification")} onClose={onClose} maxWidth="sm:max-w-lg">
      <div className="flex items-center gap-3">
        <Avatar name={worker.name} kind={worker.kind} size={46} photo={worker.avatarPhoto} />
        <div>
          <p className="text-[15px] font-semibold">{worker.name}</p>
          <p className="text-[12px] text-muted">
            {fmtDate(day, { weekday: "long", month: "short", day: "numeric" })} · {t("recorded by", "naitala ni")} {supName ?? t("supervisor", "supervisor")}
          </p>
        </div>
      </div>
      {rec && (
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <div>
            <ProofPhoto id={rec.inPhotoId} alt="Clock-in face" label={t("Time in", "Time in")} className="aspect-[3/4] rounded-2xl" />
            <p className="mt-1.5 text-[12px]">
              <span className="font-semibold">{fmtTime(rec.timeIn)}</span>
              <span className="text-muted">
                {rec.inScore != null ? ` · ${rec.inScore.toFixed(1)}%` : ""}
                {rec.livenessVerified ? " · 3D Live" : ""}
              </span>
            </p>
            {rec.captureMode === "manual-override" && (
              <div className="mt-1 space-y-0.5">
                <span className="inline-block rounded-full bg-clay/20 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wide text-clay-ink">
                  Manual Override
                </span>
                {rec.overrideReason && <p className="text-[11px] text-clay-ink">{rec.overrideReason}</p>}
              </div>
            )}
          </div>
          <div>
            <ProofPhoto id={rec.outPhotoId} alt="Clock-out face" label={t("Time out", "Time out")} className="aspect-[3/4] rounded-2xl" />
            <p className="mt-1.5 text-[12px]">
              <span className="font-semibold">{fmtTime(rec.timeOut)}</span>
              <span className="text-muted">{rec.outScore != null ? ` · ${rec.outScore.toFixed(1)}% match` : ""}</span>
            </p>
            {rec.outCaptureMode === "manual-override" && (
              <div className="mt-1 space-y-0.5">
                <span className="inline-block rounded-full bg-clay/20 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wide text-clay-ink">
                  Manual Override
                </span>
                {rec.outOverrideReason && <p className="text-[11px] text-clay-ink">{rec.outOverrideReason}</p>}
              </div>
            )}
          </div>
        </div>
      )}
      {ot && ot.startedAt != null && (
        <>
          <SectionTitle>{t("Overtime · before & after", "Overtime · bago at pagkatapos")}</SectionTitle>
          {(ot.startCaptureMode === "manual-override" || ot.endCaptureMode === "manual-override") && (
            <div className="mb-2 flex flex-wrap items-center gap-2 rounded-xl bg-clay/15 px-3 py-1.5 text-[11px] text-clay-ink">
              <span className="font-mono font-semibold uppercase">Manual Override</span>
              {ot.overrideReason && <span>· {ot.overrideReason}</span>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <ProofPhoto id={ot.beforePhotoId} alt="Before overtime" label={t("Before", "Bago")} className="aspect-[4/3] rounded-2xl" />
            <ProofPhoto id={ot.afterPhotoId} alt="After overtime" label={t("After", "Pagkatapos")} className="aspect-[4/3] rounded-2xl" />
          </div>
          <p className="mt-2 text-[12px] text-muted">
            {fmtTime(ot.startedAt)} – {ot.endedAt != null ? fmtTime(ot.endedAt) : t("in progress", "kasalukuyan")} · {ot.reason}
          </p>
        </>
      )}
    </Sheet>
  );
}

export function VisionRequests() {
  const { vision } = useStore();
  const [seg, setSeg] = useState<"overtime" | "cash-advance" | "loan">("overtime");
  const [onlyPending, setOnlyPending] = useState(true);
  const count = (k: typeof seg) =>
    k === "overtime"
      ? vision.overtime.filter((o) => o.status === "pending").length
      : vision.finance.filter((f) => f.kind === k && f.status === "pending").length;

  return (
    <>
      <PageTitle
        kicker="ARC-VISION · Field Approvals"
        title="Overtime, Advances & Loans"
        showMobileLogo
        action={
          <label className="flex items-center gap-2 rounded-full bg-surface px-3.5 py-2 text-[12px] font-medium text-fg/75 ring-1 ring-line">
            <input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} className="h-4 w-4 accent-[var(--gold)]" />
            Pending only
          </label>
        }
      />
      <Segmented
        value={seg}
        onChange={setSeg}
        options={[
          { value: "overtime", label: "Overtime", badge: count("overtime") || undefined },
          { value: "cash-advance", label: "Cash advance", badge: count("cash-advance") || undefined },
          { value: "loan", label: "Loans", badge: count("loan") || undefined },
        ]}
      />
      <div className="mt-4">
        {seg === "overtime" ? <VisionOvertimeRequests onlyPending={onlyPending} /> : <VisionFinanceRequests kind={seg} onlyPending={onlyPending} />}
      </div>
    </>
  );
}

function Decide({ path }: { path: string }) {
  const { call } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const act = async (status: "approved" | "declined") => {
    setBusy(true);
    setError("");
    try {
      await call(path, "PATCH", { status });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="w-full space-y-2">
      <ErrorNote>{error}</ErrorNote>
      <div className="flex gap-2">
        <PrimaryButton tone="absent" className="py-2.5 text-[13px]" disabled={busy} onClick={() => act("declined")}>
          <X size={15} /> Decline
        </PrimaryButton>
        <PrimaryButton tone="gold" className="py-2.5 text-[13px]" disabled={busy} onClick={() => act("approved")}>
          <Check size={15} /> Approve
        </PrimaryButton>
      </div>
    </div>
  );
}

export function VisionOvertimeRequests({ onlyPending }: { onlyPending: boolean }) {
  const { vision, visionPeopleById, settings } = useStore();
  const list = useMemo(
    () =>
      [...vision.overtime]
        .filter((o) => !onlyPending || o.status === "pending")
        .sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending") || b.date.localeCompare(a.date)),
    [vision.overtime, onlyPending],
  );
  if (!list.length) return <Empty icon={Timer}>{onlyPending ? "No overtime waiting for approval." : "No overtime filed yet."}</Empty>;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {list.map((o: VisionOvertime) => {
        const w = visionPeopleById.get(o.workerId);
        const sup = visionPeopleById.get(o.requestedBy);
        const hourly = w ? hourlyRateOf(w, settings.workDaysPerWeek) : 0;
        const planned = o.plannedEnd - o.plannedStart;
        const actual = overtimeMinutes(o);
        return (
          <div key={o.id}>
            <OvertimeCard
              o={o}
              worker={w}
              actions={
                <div className="w-full space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="text-muted">
                      Filed {fmtDate(o.filedAt)} by {sup?.name ?? "—"}
                      {sup?.siteName ? ` · ${sup.siteName}` : ""}
                    </span>
                    <span className="font-mono font-semibold text-gold-ink">
                      {fmtMoney(hourly, settings.currency)}/hr × {((o.endedAt != null ? actual : planned) / 60).toFixed(2)}h = {fmtMoney((hourly * (o.endedAt != null ? actual : planned)) / 60, settings.currency)}
                    </span>
                  </div>
                  {o.status === "pending" && <Decide path={`/api/vision/overtime/${o.id}`} />}
                </div>
              }
            />
          </div>
        );
      })}
    </div>
  );
}

export function VisionFinanceRequests({ kind, onlyPending }: { kind: "cash-advance" | "loan"; onlyPending: boolean }) {
  const { vision, visionPeopleById, settings } = useStore();
  const today = todayKey();
  const list = vision.finance
    .filter((f) => f.kind === kind && (!onlyPending || f.status === "pending"))
    .sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending") || b.filedAt.localeCompare(a.filedAt));
  if (!list.length) return <Empty icon={kind === "loan" ? HandCoins : Banknote}>{onlyPending ? "Nothing waiting for approval." : "No requests yet."}</Empty>;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {list.map((f: VisionFinanceRequest) => {
        const w = visionPeopleById.get(f.workerId);
        const sup = visionPeopleById.get(f.requestedBy);
        const sched = f.status === "declined" ? [] : deductionSchedule({ ...f, status: "approved", reviewedAt: f.status === "pending" ? today : f.reviewedAt });
        return (
          <Card key={f.id}>
            <div className="flex items-start gap-3">
              <Avatar name={w?.name ?? "?"} kind={w?.kind} size={42} photo={w?.avatarPhoto} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-[14px] font-semibold">{w?.name ?? "Unknown"}</p>
                  <ApprovalChip status={f.status} />
                </div>
                <p className="text-[12px] text-muted">
                  {w?.role} · filed {fmtDate(f.filedAt, { weekday: "short", month: "short", day: "numeric" })} by {sup?.name ?? "—"}
                </p>
                {f.note && <p className="mt-1 text-[13px]">“{f.note}”</p>}
              </div>
              <p className="font-mono text-[22px] font-semibold leading-none">{fmtMoney(f.amount, settings.currency, 0)}</p>
            </div>
            {sched.length > 0 && (
              <div className="mt-3 rounded-2xl bg-fg/[0.04] p-3">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-fg/55">
                  {f.status === "pending" ? "Payroll deduction if approved today" : "Payroll deduction"}
                </p>
                <div className={cx("mt-2 grid gap-1.5", sched.length > 1 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-1")}>
                  {sched.map((d) => (
                    <div key={d.installment} className={cx("rounded-xl p-2 text-center", d.due <= today && f.status === "approved" ? "bg-gold/20" : "bg-surface ring-1 ring-line")}>
                      <p className="font-mono text-[13px] font-semibold">{fmtMoney(d.amount, settings.currency, 0)}</p>
                      <p className="text-[10px] text-muted">Sat {fmtDate(d.due)}</p>
                    </div>
                  ))}
                </div>
                {kind === "loan" && f.status === "approved" && <p className="mt-2 text-[11px] text-muted">Balance {fmtMoney(loanBalance(f, today), settings.currency, 0)}</p>}
              </div>
            )}
            {f.status === "pending" && (
              <div className="mt-3">
                <Decide path={`/api/vision/finance/${f.id}`} />
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
