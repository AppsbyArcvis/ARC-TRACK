import { useMemo, useState } from "react";
import {
  BarChart3,
  BookOpen,
  CalendarClock,
  Check,
  Clock3,
  Home,
  LogOut,
  MapPin,
  QrCode,
  ScanFace,
  ShieldCheck,
  User,
} from "lucide-react";
import { BadgeModal } from "../BadgeModal";
import { FaceEnrollModal } from "../FaceEnrollModal";
import {
  addDays,
  coreWorkedMinutes,
  fmtDate,
  fmtHours,
  fmtTime,
  hasEnrolledBiometrics,
  LEAVE_CREDITS,
  REQUEST_CATEGORIES,
  ROLE_META,
  summarizeCore,
  todayKey,
  type CoreRequestKind,
} from "../data";
import { useLang } from "../i18n";
import { useStore } from "../store";
import {
  Avatar,
  Card,
  cx,
  Empty,
  ErrorNote,
  Field,
  inputCls,
  PageTitle,
  PrimaryButton,
  RequestChip,
  ResponsiveShell,
  Ring,
  RoleTag,
  SectionTitle,
  Stat,
  StatusChip,
  useNow,
  type NavItem,
} from "../ui";
import { CoreProofSheet } from "./CoreCeoViews";
import { CoreClockFlow } from "./CoreClockFlow";
import { CoreReports } from "./CoreReports";

type Tab = "home" | "progress" | "requests" | "reports" | "profile";

export function WorkerApp() {
  const { meCoreWorker, core, settings, signOut } = useStore();
  const { t } = useLang();
  const [tab, setTab] = useState<Tab>("home");
  const [clockMode, setClockMode] = useState<"in" | "out" | null>(null);
  const [badgeOpen, setBadgeOpen] = useState(false);

  const today = todayKey();
  const meRec = meCoreWorker ? core.attendance.find((a) => a.workerId === meCoreWorker.id && a.date === today) : undefined;
  const isClockedIn = Boolean(meRec);

  if (!meCoreWorker) return null;

  const isOjt = meCoreWorker.role === "ojt";
  const allNav: NavItem<Tab>[] = [
    { key: "home", label: t("Home", "Tahanan"), icon: Home },
    ...(isClockedIn
      ? [
          ...(isOjt ? [{ key: "progress" as const, label: t("OJT Log", "OJT Log"), icon: BookOpen }] : []),
          { key: "requests" as const, label: t("Requests", "Mga Request"), icon: CalendarClock },
          { key: "reports" as const, label: t("Reports", "Mga Ulat"), icon: BarChart3 },
        ]
      : []),
    { key: "profile", label: t("Profile", "Profile"), icon: User },
  ];

  const activeTab: Tab = allNav.some((n) => n.key === tab) ? tab : "home";

  return (
    <>
      <ResponsiveShell
        appName="ARC-CORE"
        companyName={settings.companyName}
        user={{
          name: meCoreWorker.name,
          subtitle: `${ROLE_META[meCoreWorker.role].short} · ${meCoreWorker.employeeNo}`,
          role: meCoreWorker.role,
          photo: meCoreWorker.avatarPhoto,
        }}
        navItems={allNav}
        activeKey={activeTab}
        onSelect={setTab}
        showNav
        onSignOut={() => signOut()}
      >
        {activeTab === "home" && (
          <WorkerHome
            onClock={(m) => setClockMode(m)}
            onShowBadge={() => setBadgeOpen(true)}
          />
        )}
        {activeTab === "progress" && isOjt && <OjtProgressTab />}
        {activeTab === "requests" && <WorkerRequestsTab />}
        {activeTab === "reports" && <CoreReports worker={meCoreWorker} />}
        {activeTab === "profile" && (
          <WorkerProfileTab
            onShowBadge={() => setBadgeOpen(true)}
            onSignOut={() => signOut()}
          />
        )}
      </ResponsiveShell>

      {clockMode && (
        <CoreClockFlow
          initialMode={clockMode}
          presetWorker={meCoreWorker}
          lockToWorker
          isSelfPortal
          onClose={() => setClockMode(null)}
        />
      )}

      {badgeOpen && <BadgeModal subject={{ division: "core", worker: meCoreWorker }} onClose={() => setBadgeOpen(false)} />}
      {!isClockedIn && (
        <span className="sr-only">Workspace features unlock after clocking in at {settings.stationCode}</span>
      )}
    </>
  );
}

