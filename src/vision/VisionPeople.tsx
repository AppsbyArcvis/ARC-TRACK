import { useMemo, useState } from "react";
import {
  Camera,
  Check,
  ChevronRight,
  Clock3,
  HardHat,
  KeyRound,
  MapPin,
  Pencil,
  Phone,
  Plus,
  QrCode,
  ScanFace,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import { BadgeModal } from "../BadgeModal";
import { FaceEnrollModal } from "../FaceEnrollModal";
import {
  computePayroll,
  dailyRateOf,
  fmtDate,
  fmtHours,
  fmtMoney,
  fmtTime,
  fromHHMM,
  hasEnrolledBiometrics,
  hourlyRateOf,
  LIVE_DOT,
  liveStatus,
  NOTE_TAGS,
  todayKey,
  toHHMM,
  weekEndFor,
  WORKER_ROLES,
  type VisionPerson,
} from "../data";
import { translateLiveStatus, translateNoteTag, translateWorkerRole, useLang } from "../i18n";
import { useStore } from "../store";
import {
  Avatar,
  Card,
  cx,
  Empty,
  ErrorNote,
  Field,
  inputCls,
  KindTag,
  PageTitle,
  PrimaryButton,
  ProofPhoto,
  SectionTitle,
  Sheet,
  Stat,
  StatusChip,
} from "../ui";

export function VisionWorkersTab() {
  const { visionWorkers, visionSupervisors, visionPeopleById, vision, settings } = useStore();
  const { lang, t } = useLang();
  const [q, setQ] = useState("");
  const [siteFilter, setSiteFilter] = useState("all");
  const [detail, setDetail] = useState<VisionPerson | null>(null);
  const [editing, setEditing] = useState<VisionPerson | "new" | null>(null);
  const [badgePerson, setBadgePerson] = useState<VisionPerson | null>(null);
  const today = todayKey();
  const cur = settings.currency;

  const list = useMemo(
    () =>
      visionWorkers
        .filter((w) => (siteFilter === "all" ? true : siteFilter === "none" ? !w.supervisorId : w.supervisorId === siteFilter))
        .filter((w) => `${w.name} ${w.role} ${w.employeeNo}`.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [visionWorkers, siteFilter, q],
  );

  return (
    <>
      <PageTitle
        kicker={`ARC-VISION · ${visionWorkers.length} ${t("field crew", "tauhan sa site")}`}
        title={t("Field Crew Directory", "Direktoryo ng mga Tauhan")}
        showMobileLogo
        action={
          <button
            type="button"
            onClick={() => setEditing("new")}
            className="flex items-center gap-1.5 rounded-full bg-gold px-4 py-2.5 text-[13px] font-semibold text-on-accent shadow-sm transition hover:brightness-105"
          >
            <Plus size={16} /> {t("Add crew worker", "Magdagdag ng tauhan")}
          </button>
        }
      />

      <div className="flex flex-wrap gap-2.5">
        <div className="relative flex min-w-[200px] flex-1 items-center rounded-2xl bg-surface px-3.5 ring-1 ring-line">
          <Search size={16} className="shrink-0 text-fg/40" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("Search name, trade or ID…", "Maghanap ng pangalan, trabaho o ID…")}
            className="w-full bg-transparent px-3 py-2.5 text-[14px] text-fg focus:outline-none"
          />
        </div>
        <select
          value={siteFilter}
          onChange={(e) => setSiteFilter(e.target.value)}
          className="h-11 rounded-xl border border-line bg-surface px-3.5 text-[13.5px] font-semibold text-fg focus:border-gold"
        >
          <option value="all">{t("All sites", "Lahat ng site")} ({visionWorkers.length})</option>
          {visionSupervisors.map((s) => (
            <option key={s.id} value={s.id}>
              {s.siteName}
            </option>
          ))}
          <option value="none">{t("Unassigned", "Walang site")}</option>
        </select>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {list.map((w) => {
          const sup = w.supervisorId ? visionPeopleById.get(w.supervisorId) : undefined;
          const st = liveStatus(w.id, vision.attendance, vision.overtime, today);
          const enrolled = hasEnrolledBiometrics(w);
          return (
            <Card key={w.id} className="flex items-center gap-3 p-4">
              <button type="button" onClick={() => setDetail(w)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <Avatar name={w.name} kind="worker" size={46} photo={w.avatarPhoto} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold">{w.name}</p>
                  <p className="truncate text-[12px] text-muted">
                    {translateWorkerRole(w.role, lang)} · <span className="font-mono">{w.employeeNo}</span>
                    {sup?.siteName ? ` · ${sup.siteName}` : ` · ${t("Unassigned", "Walang site")}`}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                    <span className="inline-flex items-center gap-1">
                      <span className={cx("h-2 w-2 rounded-full", LIVE_DOT[st.tone])} /> {translateLiveStatus(st.label, lang)}
                    </span>
                    <span className="font-mono">{fmtMoney(w.rate, cur, 0)}/{w.rateType === "daily" ? t("d", "araw") : t("wk", "lgg")}</span>
                    <span className={enrolled ? "text-gold-ink" : "text-clay-ink"}>
                      {enrolled ? "3D Face ID" : t("Needs Face ID", "Kailangan ng Face ID")}
                    </span>
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setBadgePerson(w)}
                aria-label={t("QR badge", "QR badge")}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-fg/[0.06] text-fg/75 hover:bg-fg/10"
              >
                <QrCode size={16} />
              </button>
            </Card>
          );
        })}
      </div>
      {list.length === 0 && <Empty icon={Users}>{t("No matching field workers.", "Walang tumugmang tauhan sa site.")}</Empty>}

      {detail && (
        <VisionWorkerDetail
          worker={detail}
          onClose={() => setDetail(null)}
          onEdit={() => {
            const curW = detail;
            setDetail(null);
            setEditing(curW);
          }}
          onBadge={() => {
            const curW = detail;
            setDetail(null);
            setBadgePerson(curW);
          }}
        />
      )}

      {editing && (
        <VisionWorkerForm
          initial={editing === "new" ? undefined : editing}
          onCreated={(p) => setBadgePerson(p)}
          onClose={() => setEditing(null)}
        />
      )}

      {badgePerson && <BadgeModal subject={{ division: "vision", person: badgePerson }} canReissue onClose={() => setBadgePerson(null)} />}
    </>
  );
}

function VisionWorkerDetail({
  worker,
  onClose,
  onEdit,
  onBadge,
}: {
  worker: VisionPerson;
  onClose: () => void;
  onEdit: () => void;
  onBadge: () => void;
}) {
  const { vision, visionPeopleById, settings, call } = useStore();
  const { lang, t } = useLang();
  const [enrolling, setEnrolling] = useState(false);
  const liveWorker = visionPeopleById.get(worker.id) ?? worker;
  const sup = liveWorker.supervisorId ? visionPeopleById.get(liveWorker.supervisorId) : undefined;
  const cur = settings.currency;
  const today = todayKey();
  const weekLine = computePayroll(liveWorker, weekEndFor(today), vision, settings);
  const recs = vision.attendance.filter((a) => a.workerId === liveWorker.id).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 7);
  const enrolled = hasEnrolledBiometrics(liveWorker);

  return (
    <>
      <Sheet title={t("Field Worker", "Tauhan sa Site")} onClose={onClose} maxWidth="sm:max-w-lg">
        <div className="flex items-start gap-3.5">
          <Avatar name={liveWorker.name} kind="worker" size={58} photo={liveWorker.avatarPhoto} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[20px] font-semibold tracking-tight">{liveWorker.name}</p>
            <p className="text-[13px] text-muted">
              {translateWorkerRole(liveWorker.role, lang)} · <span className="font-mono">{liveWorker.employeeNo}</span>
            </p>
            <p className="mt-0.5 text-[12px] text-muted">
              {sup ? sup.siteName : t("Unassigned", "Walang site")} · Shift {fmtTime(liveWorker.shiftStart)} – {fmtTime(liveWorker.shiftEnd)}
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={onEdit} className="flex items-center gap-1.5 rounded-full bg-fg/[0.07] px-3.5 py-2 text-[12px] font-semibold hover:bg-fg/12">
            <Pencil size={13} /> {t("Edit", "I-edit")}
          </button>
          <button type="button" onClick={onBadge} className="flex items-center gap-1.5 rounded-full bg-fg/[0.07] px-3.5 py-2 text-[12px] font-semibold hover:bg-fg/12">
            <QrCode size={13} /> QR Badge
          </button>
          <button
            type="button"
            onClick={() => setEnrolling(true)}
            className="flex items-center gap-1.5 rounded-full bg-gold px-3.5 py-2 text-[12px] font-semibold text-on-accent hover:brightness-105"
          >
            <ScanFace size={13} /> {enrolled ? t("Update Face ID", "I-update ang Face ID") : t("Enroll Face ID", "I-enroll ang Face ID")}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <Stat
            label={t("Daily / Hr", "Araw / Oras")}
            value={fmtMoney(dailyRateOf(liveWorker, settings.workDaysPerWeek), cur, 0)}
            sub={`${fmtMoney(hourlyRateOf(liveWorker, settings.workDaysPerWeek), cur)}/${t("hr", "oras")}`}
          />
          <Stat label={t("Week Hours", "Oras sa Linggo")} value={fmtHours(weekLine.regularMinutes + weekLine.otMinutes)} sub={`${weekLine.daysWorked} ${t("days", "araw")}`} />
          <Stat label={t("Est. Net Pay", "Tinatayang Sahod")} value={fmtMoney(weekLine.net, cur, 0)} sub={t("This Saturday", "Ngayong Sabado")} tone="gold" />
        </div>

        {liveWorker.phone && (
          <p className="mt-3 flex items-center gap-2 text-[12px] text-muted">
            <Phone size={13} /> {liveWorker.phone}
          </p>
        )}

        <SectionTitle>{t("Recent Site Attendance", "Kamakailang Attendance sa Site")}</SectionTitle>
        {recs.length === 0 ? (
          <Empty>{t("No attendance entries yet.", "Wala pang tala ng attendance.")}</Empty>
        ) : (
          <div className="divide-y divide-line rounded-2xl bg-surface ring-1 ring-line">
            {recs.map((a) => (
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
      </Sheet>

      {enrolling && (
        <FaceEnrollModal
          personName={liveWorker.name}
          hasExisting={enrolled}
          canReset
          allowPhotoUpload
          onSave={async ({ descriptor, descriptors, photo, livenessProof }) => {
            await call(`/api/vision/people/${liveWorker.id}/enroll-face`, "POST", {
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
    </>
  );
}

function VisionWorkerForm({
  initial,
  onCreated,
  onClose,
}: {
  initial?: VisionPerson;
  onCreated?: (p: VisionPerson) => void;
  onClose: () => void;
}) {
  const { visionWorkers, visionSupervisors, settings, call } = useStore();
  const { lang, t } = useLang();
  const nextNo = () => {
    const nums = visionWorkers.map((w) => Number(w.employeeNo.split("-")[1] || 0));
    const max = Math.max(1000, ...nums);
    return `AV-${max + 1}`;
  };

  const [f, setF] = useState({
    name: initial?.name ?? "",
    role: initial?.role ?? WORKER_ROLES[0],
    employeeNo: initial?.employeeNo ?? nextNo(),
    phone: initial?.phone ?? "",
    shiftStart: initial?.shiftStart ?? 420,
    shiftEnd: initial?.shiftEnd ?? 960,
    rateType: initial?.rateType ?? ("daily" as "daily" | "weekly"),
    rate: initial?.rate ?? 650,
    supervisorId: initial?.supervisorId ?? (visionSupervisors[0]?.id ?? ""),
    startDate: initial?.startDate ?? todayKey(),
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
      const body = { ...f, kind: "worker" as const, supervisorId: f.supervisorId || undefined };
      if (initial) {
        await call(`/api/vision/people/${initial.id}`, "PUT", body);
        onClose();
      } else {
        const res = await call<{ person: VisionPerson }>("/api/vision/people", "POST", body);
        onClose();
        onCreated?.(res.person);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Could not save worker", "Hindi ma-save ang tauhan"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Sheet
        title={initial ? t("Edit Field Worker", "I-edit ang Tauhan") : t("Add Field Worker", "Magdagdag ng Tauhan")}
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
          <ErrorNote>{error}</ErrorNote>
          <Field label={t("Full name", "Buong pangalan")}>
            <input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder={t("e.g. Dante Villanueva", "hal. Dante Villanueva")} className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("Trade / Role", "Trabaho / Posisyon")}>
              <select value={f.role} onChange={(e) => set("role", e.target.value)} className={inputCls}>
                {WORKER_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {translateWorkerRole(r, lang)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("Employee ID", "Employee ID")}>
              <input value={f.employeeNo} onChange={(e) => set("employeeNo", e.target.value.toUpperCase())} className={cx(inputCls, "font-mono")} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("Assigned site", "Nakatalagang site")}>
              <select value={f.supervisorId} onChange={(e) => set("supervisorId", e.target.value)} className={inputCls}>
                <option value="">{t("Unassigned", "Walang site")}</option>
                {visionSupervisors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.siteName} ({s.name.split(" ")[0]})
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("Phone", "Telepono")}>
              <input value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+63 917 000 0000" className={inputCls} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("Rate basis", "Uri ng sahod")}>
              <select value={f.rateType} onChange={(e) => set("rateType", e.target.value as "daily" | "weekly")} className={inputCls}>
                <option value="daily">{t("Daily rate", "Arawan")}</option>
                <option value="weekly">{t("Weekly rate", "Lingguhan")}</option>
              </select>
            </Field>
            <Field label={`${t("Rate", "Sahod")} (${settings.currency})`}>
              <input
                type="number"
                min={1}
                value={f.rate}
                onChange={(e) => set("rate", Math.max(0, Number(e.target.value) || 0))}
                className={cx(inputCls, "font-mono")}
              />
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

          <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-3 ring-1 ring-line">
            <div className="flex min-w-0 items-center gap-2.5">
              {f.avatarPhoto ? (
                <Avatar name={f.name || "W"} kind="worker" size={38} photo={f.avatarPhoto} />
              ) : (
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-fg/[0.06]">
                  <ScanFace size={16} />
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium">
                  {f.faceDescriptor
                    ? t(`3D Face ID Enrolled (${f.faceDescriptors?.length ?? 1} samples)`, `Naka-enroll ang 3D Face ID (${f.faceDescriptors?.length ?? 1} kuha)`)
                    : t("Enroll 3D Face ID", "I-enroll ang 3D Face ID")}
                </p>
                <p className="text-[11px] text-muted">{t("Optional now · supervisor can enroll on site", "Opsyonal muna · puwedeng i-enroll sa site")}</p>
              </div>
            </div>
            <button type="button" onClick={() => setEnrollingFace(true)} className="shrink-0 rounded-full bg-hero px-3 py-1.5 text-[12px] font-medium text-on-hero">
              {f.faceDescriptor ? t("Re-enroll", "I-enroll ulit") : t("Enroll", "I-enroll")}
            </button>
          </div>

          {initial && !confirmDelete && (
            <button type="button" onClick={() => setConfirmDelete(true)} className="flex items-center gap-1.5 text-[12px] font-semibold text-absent-ink">
              <Trash2 size={13} /> {t("Remove field worker", "Tanggalin ang tauhan")}
            </button>
          )}
          {initial && confirmDelete && (
            <div className="rounded-2xl bg-absent/12 p-3.5 text-[12px]">
              <p className="font-semibold text-absent-ink">{t(`Remove ${initial.name}?`, `Tanggalin si ${initial.name}?`)}</p>
              <p className="mt-0.5 text-fg/75">{t("Their profile and VISION attendance history will be deleted.", "Mabubura ang profile at tala ng attendance niya sa VISION.")}</p>
              <div className="mt-2.5 flex gap-2">
                <button type="button" onClick={() => setConfirmDelete(false)} className="flex-1 rounded-full bg-surface py-2 font-medium ring-1 ring-line">
                  {t("Cancel", "Kanselahin")}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await call(`/api/vision/people/${initial.id}`, "DELETE");
                    onClose();
                  }}
                  className="flex-1 rounded-full bg-absent py-2 font-semibold text-on-hero"
                >
                  {t("Remove", "Tanggalin")}
                </button>
              </div>
            </div>
          )}
        </div>
      </Sheet>

      {enrollingFace && (
        <FaceEnrollModal
          personName={f.name || t("Field Worker", "Tauhan sa Site")}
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

/* ---------------------------------------------------------------------------------------------- */
/* Sites & Site Managers                                                                          */
/* ---------------------------------------------------------------------------------------------- */

export function VisionSitesTab() {
  const { visionSupervisors, visionWorkers, vision, settings } = useStore();
  const { t } = useLang();
  const [detail, setDetail] = useState<VisionPerson | null>(null);
  const [editing, setEditing] = useState<VisionPerson | "new" | null>(null);
  const [assigning, setAssigning] = useState<VisionPerson | null>(null);
  const [badgeSup, setBadgeSup] = useState<VisionPerson | null>(null);
  const today = todayKey();
  const cur = settings.currency;

  return (
    <>
      <PageTitle
        kicker={`ARC-VISION · ${visionSupervisors.length} ${t("active sites", "aktibong site")}`}
        title={t("Sites & Supervisors", "Mga Site at Manager")}
        showMobileLogo
        action={
          <button
            type="button"
            onClick={() => setEditing("new")}
            className="flex items-center gap-1.5 rounded-full bg-gold px-4 py-2.5 text-[13px] font-semibold text-on-accent shadow-sm transition hover:brightness-105"
          >
            <Plus size={16} /> {t("Add site & manager", "Magdagdag ng site at manager")}
          </button>
        }
      />

      {visionSupervisors.length === 0 ? (
        <Empty icon={HardHat}>
          {t("No project sites created yet. Add a site and assign a site manager.", "Wala pang site. Magdagdag ng site at magtalaga ng manager.")}
        </Empty>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {visionSupervisors.map((sup) => {
            const crew = visionWorkers.filter((w) => w.supervisorId === sup.id);
            const activeIds = new Set(vision.attendance.filter((a) => a.date === today).map((a) => a.workerId));
            const activeCrew = crew.filter((w) => activeIds.has(w.id)).length;
            const latestCheckin = vision.checkins
              .filter((c) => c.supervisorId === sup.id)
              .sort((a, b) => b.date.localeCompare(a.date) || b.time - a.time)[0];
            return (
              <Card key={sup.id} className="overflow-hidden p-0">
                <button type="button" onClick={() => setDetail(sup)} className="flex w-full items-start gap-3.5 p-4 text-left hover:bg-fg/[0.02]">
                  <Avatar name={sup.name} kind="supervisor" size={48} photo={sup.avatarPhoto} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-[16px] font-semibold">{sup.siteName || t("Unnamed site", "Walang pangalan")}</p>
                      <KindTag kind="supervisor" label={sup.employeeNo} />
                    </div>
                    <p className="text-[13px] text-muted">
                      {t("Mgr:", "Tagapamahala:")} {sup.name} · {fmtMoney(sup.rate, cur, 0)}/{sup.rateType === "daily" ? t("d", "araw") : t("wk", "lgg")}
                    </p>
                    <p className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-muted">
                      <span>
                        {crew.length} {t("crew", "tauhan")} ({activeCrew} {t("in today", "pumasok ngayon")})
                      </span>
                      {latestCheckin && (
                        <span className="flex items-center gap-1 text-gold-ink">
                          <Camera size={11} /> {t("Last check-in", "Huling check-in")} {fmtDate(latestCheckin.date)} {fmtTime(latestCheckin.time)}
                        </span>
                      )}
                    </p>
                  </div>
                  <ChevronRight size={18} className="mt-1 text-fg/35" />
                </button>
                <div className="grid grid-cols-3 border-t border-line">
                  <button
                    type="button"
                    onClick={() => setAssigning(sup)}
                    className="flex items-center justify-center gap-1.5 border-r border-line py-2.5 text-[12px] font-medium hover:bg-fg/[0.03]"
                  >
                    <Users size={14} className="text-gold-ink" /> {t("Crew", "Tauhan")} ({crew.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBadgeSup(sup)}
                    className="flex items-center justify-center gap-1.5 border-r border-line py-2.5 text-[12px] font-medium hover:bg-fg/[0.03]"
                  >
                    <QrCode size={14} className="text-gold-ink" /> Badge
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(sup)}
                    className="flex items-center justify-center gap-1.5 py-2.5 text-[12px] font-medium hover:bg-fg/[0.03]"
                  >
                    <Pencil size={14} className="text-gold-ink" /> {t("Edit", "I-edit")}
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {detail && (
        <VisionSiteDetail
          supervisor={detail}
          onClose={() => setDetail(null)}
          onEdit={() => {
            const s = detail;
            setDetail(null);
            setEditing(s);
          }}
          onAssign={() => {
            const s = detail;
            setDetail(null);
            setAssigning(s);
          }}
        />
      )}

      {editing && (
        <SupervisorForm
          initial={editing === "new" ? undefined : editing}
          onCreated={(p) => setBadgeSup(p)}
          onClose={() => setEditing(null)}
        />
      )}

      {assigning && <CrewAssignSheet supervisor={assigning} onClose={() => setAssigning(null)} />}
      {badgeSup && <BadgeModal subject={{ division: "vision", person: badgeSup }} canReissue onClose={() => setBadgeSup(null)} />}
    </>
  );
}

function VisionSiteDetail({
  supervisor,
  onClose,
  onEdit,
  onAssign,
}: {
  supervisor: VisionPerson;
  onClose: () => void;
  onEdit: () => void;
  onAssign: () => void;
}) {
  const { vision, visionWorkers, visionPeopleById } = useStore();
  const { lang, t } = useLang();
  const crew = visionWorkers.filter((w) => w.supervisorId === supervisor.id);
  const checkins = vision.checkins
    .filter((c) => c.supervisorId === supervisor.id)
    .sort((a, b) => b.date.localeCompare(a.date) || b.time - a.time)
    .slice(0, 6);
  const siteNotes = vision.notes
    .filter((n) => n.siteId === supervisor.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 10);

  return (
    <Sheet title={supervisor.siteName || t("Project Site", "Site ng Proyekto")} onClose={onClose} maxWidth="sm:max-w-lg">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={supervisor.name} kind="supervisor" size={50} photo={supervisor.avatarPhoto} />
          <div className="min-w-0">
            <p className="truncate text-[17px] font-semibold">{supervisor.name}</p>
            <p className="text-[12px] text-muted">
              {supervisor.employeeNo} · {supervisor.siteAddress || t("Site address not set", "Walang address ang site")}
            </p>
          </div>
        </div>
        <button type="button" onClick={onEdit} className="rounded-full bg-fg/[0.07] px-3 py-1.5 text-[12px] font-semibold">
          {t("Edit", "I-edit")}
        </button>
      </div>

      <div className="mt-4 flex gap-2">
        <PrimaryButton tone="gold" className="py-2.5 text-[13px]" onClick={onAssign}>
          <Users size={15} /> {t("Manage Crew", "Ayusin ang Tauhan")} ({crew.length})
        </PrimaryButton>
      </div>

      <SectionTitle>{t("Supervisor Site Check-ins", "Mga Check-in ng Site Manager")}</SectionTitle>
      {checkins.length === 0 ? (
        <Empty icon={Camera}>{t("No supervisor site check-ins recorded yet.", "Wala pang check-in ng site manager.")}</Empty>
      ) : (
        <div className="space-y-3">
          {checkins.map((c) => (
            <div key={c.id} className="rounded-2xl bg-surface p-3.5 ring-1 ring-line">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-semibold">
                  {fmtDate(c.date, { weekday: "short", month: "short", day: "numeric" })} · {fmtTime(c.time)}
                </span>
                <span className="text-gold-ink">{c.faceScore != null ? `${c.faceScore.toFixed(0)}% Face ID` : t("Verified", "Beripikado")}</span>
              </div>
              <p className="mt-1 flex items-center gap-1 text-[11px] text-muted">
                <MapPin size={11} /> {c.location}
              </p>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <ProofPhoto id={c.facePhotoId} alt="Manager face" label="Face ID" className="aspect-[4/3] rounded-xl" />
                <ProofPhoto id={c.sitePhotoId} alt="Job site" label={t("Site photo", "Larawan ng site")} className="aspect-[4/3] rounded-xl" />
              </div>
            </div>
          ))}
        </div>
      )}

      <SectionTitle>{t("Daily Site Logbook", "Talaan ng Site")}</SectionTitle>
      {siteNotes.length === 0 ? (
        <Empty>{t("No site log notes yet.", "Wala pang tala sa site.")}</Empty>
      ) : (
        <div className="space-y-2">
          {siteNotes.map((n) => {
            const tagSpec = NOTE_TAGS.find((x) => x.value === n.tag)!;
            const w = n.workerId ? visionPeopleById.get(n.workerId) : undefined;
            return (
              <div key={n.id} className="rounded-2xl bg-surface p-3 ring-1 ring-line">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className={cx("rounded-full px-2 py-0.5 font-medium", tagSpec.cls)}>{translateNoteTag(tagSpec.value, lang)}</span>
                  <span className="text-muted">
                    {fmtDate(n.date)}
                    {w ? ` · ${w.name}` : ` · ${t("Whole site", "Buong site")}`}
                  </span>
                </div>
                <p className="mt-1.5 text-[13px]">{n.text}</p>
              </div>
            );
          })}
        </div>
      )}
    </Sheet>
  );
}

function SupervisorForm({
  initial,
  onCreated,
  onClose,
}: {
  initial?: VisionPerson;
  onCreated?: (p: VisionPerson) => void;
  onClose: () => void;
}) {
  const { visionSupervisors, settings, call } = useStore();
  const { t } = useLang();
  const nextNo = () => {
    const nums = visionSupervisors.map((s) => Number(s.employeeNo.split("-")[1] || 0));
    const max = Math.max(100, ...nums);
    return `SS-${max + 1}`;
  };

  const [f, setF] = useState({
    name: initial?.name ?? "",
    role: initial?.role ?? "Site Manager",
    employeeNo: initial?.employeeNo ?? nextNo(),
    phone: initial?.phone ?? "",
    siteName: initial?.siteName ?? "",
    siteAddress: initial?.siteAddress ?? "",
    shiftStart: initial?.shiftStart ?? 420,
    shiftEnd: initial?.shiftEnd ?? 960,
    rateType: initial?.rateType ?? ("daily" as "daily" | "weekly"),
    rate: initial?.rate ?? 1200,
    passcode: "",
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
    if (f.name.trim().length < 2) return setError(t("Enter manager name.", "Ilagay ang pangalan ng manager."));
    if (f.siteName.trim().length < 2) return setError(t("Enter project site name.", "Ilagay ang pangalan ng site."));
    if (!initial && f.passcode.trim().length < 4) {
      return setError(t("Passcode must be at least 4 characters.", "Ang passcode ay dapat hindi bababa sa 4 na karakter."));
    }
    setBusy(true);
    setError("");
    try {
      const body = {
        ...f,
        kind: "supervisor" as const,
        passcode: f.passcode.trim() || undefined,
      };
      if (initial) {
        await call(`/api/vision/people/${initial.id}`, "PUT", body);
        onClose();
      } else {
        const res = await call<{ person: VisionPerson }>("/api/vision/people", "POST", body);
        onClose();
        onCreated?.(res.person);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Could not save site manager", "Hindi ma-save ang site manager"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Sheet
        title={initial ? t("Edit Site & Manager", "I-edit ang Site at Manager") : t("New Site & Manager", "Bagong Site at Manager")}
        onClose={onClose}
        footer={
          <PrimaryButton tone="gold" disabled={busy} onClick={save}>
            {busy
              ? t("Saving…", "Sine-save…")
              : initial
                ? t("Save changes", "I-save ang pagbabago")
                : t("Create site & open badge", "Gumawa ng site at buksan ang badge")}
          </PrimaryButton>
        }
      >
        <div className="space-y-3.5">
          <ErrorNote>{error}</ErrorNote>
          <Field label={t("Project site name", "Pangalan ng site")}>
            <input value={f.siteName} onChange={(e) => set("siteName", e.target.value)} placeholder={t("e.g. Ayala North Wing", "hal. Ayala North Wing")} className={inputCls} />
          </Field>
          <Field label={t("Site address", "Address ng site")}>
            <input value={f.siteAddress} onChange={(e) => set("siteAddress", e.target.value)} placeholder={t("Street / City", "Kalye / Lungsod")} className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("Manager full name", "Pangalan ng manager")}>
              <input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder={t("e.g. Marco Reyes", "hal. Marco Reyes")} className={inputCls} />
            </Field>
            <Field label={t("Supervisor ID", "Supervisor ID")}>
              <input value={f.employeeNo} onChange={(e) => set("employeeNo", e.target.value.toUpperCase())} className={cx(inputCls, "font-mono")} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("Phone", "Telepono")}>
              <input value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+63 917 000 0000" className={inputCls} />
            </Field>
            <Field label={`${t("Rate", "Sahod")} (${settings.currency})`}>
              <input
                type="number"
                min={1}
                value={f.rate}
                onChange={(e) => set("rate", Math.max(0, Number(e.target.value) || 0))}
                className={cx(inputCls, "font-mono")}
              />
            </Field>
          </div>
          <div className="rounded-2xl bg-fg/[0.04] p-3 text-[12px] text-muted">
            <p className="flex items-center gap-1.5 font-medium text-fg">
              <UserCheck size={14} className="text-gold-ink" /> {t("Supervisor login identity", "Login account ng manager")}
            </p>
            {initial?.hasPasscode && !f.passcode && (
              <p className="mt-1 flex items-center gap-1 text-[11px] text-gold-ink">
                <ShieldCheck size={12} /> {t("Active passcode on file", "May aktibong passcode na nakalagay")}
              </p>
            )}
          </div>
          <Field
            label={initial ? t("New passcode (leave blank to keep)", "Bagong passcode (iwanang blangko kung hindi papalitan)") : t("Sign-in passcode", "Passcode sa pag-sign in")}
            hint={t("At least 4 characters. Share privately with the site manager.", "Hindi bababa sa 4 na karakter. Ibigay lamang sa site manager.")}
          >
            <div className="relative">
              <KeyRound size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-fg/40" />
              <input type="password" value={f.passcode} onChange={(e) => set("passcode", e.target.value)} className={cx(inputCls, "pl-10")} />
            </div>
          </Field>

          <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-3 ring-1 ring-line">
            <div className="flex min-w-0 items-center gap-2.5">
              {f.avatarPhoto ? (
                <Avatar name={f.name || "S"} kind="supervisor" size={38} photo={f.avatarPhoto} />
              ) : (
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-fg/[0.06]">
                  <ScanFace size={16} />
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium">
                  {f.faceDescriptor
                    ? t(`3D Face ID Enrolled (${f.faceDescriptors?.length ?? 1} samples)`, `Naka-enroll ang 3D Face ID (${f.faceDescriptors?.length ?? 1} kuha)`)
                    : t("Enroll Manager 3D Face ID", "I-enroll ang 3D Face ID ng Manager")}
                </p>
                <p className="text-[11px] text-muted">
                  {t("Optional now · enrolls live at first check-in if empty", "Opsyonal muna · mag-e-enroll sa unang check-in kung wala")}
                </p>
              </div>
            </div>
            <button type="button" onClick={() => setEnrollingFace(true)} className="shrink-0 rounded-full bg-hero px-3 py-1.5 text-[12px] font-medium text-on-hero">
              {f.faceDescriptor ? t("Re-enroll", "I-enroll ulit") : t("Enroll", "I-enroll")}
            </button>
          </div>

          {initial && !confirmDelete && (
            <button type="button" onClick={() => setConfirmDelete(true)} className="flex items-center gap-1.5 text-[12px] font-semibold text-absent-ink">
              <Trash2 size={13} /> {t("Remove site manager", "Tanggalin ang site manager")}
            </button>
          )}
          {initial && confirmDelete && (
            <div className="rounded-2xl bg-absent/12 p-3.5 text-[12px]">
              <p className="font-semibold text-absent-ink">{t(`Remove ${initial.name}?`, `Tanggalin si ${initial.name}?`)}</p>
              <p className="mt-0.5 text-fg/75">{t("Their crew becomes unassigned. Worker records are kept.", "Magiging walang site ang tauhan niya pero mananatili ang kanilang mga record.")}</p>
              <div className="mt-2.5 flex gap-2">
                <button type="button" onClick={() => setConfirmDelete(false)} className="flex-1 rounded-full bg-surface py-2 font-medium ring-1 ring-line">
                  {t("Cancel", "Kanselahin")}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await call(`/api/vision/people/${initial.id}`, "DELETE");
                    onClose();
                  }}
                  className="flex-1 rounded-full bg-absent py-2 font-semibold text-on-hero"
                >
                  {t("Remove", "Tanggalin")}
                </button>
              </div>
            </div>
          )}
        </div>
      </Sheet>

      {enrollingFace && (
        <FaceEnrollModal
          personName={f.name || "Site Manager"}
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

function CrewAssignSheet({ supervisor, onClose }: { supervisor: VisionPerson; onClose: () => void }) {
  const { visionWorkers, visionPeopleById, call } = useStore();
  const { lang, t } = useLang();
  const [sel, setSel] = useState(() => new Set(visionWorkers.filter((w) => w.supervisorId === supervisor.id).map((w) => w.id)));
  const [busy, setBusy] = useState(false);
  const sorted = useMemo(() => {
    const rank = (w: VisionPerson) => (w.supervisorId === supervisor.id ? 0 : !w.supervisorId ? 1 : 2);
    return [...visionWorkers].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }, [visionWorkers, supervisor.id]);

  return (
    <Sheet
      title={`${t("Crew", "Tauhan")} · ${supervisor.siteName}`}
      onClose={onClose}
      footer={
        <PrimaryButton
          tone="gold"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await call(`/api/vision/supervisors/${supervisor.id}/crew`, "PUT", { workerIds: [...sel] });
              onClose();
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy
            ? t("Saving…", "Sine-save…")
            : t(
                `Assign ${sel.size} worker${sel.size === 1 ? "" : "s"} to ${supervisor.name.split(" ")[0]}`,
                `Italaga ang ${sel.size} tauhan kay ${supervisor.name.split(" ")[0]}`,
              )}
        </PrimaryButton>
      }
    >
      <p className="mb-3 text-[13px] text-muted">
        {t(
          "Selected workers can only be clocked in, given overtime and advances by this supervisor.",
          "Ang mga napiling tauhan ay maaari lamang i-time in, bigyan ng overtime, at bale ng manager na ito.",
        )}
      </p>
      <div className="space-y-1.5">
        {sorted.map((w) => {
          const on = sel.has(w.id);
          const other = w.supervisorId && w.supervisorId !== supervisor.id ? visionPeopleById.get(w.supervisorId) : undefined;
          return (
            <button
              key={w.id}
              type="button"
              onClick={() =>
                setSel((s) => {
                  const n = new Set(s);
                  if (n.has(w.id)) n.delete(w.id);
                  else n.add(w.id);
                  return n;
                })
              }
              className={cx("flex w-full items-center gap-3 rounded-2xl p-2.5 text-left ring-1 transition", on ? "bg-gold/15 ring-gold" : "bg-surface ring-line")}
            >
              <span className={cx("grid h-5 w-5 shrink-0 place-items-center rounded-full border-2", on ? "border-gold bg-gold text-on-accent" : "border-line")}>
                {on && <Check size={12} strokeWidth={3} />}
              </span>
              <Avatar name={w.name} kind="worker" size={34} photo={w.avatarPhoto} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold">{w.name}</span>
                <span className="block truncate text-[12px] text-muted">
                  {translateWorkerRole(w.role, lang)}
                  {other ? ` · ${t(`moves from ${other.siteName}`, `lilipat mula sa ${other.siteName}`)}` : !w.supervisorId ? ` · ${t("unassigned", "walang site")}` : ""}
                </span>
              </span>
            </button>
          );
        })}
        {visionWorkers.length === 0 && <Empty>{t("No field workers yet.", "Wala pang tauhan sa site.")}</Empty>}
      </div>
    </Sheet>
  );
}
