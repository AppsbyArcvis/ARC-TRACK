import { useMemo, useState } from "react";
import {
  BookOpen,
  CalendarClock,
  Check,
  ChevronRight,
  Clock3,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  QrCode,
  ScanFace,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { BadgeModal } from "../BadgeModal";
import { FaceEnrollModal } from "../FaceEnrollModal";
import {
  ceoAsCoreWorker,
  CORE_ROLES,
  coreLiveState,
  coreWorkedMinutes,
  fmtDate,
  fmtHours,
  fmtTime,
  fromHHMM,
  hasEnrolledBiometrics,
  ROLE_META,
  summarizeCore,
  todayKey,
  toHHMM,
  type CoreAttendance,
  type CoreRequest,
  type CoreRole,
  type CoreWorker,
} from "../data";
import { translateCoreRole, translateLiveStatus, translateRequestCategory, translateRequestKind, useLang } from "../i18n";
import { usePhoto, useStore } from "../store";
import {
  Avatar,
  Card,
  cx,
  Empty,
  Field,
  inputCls,
  PageTitle,
  PrimaryButton,
  ProofPhoto,
  RequestChip,
  Ring,
  RoleTag,
  SectionTitle,
  Sheet,
  Stat,
  StatusChip,
  useNow,
} from "../ui";
import { CoreClockFlow } from "./CoreClockFlow";

export function CoreOverview({
  onNavigate,
}: {
  onNavigate: (tab: "workers" | "tracking" | "requests" | "reports") => void;
}) {
  const { core, ceo, settings } = useStore();
  const { t } = useLang();
  const today = todayKey();
  const now = useNow(30000);
  const nowMins = now.getHours() * 60 + now.getMinutes();

  const ceoWorker = useMemo(() => (ceo ? ceoAsCoreWorker(ceo) : null), [ceo]);
  const ceoRec = ceoWorker ? core.attendance.find((a) => a.workerId === ceoWorker.id && a.date === today) : undefined;
  const ceoPhoto = usePhoto(ceoRec?.facePhotoId || ceoRec?.facePhoto);

  const [ceoClockAction, setCeoClockAction] = useState<"in" | "out" | null>(null);
  const [inspectRec, setInspectRec] = useState<{ rec: CoreAttendance; worker: CoreWorker } | null>(null);

  const workers = core.workers;
  const todayRecs = core.attendance.filter((a) => a.date === today);
  const recByWorker = useMemo(() => new Map(todayRecs.map((r) => [r.workerId, r])), [todayRecs]);

  const stats = useMemo(() => {
    let onTime = 0, late = 0, leave = 0, out = 0, notIn = 0;
    for (const w of workers) {
      const r = recByWorker.get(w.id);
      if (!r) notIn += 1;
      else if (r.status === "leave") leave += 1;
      else if (r.timeOut != null) out += 1;
      else if (r.status === "late") late += 1;
      else if (r.status === "on-time") onTime += 1;
      else notIn += 1;
    }
    const present = onTime + late + out;
    const pct = workers.length ? Math.round((present / workers.length) * 100) : 100;
    return { onTime, late, leave, out, notIn, present, pct };
  }, [workers, recByWorker]);

  const pendingReqs = core.requests.filter((r) => r.status === "pending");

  return (
    <>
      <PageTitle kicker={`ARC-CORE · ${settings.companyName}`} title={t("Office & OJT Overview", "Buod ng Opisina at OJT")} showMobileLogo />

      {ceoWorker && (
        <Card dark className="mb-4 flex flex-wrap items-center justify-between gap-4 border-0 p-5">
          <div className="flex min-w-0 items-center gap-3.5">
            <Avatar name={ceoWorker.name} role="executive" size={50} photo={ceoPhoto || ceoWorker.avatarPhoto} />
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-gold">
                {t("Executive Office Shift", "Shift sa Opisina ng CEO")}
              </p>
              <p className="truncate text-[17px] font-semibold">{ceoWorker.name}</p>
              <p className="text-[12px] text-on-hero/70">
                {ceoRec
                  ? ceoRec.timeOut != null
                    ? `${t("Shift completed", "Tapos na ang shift")} · ${fmtTime(ceoRec.timeIn)} – ${fmtTime(ceoRec.timeOut)}`
                    : `${t("Clocked in at", "Nag-time in noong")} ${fmtTime(ceoRec.timeIn)} · ${fmtHours(coreWorkedMinutes(ceoRec, nowMins))} ${t("active", "aktibo")}`
                  : t("Not clocked in yet today", "Hindi pa naka-time in ngayon")}
              </p>
            </div>
          </div>
          {!ceoRec ? (
            <button
              type="button"
              onClick={() => setCeoClockAction("in")}
              className="rounded-full bg-gold px-4 py-2.5 text-[13px] font-semibold text-on-accent transition hover:brightness-105"
            >
              {t("Clock in as CEO", "Mag-time in bilang CEO")}
            </button>
          ) : ceoRec.timeOut == null ? (
            <button
              type="button"
              onClick={() => setCeoClockAction("out")}
              className="rounded-full bg-on-hero/15 px-4 py-2.5 text-[13px] font-semibold text-on-hero transition hover:bg-on-hero/25"
            >
              {t("Clock out", "Mag-time out")}
            </button>
          ) : (
            <span className="rounded-full bg-gold/20 px-3 py-1.5 font-mono text-[11px] font-semibold text-gold">
              {t("Shift Done", "Tapos na")}
            </span>
          )}
        </Card>
      )}

      <div className="grid gap-3 md:grid-cols-[1.2fr_1fr]">
        <Card className="flex items-center gap-5 p-5">
          <Ring value={stats.pct} size={96} stroke={9} label={t("present", "pumasok")} />
          <div className="grid flex-1 grid-cols-2 gap-x-4 gap-y-2.5 text-[12px]">
            <div>
              <p className="text-muted">{t("On time now", "Nasa oras ngayon")}</p>
              <p className="font-mono text-[20px] font-semibold text-gold-ink">{stats.onTime}</p>
            </div>
            <div>
              <p className="text-muted">{t("Late now", "Huli / Late ngayon")}</p>
              <p className="font-mono text-[20px] font-semibold text-clay-ink">{stats.late}</p>
            </div>
            <div>
              <p className="text-muted">{t("Clocked out", "Naka-time out")}</p>
              <p className="font-mono text-[20px] font-semibold text-mauve-ink">{stats.out}</p>
            </div>
            <div>
              <p className="text-muted">{t("Not in / leave", "Wala pa / leave")}</p>
              <p className="font-mono text-[20px] font-semibold">{stats.notIn + stats.leave}</p>
            </div>
          </div>
        </Card>

        <div className="grid grid-cols-2 gap-3">
          <Stat label={t("Office roster", "Tauhan sa opisina")} value={workers.length} sub={`${workers.filter((w) => w.role === "ojt").length} ${t("OJT trainees", "OJT trainee")}`} />
          <Stat
            label={t("Pending requests", "Nakabinbing request")}
            value={pendingReqs.length}
            sub={t("Leave, late & absence", "Leave, late at pagliban")}
            tone={pendingReqs.length > 0 ? "clay" : "gold"}
          />
          <button
            type="button"
            onClick={() => onNavigate("workers")}
            className="flex items-center justify-between rounded-[22px] bg-surface px-4 py-3 text-left ring-1 ring-line transition hover:bg-fg/[0.03]"
          >
            <span className="text-[13px] font-semibold">{t("Directory", "Direktoryo")}</span>
            <ChevronRight size={16} className="text-fg/40" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate("reports")}
            className="flex items-center justify-between rounded-[22px] bg-surface px-4 py-3 text-left ring-1 ring-line transition hover:bg-fg/[0.03]"
          >
            <span className="text-[13px] font-semibold">{t("Reports", "Mga Ulat")}</span>
            <ChevronRight size={16} className="text-fg/40" />
          </button>
        </div>
      </div>

      <SectionTitle
        action={
          <button type="button" onClick={() => onNavigate("tracking")} className="text-[12px] font-semibold text-gold-ink">
            {t("Full tracker", "Buong talaan")} ›
          </button>
        }
      >
        {t("Today's Verified Check-ins", "Mga Check-in Ngayon")}
      </SectionTitle>
      {todayRecs.length === 0 ? (
        <Empty icon={UserCheck}>{t("No office clock-ins recorded today yet.", "Wala pang nag-time in sa opisina ngayong araw.")}</Empty>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {todayRecs
            .filter((r) => r.timeIn != null)
            .slice(0, 6)
            .map((r) => {
              const w = workers.find((x) => x.id === r.workerId) ?? (ceoWorker?.id === r.workerId ? ceoWorker : undefined);
              if (!w) return null;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setInspectRec({ rec: r, worker: w })}
                  className="flex items-center gap-3 rounded-[22px] bg-surface p-3.5 text-left ring-1 ring-line transition hover:bg-fg/[0.03]"
                >
                  <Avatar name={w.name} role={w.role} size={42} photo={w.avatarPhoto} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-semibold">{w.name}</p>
                    <p className="truncate text-[12px] text-muted">
                      {fmtTime(r.timeIn)} {r.timeOut != null ? `– ${fmtTime(r.timeOut)}` : `· ${t("active", "aktibo")}`}
                      {r.faceScore != null ? ` · ${r.faceScore.toFixed(0)}% Face ID` : ""}
                    </p>
                  </div>
                  <StatusChip status={r.status} />
                </button>
              );
            })}
        </div>
      )}

      {ceoClockAction && ceoWorker && (
        <CoreClockFlow
          initialMode={ceoClockAction}
          presetWorker={ceoWorker}
          lockToWorker
          isSelfPortal
          onClose={() => setCeoClockAction(null)}
        />
      )}

      {inspectRec && (
        <CoreProofSheet rec={inspectRec.rec} worker={inspectRec.worker} onClose={() => setInspectRec(null)} />
      )}
    </>
  );
}