function WorkerHome({
  onClock,
  onShowBadge,
}: {
  onClock: (m: "in" | "out") => void;
  onShowBadge: () => void;
}) {
  const { meCoreWorker, core, settings } = useStore();
  const { t } = useLang();
  const today = todayKey();
  const now = useNow(30000);
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const [inspectIdx, setInspectIdx] = useState<number | null>(null);

  if (!meCoreWorker) return null;
  const recs = core.attendance.filter((a) => a.workerId === meCoreWorker.id).sort((a, b) => b.date.localeCompare(a.date));
  const todayRec = recs.find((a) => a.date === today);
  const workedToday = todayRec ? coreWorkedMinutes(todayRec, todayRec.timeOut == null ? nowMins : undefined) : 0;
  const summary = summarizeCore(recs);
  const isOjt = meCoreWorker.role === "ojt";
  const totalLoggedMins = recs.reduce((acc, r) => acc + coreWorkedMinutes(r, r.date === today && r.timeOut == null ? nowMins : undefined), 0);
  const targetMins = (meCoreWorker.requiredHours || settings.ojtRequiredHours) * 60;
  const ojtPct = targetMins ? Math.min(100, Math.round((totalLoggedMins / targetMins) * 100)) : 0;

  return (
    <>
      <PageTitle
        kicker={t("ARC-CORE · Personal Workspace", "ARC-CORE · Personal na Workspace")}
        title={`${t("Welcome,", "Maligayang pagdating,")} ${meCoreWorker.name.split(" ")[0]}`}
        showMobileLogo
        action={
          <button
            type="button"
            onClick={onShowBadge}
            className="flex items-center gap-1.5 rounded-full bg-surface px-3.5 py-2 text-[12px] font-medium ring-1 ring-line"
          >
            <QrCode size={14} /> {t("My badge", "Aking badge")}
          </button>
        }
      />

      <Card dark className="border-0 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-gold">
              {todayRec
                ? todayRec.timeOut != null
                  ? t("Shift complete", "Tapos na ang shift")
                  : t("Active shift", "Kasalukuyang shift")
                : t("Not clocked in", "Hindi pa naka-time in")}
            </p>
            <p className="mt-1 font-mono text-[38px] font-semibold leading-none tracking-tight">
              {todayRec ? (todayRec.timeIn != null ? fmtTime(todayRec.timeIn) : t("On leave", "Naka-leave")) : fmtTime(meCoreWorker.shiftStart)}
            </p>
            <p className="mt-2 text-[12px] text-on-hero/72">
              {todayRec
                ? todayRec.timeOut != null
                  ? `${t("Clocked out", "Nag-time out")} ${fmtTime(todayRec.timeOut)} · ${fmtHours(workedToday)}`
                  : `${fmtHours(workedToday)} ${t("worked today · shift until", "ngayong araw · shift hanggang")} ${fmtTime(meCoreWorker.shiftEnd)}`
                : `${t("Scheduled shift", "Oras ng shift")} ${fmtTime(meCoreWorker.shiftStart)} – ${fmtTime(meCoreWorker.shiftEnd)}`}
            </p>
          </div>

          {!todayRec ? (
            <button
              type="button"
              onClick={() => onClock("in")}
              className="rounded-full bg-gold px-5 py-3 text-[13px] font-semibold text-on-accent transition hover:brightness-105"
            >
              {t("Clock in now", "Mag-time in ngayon")}
            </button>
          ) : todayRec.timeOut == null ? (
            <button
              type="button"
              onClick={() => onClock("out")}
              className="rounded-full bg-gold px-5 py-3 text-[13px] font-semibold text-on-accent transition hover:brightness-105"
            >
              {t("Clock out", "Mag-time out")}
            </button>
          ) : (
            <span className="rounded-full bg-gold/20 px-3.5 py-1.5 font-mono text-[11px] font-semibold text-gold">
              {t("Done for today", "Tapos na ngayon")}
            </span>
          )}
        </div>
      </Card>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Punctuality" value={`${Math.round(summary.punctuality)}%`} sub={`${summary.onTime} on time`} />
        <Stat label="Total hours" value={fmtHours(totalLoggedMins)} sub={`${recs.length} days logged`} />
        {isOjt ? (
          <Stat label="OJT completion" value={`${ojtPct}%`} sub={`of ${meCoreWorker.requiredHours || settings.ojtRequiredHours}h`} tone="gold" />
        ) : (
          <Stat label="Station" value={settings.stationCode} sub={meCoreWorker.department} />
        )}
      </div>

      <SectionTitle>Recent Shifts</SectionTitle>
      {recs.length === 0 ? (
        <Empty icon={Clock3}>No attendance history yet.</Empty>
      ) : (
        <div className="space-y-2">
          {recs.slice(0, 10).map((r, idx) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setInspectIdx(idx)}
              className="flex w-full items-center justify-between rounded-[22px] bg-surface p-3.5 text-left ring-1 ring-line transition hover:bg-fg/[0.03]"
            >
              <div>
                <p className="text-[14px] font-semibold">{fmtDate(r.date, { weekday: "short", month: "short", day: "numeric" })}</p>
                <p className="font-mono text-[12px] text-muted">
                  {fmtTime(r.timeIn)} – {fmtTime(r.timeOut)} · {fmtHours(coreWorkedMinutes(r, r.date === today && r.timeOut == null ? nowMins : undefined))}
                </p>
              </div>
              <StatusChip status={r.status} />
            </button>
          ))}
        </div>
      )}

      {inspectIdx != null && recs[inspectIdx] && (
        <CoreProofSheet rec={recs[inspectIdx]} worker={meCoreWorker} onClose={() => setInspectIdx(null)} />
      )}
    </>
  );
}

