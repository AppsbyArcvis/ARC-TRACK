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
  summarizeCore,
  todayKey,
  type CoreRequestKind,
} from "../data";
import { translateCoreRole, translateRequestCategory, translateRequestKind, useLang } from "../i18n";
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
  const { lang, t } = useLang();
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
          subtitle: `${translateCoreRole(meCoreWorker.role, lang, true)} · ${meCoreWorker.employeeNo}`,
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
        <span className="sr-only">
          {t(
            `Workspace features unlock after clocking in at ${settings.stationCode}`,
            `Mabubuksan ang mga feature ng workspace pagkatapos mag-time in sa ${settings.stationCode}`,
          )}
        </span>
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
        <Stat label={t("Punctuality", "Kaagapan")} value={`${Math.round(summary.punctuality)}%`} sub={`${summary.onTime} ${t("on time", "nasa oras")}`} />
        <Stat label={t("Total hours", "Kabuuang oras")} value={fmtHours(totalLoggedMins)} sub={`${recs.length} ${t("days logged", "araw na naitala")}`} />
        {isOjt ? (
          <Stat
            label={t("OJT completion", "Antas ng OJT")}
            value={`${ojtPct}%`}
            sub={t(`of ${meCoreWorker.requiredHours || settings.ojtRequiredHours}h`, `sa ${meCoreWorker.requiredHours || settings.ojtRequiredHours} oras`)}
            tone="gold"
          />
        ) : (
          <Stat label={t("Station", "Estasyon")} value={settings.stationCode} sub={meCoreWorker.department} />
        )}
      </div>

      <SectionTitle>{t("Recent Shifts", "Mga Nakaraang Shift")}</SectionTitle>
      {recs.length === 0 ? (
        <Empty icon={Clock3}>{t("No attendance history yet.", "Wala pang tala ng pagpasok.")}</Empty>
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
  const { t } = useLang();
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
      <PageTitle kicker={meCoreWorker.school || t("OJT Program", "Programang OJT")} title={t("OJT Hours & Journals", "Mga Oras at Journal ng OJT")} showMobileLogo />

      <Card className="flex items-center gap-5 p-5">
        <Ring value={pct} size={96} stroke={9} label={t("complete", "tapos")} />
        <div>
          <p className="font-mono text-[26px] font-semibold leading-none">{fmtHours(loggedMins)}</p>
          <p className="mt-1.5 text-[12px] text-muted">
            {t(
              `of ${meCoreWorker.requiredHours || settings.ojtRequiredHours}h required (${fmtHours(Math.max(0, reqMins - loggedMins))} remaining)`,
              `sa ${meCoreWorker.requiredHours || settings.ojtRequiredHours} oras na kailangan (${fmtHours(Math.max(0, reqMins - loggedMins))} na natitira)`,
            )}
          </p>
        </div>
      </Card>

      <SectionTitle>{t("Log Today's Journal", "Itala ang Journal Ngayong Araw")}</SectionTitle>
      <Card className="space-y-3 p-4">
        <Field label={t("Shift summary", "Buod ng shift")}>
          <input value={summaryText} onChange={(e) => setSummaryText(e.target.value)} placeholder={t("Main accomplishment today", "Pangunahing natapos ngayon")} className={inputCls} />
        </Field>
        <Field label={t("Tasks completed", "Mga natapos na gawain")}>
          <textarea value={tasksText} onChange={(e) => setTasksText(e.target.value)} rows={2} placeholder={t("Key deliverables or skills practiced", "Mga pangunahing gawain o kasanayang ginawa")} className={inputCls} />
        </Field>
        <Field label={t("Blockers / questions (optional)", "Mga sagabal / tanong (opsyonal)")}>
          <input value={blockersText} onChange={(e) => setBlockersText(e.target.value)} placeholder={t("Anything needing mentor review", "Anumang kailangang suriin ng mentor")} className={inputCls} />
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
              setSaved(t("Journal entry saved.", "Na-save ang journal."));
            } catch (e) {
              setErr(e instanceof Error ? e.message : t("Could not save journal", "Hindi ma-save ang journal"));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? t("Saving…", "Sine-save…") : t("Save OJT Journal", "I-save ang OJT Journal")}
        </PrimaryButton>
      </Card>

      <SectionTitle>{t("Journal Entries", "Mga Naitalang Journal")}</SectionTitle>
      {journals.length === 0 ? (
        <Empty icon={BookOpen}>{t("No OJT journals logged yet.", "Wala pang naitalang OJT journal.")}</Empty>
      ) : (
        <div className="space-y-2.5">
          {journals.map((j) => (
            <Card key={j.id} className="p-4">
              <p className="font-mono text-[11px] font-semibold text-gold-ink">{fmtDate(j.date, { weekday: "short", month: "short", day: "numeric" })}</p>
              <p className="mt-1 text-[14px] font-semibold">{j.summary}</p>
              {j.tasks && <p className="mt-1 text-[13px] text-muted">{j.tasks}</p>}
              {j.blockers && <p className="mt-1 text-[12px] text-clay-ink">{t("Blocker:", "Sagabal:")} {j.blockers}</p>}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function WorkerRequestsTab() {
  const { meCoreWorker, core, call } = useStore();
  const { lang, t } = useLang();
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
      <PageTitle kicker={t("ARC-CORE · Attendance Notices", "ARC-CORE · Mga Abiso sa Pagpasok")} title={t("Requests & Leave", "Mga Request at Leave")} showMobileLogo />

      {credits.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-3">
          {credits.map((c) => (
            <Stat key={c.label} label={translateRequestCategory(c.label, lang)} value={c.total} sub={t("annual allocation", "taunang alokasyon")} />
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
              className={cx("rounded-xl py-2 text-[12px] font-semibold transition", kind === k ? "bg-surface shadow-sm" : "text-muted")}
            >
              {translateRequestKind(k, lang)}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label={t("Category", "Kategorya")}>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
              {REQUEST_CATEGORIES[kind].map((c) => (
                <option key={c} value={c}>
                  {translateRequestCategory(c, lang)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("From date", "Mula sa petsa")}>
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
          <Field label={t("To date", "Hanggang petsa")}>
            <input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} />
          </Field>
        )}

        <Field label={t("Reason", "Dahilan")}>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder={t("Brief explanation for review…", "Maikling paliwanag para sa pagsusuri…")} className={inputCls} />
        </Field>
        <ErrorNote>{err}</ErrorNote>
        {ok && (
          <p className="flex items-center gap-1.5 text-[12px] font-semibold text-gold-ink">
            <Check size={14} /> {t("Request submitted for approval.", "Naipadala na ang request para aprubahan.")}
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
              setErr(e instanceof Error ? e.message : t("Could not submit request", "Hindi maipadala ang request"));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? t("Submitting…", "Ipinapadala…") : t("Submit request", "Ipadala ang request")}
        </PrimaryButton>
      </Card>

      <SectionTitle>{t("My Requests", "Aking mga Request")}</SectionTitle>
      {mine.length === 0 ? (
        <Empty icon={CalendarClock}>{t("No requests submitted yet.", "Wala pang naipadalang request.")}</Empty>
      ) : (
        <div className="space-y-2">
          {mine.map((r) => (
            <Card key={r.id} className="p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[14px] font-semibold">
                  {translateRequestKind(r.kind, lang).toUpperCase()} · {translateRequestCategory(r.category, lang)}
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
  const { t } = useLang();
  const [enrolling, setEnrolling] = useState(false);

  if (!meCoreWorker) return null;
  const enrolled = hasEnrolledBiometrics(meCoreWorker);

  return (
    <>
      <PageTitle kicker={t("ARC-CORE · Account", "ARC-CORE · Account")} title={t("My Profile", "Aking Profile")} showMobileLogo />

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
            <Clock3 size={13} /> {t("Shift", "Shift")} {fmtTime(meCoreWorker.shiftStart)} – {fmtTime(meCoreWorker.shiftEnd)}
          </p>
          <p className="flex items-center gap-2">
            <ShieldCheck size={13} className={enrolled ? "text-gold-ink" : "text-clay-ink"} />
            {enrolled
              ? t(
                  `3D Face ID active (${meCoreWorker.faceDescriptors?.length ?? 1} samples)`,
                  `Aktibo ang 3D Face ID (${meCoreWorker.faceDescriptors?.length ?? 1} sample)`,
                )
              : t("3D Face ID not enrolled yet", "Hindi pa naka-enroll ang 3D Face ID")}
          </p>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <PrimaryButton tone="hero" className="flex-1" onClick={onShowBadge}>
            <QrCode size={16} /> {t("View ID Badge", "Tingnan ang ID Badge")}
          </PrimaryButton>
          {!enrolled && (
            <PrimaryButton tone="gold" className="flex-1" onClick={() => setEnrolling(true)}>
              <ScanFace size={16} /> {t("Enroll Face ID", "I-enroll ang Face ID")}
            </PrimaryButton>
          )}
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-fg/[0.06] py-3 text-[13px] font-semibold text-fg/80 hover:bg-fg/10"
        >
          <LogOut size={15} /> {t("Sign out to ARC-TRACK launcher", "Mag-sign out sa ARC-TRACK")}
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