export function CoreWorkersTab() {
  const { core } = useStore();
  const { lang, t } = useLang();
  const [q, setQ] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | CoreRole>("all");
  const [detail, setDetail] = useState<CoreWorker | null>(null);
  const [editing, setEditing] = useState<CoreWorker | "new" | null>(null);
  const [badgeWorker, setBadgeWorker] = useState<CoreWorker | null>(null);

  const list = useMemo(
    () =>
      core.workers
        .filter((w) => roleFilter === "all" || w.role === roleFilter)
        .filter((w) => `${w.name} ${w.position} ${w.department} ${w.employeeNo}`.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [core.workers, roleFilter, q],
  );

  return (
    <>
      <PageTitle
        kicker={`ARC-CORE · ${core.workers.length} ${t("personnel", "tauhan")}`}
        title={t("Office & OJT Directory", "Direktoryo ng Opisina at OJT")}
        showMobileLogo
        action={
          <button
            type="button"
            onClick={() => setEditing("new")}
            className="flex items-center gap-1.5 rounded-full bg-gold px-4 py-2.5 text-[13px] font-semibold text-on-accent shadow-sm transition hover:brightness-105"
          >
            <Plus size={16} /> {t("Add worker", "Magdagdag ng tauhan")}
          </button>
        }
      />

      <div className="relative flex items-center rounded-2xl bg-surface px-3.5 ring-1 ring-line focus-within:ring-2 focus-within:ring-gold">
        <Search size={16} className="shrink-0 text-fg/40" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("Search name, role, department or ID…", "Maghanap ng pangalan, posisyon, departamento o ID…")}
          className="w-full bg-transparent px-3 py-3 text-[14px] text-fg placeholder:text-fg/45 focus:outline-none"
        />
      </div>

      <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setRoleFilter("all")}
          className={cx("shrink-0 rounded-full px-3.5 py-1.5 text-[12px] font-semibold", roleFilter === "all" ? "bg-hero text-on-hero" : "bg-surface text-muted ring-1 ring-line")}
        >
          {t("All", "Lahat")} ({core.workers.length})
        </button>
        {CORE_ROLES.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRoleFilter(r)}
            className={cx("shrink-0 rounded-full px-3.5 py-1.5 text-[12px] font-semibold", roleFilter === r ? "bg-hero text-on-hero" : "bg-surface text-muted ring-1 ring-line")}
          >
            {translateCoreRole(r, lang, true)} ({core.workers.filter((w) => w.role === r).length})
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {list.map((w) => {
          const enrolled = hasEnrolledBiometrics(w);
          const todayRec = core.attendance.find((a) => a.workerId === w.id && a.date === todayKey());
          const st = coreLiveState(todayRec);
          return (
            <Card key={w.id} className="flex items-center gap-3 p-4">
              <button type="button" onClick={() => setDetail(w)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <Avatar name={w.name} role={w.role} size={46} photo={w.avatarPhoto} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-[14px] font-semibold">{w.name}</p>
                    <RoleTag role={w.role} />
                  </div>
                  <p className="truncate text-[12px] text-muted">
                    {w.position} · <span className="font-mono">{w.employeeNo}</span>
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                    <span className="inline-flex items-center gap-1">
                      <span className={cx("h-2 w-2 rounded-full", st.dot)} /> {translateLiveStatus(st.label, lang)}
                    </span>
                    <span className={enrolled ? "text-gold-ink" : "text-clay-ink"}>
                      {enrolled ? "3D Face ID" : t("Needs Face ID", "Kailangan ng Face ID")}
                    </span>
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setBadgeWorker(w)}
                aria-label={t("QR badge", "QR badge")}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-fg/[0.06] text-fg/75 hover:bg-fg/10"
              >
                <QrCode size={16} />
              </button>
            </Card>
          );
        })}
      </div>
      {list.length === 0 && <Empty icon={Users}>{t("No matching ARC-CORE personnel.", "Walang tumugmang tauhan sa ARC-CORE.")}</Empty>}

      {detail && (
        <CoreWorkerDetail
          worker={detail}
          onClose={() => setDetail(null)}
          onEdit={() => {
            const cur = detail;
            setDetail(null);
            setEditing(cur);
          }}
          onBadge={() => {
            const cur = detail;
            setDetail(null);
            setBadgeWorker(cur);
          }}
        />
      )}

      {editing && (
        <CoreWorkerForm
          initial={editing === "new" ? undefined : editing}
          onCreated={(w) => setBadgeWorker(w)}
          onClose={() => setEditing(null)}
        />
      )}

      {badgeWorker && <BadgeModal subject={{ division: "core", worker: badgeWorker }} canReissue onClose={() => setBadgeWorker(null)} />}
    </>
  );
}