function OjtProgressTab() {
  const { meCoreWorker, core, settings, call } = useStore();
  const today = todayKey();
  const now = useNow(30000);
  const nowMins = now.getHours() * 60 + now.getMinutes();

  const [summaryText, setSummaryText] = useState("");
  const [tasksText, setTasksText] = useState("");
  const [blockersText, setBlockersText] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  const [err, setErr] = useState("");

  if (!meCoreWorker) return null;
  const recs = core.attendance.filter((a) => a.workerId === meCoreWorker.id);
  const loggedMins = recs.reduce((acc, r) => acc + coreWorkedMinutes(r, r.date === today && r.timeOut == null ? nowMins : undefined), 0);
  const reqMins = (meCoreWorker.requiredHours || settings.ojtRequiredHours) * 60;
  const pct = reqMins ? Math.min(100, Math.round((loggedMins / reqMins) * 100)) : 0;
  const journals = core.journals.filter((j) => j.workerId === meCoreWorker.id).sort((a, b) => b.date.localeCompare(a.date));

  return (
    <>
      <PageTitle kicker={meCoreWorker.school || "OJT Program"} title="OJT Hours & Journals" showMobileLogo />

      <Card className="flex items-center gap-5 p-5">
        <Ring value={pct} size={96} stroke={9} label="complete" />
        <div>
          <p className="font-mono text-[26px] font-semibold leading-none">{fmtHours(loggedMins)}</p>
          <p className="mt-1.5 text-[12px] text-muted">
            of {meCoreWorker.requiredHours || settings.ojtRequiredHours}h required ({fmtHours(Math.max(0, reqMins - loggedMins))} remaining)
          </p>
        </div>
      </Card>

      <SectionTitle>Log Today&apos;s Journal</SectionTitle>
      <Card className="space-y-3 p-4">
        <Field label="Shift summary">
          <input value={summaryText} onChange={(e) => setSummaryText(e.target.value)} placeholder="Main accomplishment today" className={inputCls} />
        </Field>
        <Field label="Tasks completed">
          <textarea value={tasksText} onChange={(e) => setTasksText(e.target.value)} rows={2} placeholder="Key deliverables or skills practiced" className={inputCls} />
        </Field>
        <Field label="Blockers / questions (optional)">
          <input value={blockersText} onChange={(e) => setBlockersText(e.target.value)} placeholder="Anything needing mentor review" className={inputCls} />
        </Field>
        <ErrorNote>{err}</ErrorNote>
        {saved && <p className="text-[12px] font-medium text-gold-ink">{saved}</p>}
        <PrimaryButton
          tone="gold"
          disabled={busy || summaryText.trim().length < 3 || tasksText.trim().length < 2}
          onClick={async () => {
            setBusy(true);
            setSaved("");
            setErr("");
            try {
              await call("/api/core/journals", "POST", {
                workerId: meCoreWorker.id,
                date: today,
                summary: summaryText.trim(),
                tasks: tasksText.trim(),
                blockers: blockersText.trim() || undefined,
              });
              setSummaryText("");
              setTasksText("");
              setBlockersText("");
              setSaved("Journal entry saved.");
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Could not save journal");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Saving…" : "Save OJT Journal"}
        </PrimaryButton>
      </Card>

      <SectionTitle>Journal Entries</SectionTitle>
      {journals.length === 0 ? (
        <Empty icon={BookOpen}>No OJT journals logged yet.</Empty>
      ) : (
        <div className="space-y-2.5">
          {journals.map((j) => (
            <Card key={j.id} className="p-4">
              <p className="font-mono text-[11px] font-semibold text-gold-ink">{fmtDate(j.date, { weekday: "short", month: "short", day: "numeric" })}</p>
              <p className="mt-1 text-[14px] font-semibold">{j.summary}</p>
              {j.tasks && <p className="mt-1 text-[13px] text-muted">{j.tasks}</p>}
              {j.blockers && <p className="mt-1 text-[12px] text-clay-ink">Blocker: {j.blockers}</p>}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function WorkerRequestsTab() {
  const { meCoreWorker, core, call } = useStore();
  const today = todayKey();
  const [kind, setKind] = useState<CoreRequestKind>("leave");
  const [category, setCategory] = useState(REQUEST_CATEGORIES.leave[0]);
  const [from, setFrom] = useState(addDays(today, 1));
  const [to, setTo] = useState(addDays(today, 1));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState(false);

  if (!meCoreWorker) return null;
  const mine = useMemo(
    () => core.requests.filter((r) => r.workerId === meCoreWorker.id).sort((a, b) => b.filedAt.localeCompare(a.filedAt)),
    [core.requests, meCoreWorker.id],
  );
  const credits = LEAVE_CREDITS[meCoreWorker.role] ?? [];

  return (
    <>
      <PageTitle kicker="ARC-CORE · Attendance Notices" title="Requests & Leave" showMobileLogo />

      {credits.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-3">
          {credits.map((c) => (
            <Stat key={c.label} label={c.label} value={c.total} sub="annual allocation" />
          ))}
        </div>
      )}

      <Card className="space-y-3 p-4">
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-fg/[0.05] p-1">
          {(["leave", "late", "absence"] as CoreRequestKind[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setKind(k);
                setCategory(REQUEST_CATEGORIES[k][0]);
                setOk(false);
              }}
              className={cx("rounded-xl py-2 text-[12px] font-semibold capitalize transition", kind === k ? "bg-surface shadow-sm" : "text-muted")}
            >
              {k}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
              {REQUEST_CATEGORIES[kind].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          <Field label="From date">
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                if (to < e.target.value) setTo(e.target.value);
              }}
              className={inputCls}
            />
          </Field>
        </div>

        {kind === "leave" && (
          <Field label="To date">
            <input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} />
          </Field>
        )}

        <Field label="Reason">
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Brief explanation for review…" className={inputCls} />
        </Field>
        <ErrorNote>{err}</ErrorNote>
        {ok && (
          <p className="flex items-center gap-1.5 text-[12px] font-semibold text-gold-ink">
            <Check size={14} /> Request submitted for approval.
          </p>
        )}
        <PrimaryButton
          tone="gold"
          disabled={busy || reason.trim().length < 3}
          onClick={async () => {
            setBusy(true);
            setErr("");
            setOk(false);
            try {
              await call("/api/core/requests", "POST", {
                workerId: meCoreWorker.id,
                kind,
                category,
                from,
                to: kind === "leave" ? to : from,
                reason: reason.trim(),
              });
              setReason("");
              setOk(true);
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Could not submit request");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Submitting…" : "Submit request"}
        </PrimaryButton>
      </Card>

      <SectionTitle>My Requests</SectionTitle>
      {mine.length === 0 ? (
        <Empty icon={CalendarClock}>No requests submitted yet.</Empty>
      ) : (
        <div className="space-y-2">
          {mine.map((r) => (
            <Card key={r.id} className="p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[14px] font-semibold">
                  {r.kind.toUpperCase()} · {r.category}
                </p>
                <RequestChip status={r.status} />
              </div>
              <p className="mt-0.5 text-[12px] text-muted">
                {fmtDate(r.from)}
                {r.to !== r.from ? ` → ${fmtDate(r.to)}` : ""}
              </p>
              <p className="mt-1 text-[13px]">{r.reason}</p>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function WorkerProfileTab({ onShowBadge, onSignOut }: { onShowBadge: () => void; onSignOut: () => void }) {
  const { meCoreWorker, settings, call } = useStore();
  const [enrolling, setEnrolling] = useState(false);

  if (!meCoreWorker) return null;
  const enrolled = hasEnrolledBiometrics(meCoreWorker);

  return (
    <>
      <PageTitle kicker="ARC-CORE · Account" title="My Profile" showMobileLogo />

      <Card className="p-5">
        <div className="flex items-center gap-3.5">
          <Avatar name={meCoreWorker.name} role={meCoreWorker.role} size={60} photo={meCoreWorker.avatarPhoto} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-[19px] font-semibold">{meCoreWorker.name}</p>
              <RoleTag role={meCoreWorker.role} />
            </div>
            <p className="text-[13px] text-muted">
              {meCoreWorker.position} · {meCoreWorker.department}
            </p>
            <p className="mt-0.5 font-mono text-[12px] text-muted">{meCoreWorker.employeeNo}</p>
          </div>
        </div>

        <div className="mt-4 space-y-2 rounded-2xl bg-fg/[0.04] p-3.5 text-[12px] text-muted">
          <p className="flex items-center gap-2">
            <MapPin size={13} /> {settings.officeAddress}
          </p>
          <p className="flex items-center gap-2">
            <Clock3 size={13} /> Shift {fmtTime(meCoreWorker.shiftStart)} – {fmtTime(meCoreWorker.shiftEnd)}
          </p>
          <p className="flex items-center gap-2">
            <ShieldCheck size={13} className={enrolled ? "text-gold-ink" : "text-clay-ink"} />
            {enrolled ? `3D Face ID active (${meCoreWorker.faceDescriptors?.length ?? 1} samples)` : "3D Face ID not enrolled yet"}
          </p>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <PrimaryButton tone="hero" className="flex-1" onClick={onShowBadge}>
            <QrCode size={16} /> View ID Badge
          </PrimaryButton>
          {!enrolled && (
            <PrimaryButton tone="gold" className="flex-1" onClick={() => setEnrolling(true)}>
              <ScanFace size={16} /> Enroll Face ID
            </PrimaryButton>
          )}
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-fg/[0.06] py-3 text-[13px] font-semibold text-fg/80 hover:bg-fg/10"
        >
          <LogOut size={15} /> Sign out to ARC-TRACK launcher
        </button>
      </Card>

      {enrolling && (
        <FaceEnrollModal
          personName={meCoreWorker.name}
          hasExisting={enrolled}
          onSave={async ({ descriptor, descriptors, photo, livenessProof }) => {
            await call(`/api/core/workers/${meCoreWorker.id}/enroll-face`, "POST", {
              descriptor,
              descriptors,
              photo,
              livenessProof,
            });
          }}
          onClose={() => setEnrolling(false)}
        />
      )}
    </>
  );
}