function CoreWorkerDetail({
  worker,
  onClose,
  onEdit,
  onBadge,
}: {
  worker: CoreWorker;
  onClose: () => void;
  onEdit: () => void;
  onBadge: () => void;
}) {
  const { core, settings, call } = useStore();
  const { t } = useLang();
  const [enrolling, setEnrolling] = useState(false);
  const [inspectRec, setInspectRec] = useState<CoreAttendance | null>(null);
  const liveWorker = core.workers.find((w) => w.id === worker.id) ?? worker;
  const recs = useMemo(
    () => core.attendance.filter((a) => a.workerId === liveWorker.id).sort((a, b) => b.date.localeCompare(a.date)),
    [core.attendance, liveWorker.id],
  );
  const summary = useMemo(() => summarizeCore(recs), [recs]);
  const journals = core.journals.filter((j) => j.workerId === liveWorker.id).sort((a, b) => b.date.localeCompare(a.date));

  return (
    <>
      <Sheet title={t("Worker Profile", "Profile ng Tauhan")} onClose={onClose} maxWidth="sm:max-w-lg">
        <div className="flex items-start gap-3.5">
          <Avatar name={liveWorker.name} role={liveWorker.role} size={58} photo={liveWorker.avatarPhoto} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-[20px] font-semibold tracking-tight">{liveWorker.name}</p>
              <RoleTag role={liveWorker.role} />
            </div>
            <p className="text-[13px] text-muted">
              {liveWorker.position} · {liveWorker.department}
            </p>
            <p className="mt-1 font-mono text-[12px] text-muted">
              {liveWorker.employeeNo} · Shift {fmtTime(liveWorker.shiftStart)} – {fmtTime(liveWorker.shiftEnd)}
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onEdit}
            className="flex items-center gap-1.5 rounded-full bg-fg/[0.07] px-3.5 py-2 text-[12px] font-semibold hover:bg-fg/12"
          >
            <Pencil size={13} /> {t("Edit", "I-edit")}
          </button>
          <button
            type="button"
            onClick={onBadge}
            className="flex items-center gap-1.5 rounded-full bg-fg/[0.07] px-3.5 py-2 text-[12px] font-semibold hover:bg-fg/12"
          >
            <QrCode size={13} /> QR Badge
          </button>
          <button
            type="button"
            onClick={() => setEnrolling(true)}
            className="flex items-center gap-1.5 rounded-full bg-gold px-3.5 py-2 text-[12px] font-semibold text-on-accent hover:brightness-105"
          >
            <ScanFace size={13} /> {hasEnrolledBiometrics(liveWorker) ? t("Update Face ID", "I-update ang Face ID") : t("Enroll Face ID", "I-enroll ang Face ID")}
          </button>
        </div>

        <div className="mt-4 space-y-1.5 rounded-2xl bg-fg/[0.04] p-3.5 text-[12px] text-muted">
          {liveWorker.email && (
            <p className="flex items-center gap-2">
              <Mail size={13} /> {liveWorker.email}
            </p>
          )}
          {liveWorker.phone && (
            <p className="flex items-center gap-2">
              <Phone size={13} /> {liveWorker.phone}
            </p>
          )}
          {liveWorker.role === "ojt" && (
            <p className="flex items-center gap-2 text-fg">
              <BookOpen size={13} /> {liveWorker.school || "OJT"} · {fmtHours(summary.minutes)}{" "}
              {t("logged of", "naitala sa")} {liveWorker.requiredHours || settings.ojtRequiredHours}h
            </p>
          )}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <Stat label={t("Punctuality", "Nasa Oras")} value={`${Math.round(summary.punctuality)}%`} />
          <Stat label={t("On time / Late", "Oras / Huli")} value={`${summary.onTime}/${summary.late}`} />
          <Stat label={t("Hours logged", "Naitalang oras")} value={fmtHours(summary.minutes)} />
        </div>

        <SectionTitle>{t("Recent Attendance", "Kamakailang Attendance")}</SectionTitle>
        {recs.length === 0 ? (
          <Empty>{t("No attendance recorded yet.", "Wala pang naitalang attendance.")}</Empty>
        ) : (
          <div className="divide-y divide-line rounded-2xl bg-surface ring-1 ring-line">
            {recs.slice(0, 8).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setInspectRec(r)}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[13px] hover:bg-fg/[0.03]"
              >
                <div>
                  <span className="font-semibold">{fmtDate(r.date, { weekday: "short", month: "short", day: "numeric" })}</span>
                  <span className="ml-2 font-mono text-[12px] text-muted">
                    {fmtTime(r.timeIn)} – {fmtTime(r.timeOut)}
                  </span>
                </div>
                <StatusChip status={r.status} />
              </button>
            ))}
          </div>
        )}

        {journals.length > 0 && (
          <>
            <SectionTitle>{t("Recent Shift Journals", "Kamakailang Journal")}</SectionTitle>
            <div className="space-y-2">
              {journals.slice(0, 3).map((j) => (
                <div key={j.id} className="rounded-2xl bg-surface p-3 text-[12px] ring-1 ring-line">
                  <p className="font-mono text-[11px] font-semibold text-gold-ink">{fmtDate(j.date)}</p>
                  <p className="mt-1 font-medium text-fg">{j.summary}</p>
                  {j.tasks && <p className="mt-0.5 text-muted">{j.tasks}</p>}
                </div>
              ))}
            </div>
          </>
        )}
      </Sheet>

      {enrolling && (
        <FaceEnrollModal
          personName={liveWorker.name}
          hasExisting={hasEnrolledBiometrics(liveWorker)}
          canReset
          allowPhotoUpload
          onSave={async ({ descriptor, descriptors, photo, livenessProof }) => {
            await call(`/api/core/workers/${liveWorker.id}/enroll-face`, "POST", {
              descriptor,
              descriptors,
              photo,
              livenessProof,
              clearFace: descriptor === null,
            });
          }}
          onClose={() => setEnrolling(false)}
        />
      )}

      {inspectRec && <CoreProofSheet rec={inspectRec} worker={liveWorker} onClose={() => setInspectRec(null)} />}
    </>
  );
}

function CoreWorkerForm({
  initial,
  onCreated,
  onClose,
}: {
  initial?: CoreWorker;
  onCreated?: (w: CoreWorker) => void;
  onClose: () => void;
}) {
  const { settings, core, call } = useStore();
  const { lang, t } = useLang();
  const nextNo = () => {
    const nums = core.workers.map((w) => Number(w.employeeNo.split("-")[1] || 0));
    const max = Math.max(400, ...nums);
    return `AC-${String(max + 1).padStart(4, "0")}`;
  };

  const [f, setF] = useState({
    name: initial?.name ?? "",
    role: initial?.role ?? ("full-time" as CoreRole),
    position: initial?.position ?? "",
    department: initial?.department ?? "Engineering",
    email: initial?.email ?? "",
    phone: initial?.phone ?? "",
    employeeNo: initial?.employeeNo ?? nextNo(),
    startDate: initial?.startDate ?? todayKey(),
    shiftStart: initial?.shiftStart ?? ROLE_META["full-time"].start,
    shiftEnd: initial?.shiftEnd ?? ROLE_META["full-time"].end,
    school: initial?.school ?? "",
    requiredHours: initial?.requiredHours ?? settings.ojtRequiredHours,
    avatarPhoto: initial?.avatarPhoto ?? "",
    faceDescriptor: initial?.faceDescriptor,
    faceDescriptors: initial?.faceDescriptors,
    clearFace: false,
  });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [enrollingFace, setEnrollingFace] = useState(false);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));

  const save = async () => {
    if (f.name.trim().length < 2) return setError(t("Enter full name.", "Ilagay ang buong pangalan."));
    setBusy(true);
    setError("");
    try {
      const body = {
        ...f,
        name: f.name.trim(),
        email: f.email.trim() || `${f.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, ".")}@${settings.emailDomain}`,
        requiredHours: f.role === "ojt" ? Number(f.requiredHours) || settings.ojtRequiredHours : undefined,
        school: f.role === "ojt" ? f.school.trim() : undefined,
      };
      if (initial) {
        await call(`/api/core/workers/${initial.id}`, "PUT", body);
        onClose();
      } else {
        const res = await call<{ worker: CoreWorker }>("/api/core/workers", "POST", body);
        onClose();
        onCreated?.(res.worker);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Could not save worker", "Hindi ma-save ang empleyado"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Sheet
        title={initial ? t("Edit Office / OJT Worker", "I-edit ang Empleyado / OJT") : t("Add Office / OJT Worker", "Magdagdag ng Empleyado / OJT")}
        onClose={onClose}
        footer={
          <PrimaryButton tone="gold" disabled={busy} onClick={save}>
            {busy
              ? t("Saving…", "Sine-save…")
              : initial
                ? t("Save changes", "I-save ang pagbabago")
                : t("Add worker & open QR badge", "Idagdag at buksan ang QR badge")}
          </PrimaryButton>
        }
      >
        <div className="space-y-3.5">
          {error && <p className="rounded-2xl bg-clay/15 px-3.5 py-2.5 text-[12px] text-clay-ink">{error}</p>}
          <Field label={t("Full name", "Buong pangalan")}>
            <input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder={t("e.g. Clara Mendoza", "hal. Clara Mendoza")} className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("Role classification", "Uri ng tungkulin")}>
              <select
                value={f.role}
                onChange={(e) => {
                  const role = e.target.value as CoreRole;
                  set("role", role);
                  if (!initial) {
                    set("shiftStart", ROLE_META[role].start);
                    set("shiftEnd", ROLE_META[role].end);
                  }
                }}
                className={inputCls}
              >
                {CORE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {translateCoreRole(r, lang)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("Employee ID", "Employee ID")}>
              <input value={f.employeeNo} onChange={(e) => set("employeeNo", e.target.value.toUpperCase())} className={cx(inputCls, "font-mono")} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("Position", "Posisyon")}>
              <input value={f.position} onChange={(e) => set("position", e.target.value)} placeholder={t("e.g. Product Designer", "hal. Product Designer")} className={inputCls} />
            </Field>
            <Field label={t("Department", "Departamento")}>
              <input value={f.department} onChange={(e) => set("department", e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("Work email", "Email sa trabaho")}>
              <input value={f.email} onChange={(e) => set("email", e.target.value)} placeholder={`name@${settings.emailDomain}`} className={inputCls} />
            </Field>
            <Field label={t("Phone", "Telepono")}>
              <input value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+63 917 000 0000" className={inputCls} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("Shift start", "Simula ng shift")}>
              <input type="time" value={toHHMM(f.shiftStart)} onChange={(e) => set("shiftStart", fromHHMM(e.target.value))} className={inputCls} />
            </Field>
            <Field label={t("Shift end", "Tapos ng shift")}>
              <input type="time" value={toHHMM(f.shiftEnd)} onChange={(e) => set("shiftEnd", fromHHMM(e.target.value))} className={inputCls} />
            </Field>
          </div>
          {f.role === "ojt" && (
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("School / University", "Paaralan / Unibersidad")}>
                <input value={f.school} onChange={(e) => set("school", e.target.value)} placeholder={t("e.g. UP Diliman", "hal. UP Diliman")} className={inputCls} />
              </Field>
              <Field label={t("Required OJT hours", "Kailangang oras sa OJT")}>
                <input
                  type="number"
                  min={1}
                  value={f.requiredHours}
                  onChange={(e) => set("requiredHours", Number(e.target.value) || settings.ojtRequiredHours)}
                  className={cx(inputCls, "font-mono")}
                />
              </Field>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-3 ring-1 ring-line">
            <div className="flex min-w-0 items-center gap-2.5">
              {f.avatarPhoto ? (
                <Avatar name={f.name || "W"} role={f.role} size={38} photo={f.avatarPhoto} />
              ) : (
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-fg/[0.06]">
                  <ScanFace size={16} />
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium">
                  {f.faceDescriptor
                    ? t(
                        `3D Face ID Enrolled (${f.faceDescriptors?.length ?? 1} samples)`,
                        `Naka-enroll ang 3D Face ID (${f.faceDescriptors?.length ?? 1} sample)`,
                      )
                    : t("Enroll 3D Face ID", "I-enroll ang 3D Face ID")}
                </p>
                <p className="text-[11px] text-muted">{t("Recommended for biometric clock-in", "Inirerekomenda para sa biometric time in")}</p>
              </div>
            </div>
            <button type="button" onClick={() => setEnrollingFace(true)} className="shrink-0 rounded-full bg-hero px-3 py-1.5 text-[12px] font-medium text-on-hero">
              {f.faceDescriptor ? t("Re-enroll", "I-enroll ulit") : t("Enroll", "I-enroll")}
            </button>
          </div>

          {initial && !confirmDelete && (
            <button type="button" onClick={() => setConfirmDelete(true)} className="flex items-center gap-1.5 text-[12px] font-semibold text-absent-ink">
              <Trash2 size={13} /> {t("Remove worker", "Alisin ang empleyado")}
            </button>
          )}
          {initial && confirmDelete && (
            <div className="rounded-2xl bg-absent/12 p-3.5 text-[12px]">
              <p className="font-semibold text-absent-ink">{t(`Remove ${initial.name}?`, `Alisin si ${initial.name}?`)}</p>
              <p className="mt-0.5 text-fg/75">{t("Their profile and CORE records will be deleted.", "Mabubura ang kanilang profile at mga tala sa CORE.")}</p>
              <div className="mt-2.5 flex gap-2">
                <button type="button" onClick={() => setConfirmDelete(false)} className="flex-1 rounded-full bg-surface py-2 font-medium ring-1 ring-line">
                  {t("Cancel", "Kanselahin")}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await call(`/api/core/workers/${initial.id}`, "DELETE");
                    onClose();
                  }}
                  className="flex-1 rounded-full bg-absent py-2 font-semibold text-on-hero"
                >
                  {t("Remove", "Alisin")}
                </button>
              </div>
            </div>
          )}
        </div>
      </Sheet>

      {enrollingFace && (
        <FaceEnrollModal
          personName={f.name || t("Office Worker", "Empleyado sa Opisina")}
          hasExisting={Boolean(f.faceDescriptor)}
          canReset
          allowPhotoUpload
          onSave={({ descriptor, descriptors, photo }) => {
            set("faceDescriptor", descriptor ?? undefined);
            set("faceDescriptors", descriptors ?? undefined);
            set("avatarPhoto", photo ?? "");
            set("clearFace", descriptor === null);
          }}
          onClose={() => setEnrollingFace(false)}
        />
      )}
    </>
  );
}

export function CoreTrackingTab() {
  const { core, ceo } = useStore();
  const { lang, t } = useLang();
  const [date, setDate] = useState(todayKey());
  const [q, setQ] = useState("");
  const [inspect, setInspect] = useState<{ rec: CoreAttendance; worker: CoreWorker } | null>(null);

  const ceoWorker = useMemo(() => (ceo ? ceoAsCoreWorker(ceo) : null), [ceo]);
  const allWorkers = useMemo(() => (ceoWorker ? [ceoWorker, ...core.workers] : core.workers), [ceoWorker, core.workers]);
  const dayRecs = core.attendance.filter((a) => a.date === date);
  const recMap = useMemo(() => new Map(dayRecs.map((r) => [r.workerId, r])), [dayRecs]);

  const rows = allWorkers
    .filter((w) => `${w.name} ${w.employeeNo} ${w.position}`.toLowerCase().includes(q.toLowerCase()))
    .map((w) => ({ w, rec: recMap.get(w.id) }));

  return (
    <>
      <PageTitle
        kicker={t("ARC-CORE · Daily audit log", "ARC-CORE · Talaan ng araw-araw")}
        title={t("Office Attendance Tracker", "Tagasubaybay ng Pagpasok sa Opisina")}
        showMobileLogo
      />

      <div className="flex flex-wrap gap-2.5">
        <div className="relative flex min-w-[200px] flex-1 items-center rounded-2xl bg-surface px-3.5 ring-1 ring-line">
          <Search size={16} className="shrink-0 text-fg/40" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("Filter by name or ID…", "Hanapin gamit ang pangalan o ID…")}
            className="w-full bg-transparent px-3 py-2.5 text-[14px] text-fg focus:outline-none"
          />
        </div>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="rounded-2xl border border-line bg-surface px-3.5 py-2.5 font-mono text-[13px]"
        />
      </div>

      <div className="mt-4 space-y-2">
        {rows.map(({ w, rec }) => {
          const st = coreLiveState(rec);
          return (
            <button
              key={w.id}
              type="button"
              disabled={!rec}
              onClick={() => rec && setInspect({ rec, worker: w })}
              className="flex w-full items-center gap-3 rounded-[22px] bg-surface p-3.5 text-left ring-1 ring-line transition hover:bg-fg/[0.03] disabled:opacity-70"
            >
              <Avatar name={w.name} role={w.role} size={42} photo={w.avatarPhoto} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate text-[14px] font-semibold">{w.name}</p>
                  <RoleTag role={w.role} />
                </div>
                <p className="mt-0.5 text-[12px] text-muted">
                  <span className="font-mono">{w.employeeNo}</span> ·{" "}
                  {rec
                    ? `${fmtTime(rec.timeIn)} – ${fmtTime(rec.timeOut)}${rec.faceScore != null ? ` · ${rec.faceScore.toFixed(0)}% Face ID` : ""}`
                    : translateLiveStatus(st.label, lang)}
                </p>
              </div>
              {rec ? <StatusChip status={rec.status} /> : <span className="text-[11px] text-muted">{t("No record", "Walang tala")}</span>}
            </button>
          );
        })}
      </div>

      {inspect && <CoreProofSheet rec={inspect.rec} worker={inspect.worker} onClose={() => setInspect(null)} />}
    </>
  );
}

export function CoreProofSheet({
  rec,
  worker,
  onClose,
}: {
  rec: CoreAttendance;
  worker: CoreWorker;
  onClose: () => void;
}) {
  const { t } = useLang();
  return (
    <Sheet title={t("Office Verification Proof", "Patunay ng Beripikasyon sa Opisina")} onClose={onClose} maxWidth="sm:max-w-lg">
      <div className="flex items-center gap-3">
        <Avatar name={worker.name} role={worker.role} size={46} photo={worker.avatarPhoto} />
        <div>
          <p className="text-[15px] font-semibold">{worker.name}</p>
          <p className="text-[12px] text-muted">
            {fmtDate(rec.date, { weekday: "long", month: "short", day: "numeric" })} · {rec.station || "HQ"}
          </p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <ProofPhoto id={rec.facePhotoId || rec.facePhoto} alt={t("Face verification", "Beripikasyon sa mukha")} label="Face ID" className="aspect-[3/4] rounded-2xl" />
        <ProofPhoto id={rec.sitePhotoId || rec.sitePhoto} alt={t("Arrival capture", "Kuha sa pagdating")} label={t("Arrival", "Pagdating")} className="aspect-[3/4] rounded-2xl" />
      </div>

      {(rec.sitePhotoOutId || rec.sitePhotoOut) && (
        <div className="mt-2.5">
          <ProofPhoto id={rec.sitePhotoOutId || rec.sitePhotoOut} alt={t("Checkout capture", "Kuha sa pag-alis")} label={t("Checkout", "Pag-alis")} className="aspect-[4/3] rounded-2xl" />
        </div>
      )}

      <div className="mt-4 space-y-1 rounded-2xl bg-fg/[0.04] p-3.5 text-[12px]">
        <p className="flex items-center gap-2">
          <Clock3 size={13} />
          <span className="font-mono font-semibold">
            {fmtTime(rec.timeIn)} – {fmtTime(rec.timeOut)}
          </span>
          <StatusChip status={rec.status} />
        </p>
        {rec.location && (
          <p className="flex items-center gap-2 text-muted">
            <MapPin size={13} /> {rec.location}
          </p>
        )}
        <p className="flex items-center gap-2 text-muted">
          {rec.captureMode === "fallback" ? <ShieldAlert size={13} className="text-clay-ink" /> : <ShieldCheck size={13} className="text-gold-ink" />}
          {rec.captureMode === "fallback"
            ? t("Audit fallback capture", "Audit fallback na kuha")
            : `${t("Live verified", "Live na na-verify")}${rec.faceScore != null ? ` (${rec.faceScore.toFixed(1)}% Face ID)` : ""}${rec.livenessVerified ? " · 3D Liveness" : ""}`}
        </p>
      </div>
    </Sheet>
  );
}

export function CoreRequestsList({ onlyPending }: { onlyPending: boolean }) {
  const { core, call } = useStore();
  const { lang, t } = useLang();
  const [busyId, setBusyId] = useState("");
  const list = useMemo(
    () =>
      core.requests
        .filter((r) => !onlyPending || r.status === "pending")
        .sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending") || b.filedAt.localeCompare(a.filedAt)),
    [core.requests, onlyPending],
  );

  if (list.length === 0) {
    return (
      <Empty icon={CalendarClock}>
        {onlyPending
          ? t("No pending ARC-CORE requests.", "Walang nakabinbing request sa ARC-CORE.")
          : t("No office leave or late requests yet.", "Wala pang leave o late request sa opisina.")}
      </Empty>
    );
  }

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {list.map((r: CoreRequest) => {
        const w = core.workers.find((x) => x.id === r.workerId);
        return (
          <Card key={r.id}>
            <div className="flex items-start gap-3">
              <Avatar name={w?.name ?? "?"} role={w?.role} size={40} photo={w?.avatarPhoto} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-[14px] font-semibold">{w?.name ?? t("Worker", "Empleyado")}</p>
                  <RequestChip status={r.status} />
                </div>
                <p className="text-[12px] text-muted">
                  {translateRequestKind(r.kind, lang).toUpperCase()} · {translateRequestCategory(r.category, lang)} · {fmtDate(r.from)}
                  {r.to !== r.from ? ` → ${fmtDate(r.to)}` : ""}
                </p>
                <p className="mt-1.5 text-[13px]">{r.reason}</p>
              </div>
            </div>
            {r.status === "pending" && (
              <div className="mt-3 flex gap-2">
                <PrimaryButton
                  tone="absent"
                  className="py-2 text-[12px]"
                  disabled={busyId === r.id}
                  onClick={async () => {
                    setBusyId(r.id);
                    try {
                      await call(`/api/core/requests/${r.id}`, "PATCH", { status: "declined" });
                    } finally {
                      setBusyId("");
                    }
                  }}
                >
                  <X size={14} /> {t("Decline", "Tanggihan")}
                </PrimaryButton>
                <PrimaryButton
                  tone="gold"
                  className="py-2 text-[12px]"
                  disabled={busyId === r.id}
                  onClick={async () => {
                    setBusyId(r.id);
                    try {
                      await call(`/api/core/requests/${r.id}`, "PATCH", { status: "approved" });
                    } finally {
                      setBusyId("");
                    }
                  }}
                >
                  <Check size={14} /> {t("Approve", "Aprubahan")}
                </PrimaryButton>
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
