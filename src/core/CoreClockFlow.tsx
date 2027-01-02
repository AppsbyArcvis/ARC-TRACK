import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  ImageUp,
  Keyboard,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  QrCode,
  RotateCcw,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  Smile,
  X,
} from "lucide-react";
import { CameraFeed, useCamera } from "../camera";
import {
  coreStatusFor,
  coreWorkedMinutes,
  fmtHours,
  fmtTime,
  hasEnrolledBiometrics,
  nowMinutes,
  todayKey,
  type CoreWorker,
} from "../data";
import {
  analyzeFaceFrame,
  ensureFaceModels,
  evaluateLivenessAction,
  generateLivenessChallenges,
  isConsistentEnrollmentSample,
  isConsistentLiveTrack,
  LIVENESS_ACTION_META,
  selectMedoidDescriptor,
  verifyFaceAgainstProfile,
  type FacePoseMetrics,
  type LivenessAction,
  type LivenessProof,
} from "../face";
import { LanguageSelect, livenessPrompt, translateCoreRole, translateFaceHint, useLang } from "../i18n";
import { decodeQrFromFile, decodeQrFromVideo } from "../qr";
import { useStore } from "../store";
import { Avatar, PrimaryButton, RoleTag, cx, inputCls } from "../ui";

type ClockMode = "in" | "out" | "resume";
type FlowStep = "qr" | "face" | "pin" | "photo" | "confirm" | "done";
type LivenessStage = "align" | "challenge-0" | "challenge-1" | "lock";

interface FaceResult {
  stampedImg: string;
  cleanImg?: string;
  score?: number;
  liveDescriptor?: number[];
  livenessProof?: LivenessProof;
  enrolledDesc?: number[];
  enrolledBank?: number[][];
  mode: "live" | "fallback";
}

const REQUIRED_VERIFY_CONSECUTIVE = 2;

function useOfficeLocation(base: string) {
  const [location, setLocation] = useState(base);
  useEffect(() => {
    setLocation(base);
    navigator.geolocation?.getCurrentPosition(
      (p) => setLocation(`${base} · ${p.coords.latitude.toFixed(4)}, ${p.coords.longitude.toFixed(4)}`),
      () => {},
      { timeout: 5000 },
    );
  }, [base]);
  return location;
}

const stampNow = (line2: string) => [
  `${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · ${fmtTime(nowMinutes())}`,
  line2,
];

function FlowFrame({
  kicker,
  title,
  worker,
  steps,
  stepIndex,
  done,
  onClose,
  children,
}: {
  kicker: string;
  title: string;
  worker?: CoreWorker | null;
  steps: { key: string; label: string; icon: typeof QrCode }[];
  stepIndex: number;
  done: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useLang();
  return (
    <div className="anim-fade fixed inset-0 z-50 flex flex-col bg-hero text-on-hero sm:items-center sm:justify-center sm:bg-black/70 sm:p-4 sm:backdrop-blur-sm">
      <div className="relative flex h-full w-full flex-col bg-hero sm:max-h-[94dvh] sm:max-w-[460px] sm:overflow-hidden sm:rounded-[34px] sm:shadow-2xl sm:ring-1 sm:ring-white/10">
        <header className="flex items-center justify-between gap-3 px-5 pb-3 pt-5">
          <div className="flex min-w-0 items-center gap-3">
            {worker ? <Avatar name={worker.name} role={worker.role} size={38} photo={worker.avatarPhoto} /> : null}
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-gold">{kicker}</p>
              <p className="truncate text-[16px] font-semibold tracking-tight">{worker ? worker.name : title}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <LanguageSelect dark compact />
            {!done && (
              <button
                type="button"
                onClick={onClose}
                aria-label={t("Cancel", "Kanselahin")}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-on-hero/10 hover:bg-on-hero/15"
              >
                <X size={18} />
              </button>
            )}
          </div>
        </header>
        {!done && (
          <div className="flex gap-1.5 px-5">
            {steps.map((s, i) => {
              const complete = i < stepIndex;
              const active = i === stepIndex;
              return (
                <div key={s.key} className="flex-1">
                  <div className={cx("h-1 rounded-full transition-colors", complete ? "bg-gold" : active ? "bg-on-hero" : "bg-on-hero/15")} />
                  <p className={cx("mt-1.5 flex items-center gap-1 text-[11px] font-medium", complete ? "text-gold" : active ? "text-on-hero" : "text-on-hero/55")}>
                    {complete ? <Check size={11} /> : <s.icon size={11} />} {s.label}
                  </p>
                </div>
              );
            })}
          </div>
        )}
        <div className="no-scrollbar flex flex-1 flex-col overflow-y-auto px-5 pb-7 pt-5">{children}</div>
      </div>
    </div>
  );
}

function StepHeading({ title, body }: { title: string; body: string }) {
  return (
    <div className="mb-4">
      <h2 className="text-[22px] font-semibold leading-tight tracking-tight">{title}</h2>
      <p className="mt-1.5 text-[13px] text-on-hero/72">{body}</p>
    </div>
  );
}

export function CoreClockFlow({
  initialMode = "auto",
  presetWorker,
  lockToWorker,
  isSelfPortal,
  onClose,
}: {
  initialMode?: "auto" | ClockMode;
  presetWorker?: CoreWorker;
  lockToWorker?: boolean;
  isSelfPortal?: boolean;
  onClose: () => void;
}) {
  const { settings, core, query, call } = useStore();
  const { lang, t } = useLang();
  const skipQr = Boolean((isSelfPortal || lockToWorker) && presetWorker);
  const resolvedInitMode: ClockMode =
    initialMode === "auto"
      ? presetWorker
        ? (() => {
            const rec = core.attendance.find((a) => a.workerId === presetWorker.id && a.date === todayKey());
            if (!rec) return "in";
            return rec.timeOut == null ? "out" : "resume";
          })()
        : "in"
      : initialMode;

  const [mode, setMode] = useState<ClockMode>(resolvedInitMode);
  const [allowChoiceAfterQr, setAllowChoiceAfterQr] = useState(false);
  const [step, setStep] = useState<FlowStep>(skipQr ? "face" : "qr");
  const [worker, setWorker] = useState<CoreWorker | null>(skipQr ? presetWorker ?? null : null);
  const [face, setFace] = useState<FaceResult | null>(null);
  const [ceoPin, setCeoPin] = useState("");
  const [sitePhoto, setSitePhoto] = useState("");
  const [lateReason, setLateReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [doneTime, setDoneTime] = useState(0);
  const [doneMins, setDoneMins] = useState(0);
  const [doneLate, setDoneLate] = useState(false);

  useEffect(() => {
    void ensureFaceModels().catch(() => {});
  }, []);

  const location = useOfficeLocation(settings.officeAddress || t("Main Office", "Punong Opisina"));
  const needsPin = Boolean(worker?.isCeo);
  const needsPhoto = mode === "in" || mode === "out";

  const steps = [
    ...(!skipQr ? [{ key: "qr", label: t("QR badge", "QR badge"), icon: QrCode }] : []),
    { key: "face", label: "Face ID", icon: ScanFace },
    ...(needsPin ? [{ key: "pin", label: "CEO PIN", icon: KeyRound }] : []),
    ...(needsPhoto ? [{ key: "photo", label: t("Location", "Lokasyon"), icon: Camera }] : []),
    { key: "confirm", label: t("Confirm", "Kumpirma"), icon: Check },
  ];
  const stepIndex = steps.findIndex((s) => s.key === step);
  const today = todayKey();
  const now = nowMinutes();
  const isLate = worker ? coreStatusFor(worker, now, settings.graceMinutes) === "late" : false;
  const stamp = () => stampNow(`${worker?.employeeNo ?? ""} · ${settings.stationCode} · ${mode.toUpperCase()}`);

  const nextAfterPin = () => {
    if (needsPhoto) setStep("photo");
    else setStep("confirm");
  };

  const submit = async () => {
    if (!worker || !face) return;
    setBusy(true);
    setError("");
    const time = nowMinutes();
    try {
      if (mode === "resume") {
        await call("/api/core/resume", "POST", {
          workerId: worker.id,
          ceoPin: ceoPin || undefined,
          captureMode: face.mode,
          liveDescriptor: face.liveDescriptor,
          livenessProof: face.livenessProof,
        });
        onClose();
        return;
      }

      if (mode === "in") {
        await call("/api/core/clock-in", "POST", {
          workerId: worker.id,
          date: today,
          time,
          facePhoto: face.stampedImg,
          faceScore: face.score,
          captureMode: face.mode,
          sitePhoto,
          station: settings.stationCode,
          location,
          ceoPin: ceoPin || undefined,
          liveDescriptor: face.liveDescriptor,
          livenessProof: face.livenessProof,
          enrollDescriptor: face.enrolledDesc,
          enrollDescriptors: face.enrolledBank,
          lateReason: isLate && lateReason.trim() ? lateReason.trim() : undefined,
        });
        setDoneTime(time);
        setDoneLate(isLate);
        setStep("done");
        return;
      }

      if (mode === "out") {
        const res = await call<{ attendance: { timeIn: number | null; timeOut: number | null } }>("/api/core/clock-out", "POST", {
          workerId: worker.id,
          date: today,
          time,
          sitePhoto,
          note: note.trim() || undefined,
          captureMode: face.mode,
          ceoPin: ceoPin || undefined,
          liveDescriptor: face.liveDescriptor,
          livenessProof: face.livenessProof,
          enrollDescriptor: face.enrolledDesc,
          enrollDescriptors: face.enrolledBank,
          facePhoto: face.stampedImg,
        });
        const mins = res.attendance.timeIn != null ? coreWorkedMinutes(res.attendance as never, time) : 0;
        setDoneTime(time);
        setDoneMins(mins);
        setStep("done");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Could not complete request", "Hindi makumpleto ang request"));
    } finally {
      setBusy(false);
    }
  };

  const title =
    mode === "in"
      ? t("Clock in", "Mag-time in")
      : mode === "out"
        ? t("Clock out", "Mag-time out")
        : t("Open workspace", "Buksan ang portal");

  return (
    <FlowFrame
      kicker={`ARC-CORE · ${title}`}
      title={t("Scan ID badge", "I-scan ang ID badge")}
      worker={worker}
      steps={steps}
      stepIndex={stepIndex}
      done={step === "done"}
      onClose={onClose}
    >
      {step === "qr" && (
        <CoreQrStep
          expectedWorkerId={lockToWorker ? presetWorker?.id : undefined}
          onVerify={async (code) => {
            const res = await query<{ worker: CoreWorker; todayClockedIn: boolean; todayClockedOut: boolean }>("/api/core/verify-badge", {
              code,
              expectedWorkerId: lockToWorker ? presetWorker?.id : undefined,
            });
            if (initialMode === "in" && res.todayClockedIn) {
              throw new Error(t(`${res.worker.name} already clocked in today.`, `Naka-time in na si ${res.worker.name} ngayong araw.`));
            }
            if (initialMode === "out") {
              if (!res.todayClockedIn) throw new Error(t(`${res.worker.name} has not clocked in today.`, `Hindi pa naka-time in si ${res.worker.name} ngayong araw.`));
              if (res.todayClockedOut) throw new Error(t(`${res.worker.name} already clocked out today.`, `Naka-time out na si ${res.worker.name} ngayong araw.`));
            }
            if (initialMode === "resume" && !res.todayClockedIn) {
              throw new Error(t("You must clock in first today before opening your workspace.", "Mag-time in muna bago buksan ang iyong workspace."));
            }
            let nextMode: ClockMode = initialMode === "auto" ? "in" : initialMode;
            if (initialMode === "auto") {
              if (res.todayClockedIn && !res.todayClockedOut) {
                nextMode = "out";
                setAllowChoiceAfterQr(true);
              } else if (res.todayClockedIn && res.todayClockedOut) {
                nextMode = "resume";
                setAllowChoiceAfterQr(false);
              } else {
                nextMode = "in";
                setAllowChoiceAfterQr(false);
              }
            }
            setMode(nextMode);
            return res.worker;
          }}
          onDone={(w) => {
            setWorker(w);
            setStep("face");
          }}
        />
      )}

      {step === "face" && worker && (
        <CoreFaceStep
          worker={worker}
          stamp={stamp}
          onCancel={onClose}
          onDone={(r) => {
            setFace(r);
            if (worker.isCeo) setStep("pin");
            else if (mode === "in" || mode === "out") setStep("photo");
            else setStep("confirm");
          }}
        />
      )}

      {step === "pin" && worker && (
        <CorePinStep
          worker={worker}
          onVerify={async (pin) => {
            await query("/api/auth/verify-ceo-pin", { pin });
            setCeoPin(pin);
            nextAfterPin();
          }}
        />
      )}

      {step === "photo" && worker && (
        <CorePhotoStep
          title={mode === "in" ? t("Office arrival photo", "Larawan sa pagdating sa opisina") : t("Checkout photo", "Larawan sa pag-alis")}
          body={
            mode === "in"
              ? t("Take a quick photo at your desk or office entrance for verification.", "Kumuha ng mabilis na larawan sa iyong mesa o pasukan ng opisina para sa beripikasyon.")
              : t("Take a quick checkout photo before wrapping up your shift.", "Kumuha ng mabilis na larawan bago tapusin ang iyong shift.")
          }
          label={mode === "in" ? "TIME IN" : "TIME OUT"}
          stamp={stamp}
          location={location}
          onDone={(img) => {
            setSitePhoto(img);
            setStep("confirm");
          }}
        />
      )}

      {step === "confirm" && worker && face && (
        <>
          <StepHeading
            title={
              mode === "in"
                ? t("Confirm clock in", "Kumpirmahin ang time in")
                : mode === "out"
                  ? t("Confirm clock out", "Kumpirmahin ang time out")
                  : t("Enter workspace", "Pumasok sa portal")
            }
            body={t("Biometrics verified. Review the summary below.", "Na-verify ang biometrics. Suriin ang buod sa ibaba.")}
          />

          {allowChoiceAfterQr && (
            <div className="mb-4 grid grid-cols-2 gap-2 rounded-2xl bg-on-hero/[0.08] p-1.5">
              <button
                type="button"
                onClick={() => {
                  setMode("out");
                  if (!sitePhoto) setStep("photo");
                }}
                className={cx(
                  "flex items-center justify-center gap-1.5 rounded-xl py-2 text-[12px] font-semibold transition",
                  mode === "out" ? "bg-gold text-on-accent" : "text-on-hero/75",
                )}
              >
                <LogOut size={13} /> {t("Clock out", "Mag-time out")}
              </button>
              <button
                type="button"
                onClick={() => setMode("resume")}
                className={cx(
                  "flex items-center justify-center gap-1.5 rounded-xl py-2 text-[12.5px] font-semibold transition",
                  mode === "resume" ? "bg-gold text-on-accent" : "text-on-hero/75",
                )}
              >
                <LogIn size={13} /> {t("Open workspace", "Buksan ang portal")}
              </button>
            </div>
          )}

          <div className="rounded-[22px] border border-white/10 bg-on-hero/[0.06] p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-on-hero/70">
                {mode === "resume" ? t("Workspace sign-in", "Pagpasok sa portal") : mode === "in" ? t("Time in", "Time in") : t("Time out", "Time out")}
              </p>
              <RoleTag role={worker.role} dark />
            </div>
            <p className="mt-1 font-mono text-[42px] font-medium leading-none tracking-tight">{fmtTime(nowMinutes())}</p>
            <p className="mt-2 text-[13px] text-on-hero/75">
              {translateCoreRole(worker.role, lang)} · {t("Shift", "Shift")} {fmtTime(worker.shiftStart)} – {fmtTime(worker.shiftEnd)}
            </p>
            {mode === "in" && (
              <span
                className={cx(
                  "mt-3 inline-block rounded-lg px-2.5 py-1 text-[12px] font-semibold",
                  isLate ? "bg-clay/25 text-[#eaa98a]" : "bg-gold/25 text-gold",
                )}
              >
                {isLate
                  ? `${t("Late", "Huli / Late")} (${Math.max(1, nowMinutes() - worker.shiftStart)} min)`
                  : t("On time", "Nasa oras")}
              </span>
            )}
          </div>

          <div className={cx("mt-3 grid gap-2", sitePhoto && mode !== "resume" ? "grid-cols-2" : "grid-cols-1")}>
            <div className="relative aspect-[3/4] overflow-hidden rounded-2xl border border-white/10 bg-on-hero/[0.07]">
              <img src={face.stampedImg} alt="Face ID" className="h-full w-full object-cover" />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-2.5 pt-6">
                <p className="flex items-center gap-1 text-[12.5px] font-semibold">
                  <Check size={13} className="text-gold" /> Face ID
                </p>
                <p className="text-[11px] text-on-hero/75">
                  {face.enrolledDesc
                    ? t("3D 5-sample enrolled", "Na-enroll ang 3D Face ID")
                    : face.score != null
                      ? `${face.score.toFixed(1)}% ${t("match", "tugma")}`
                      : t("Verified", "Na-verify")}
                </p>
              </div>
            </div>
            {sitePhoto && mode !== "resume" && (
              <button type="button" onClick={() => setStep("photo")} className="relative aspect-[3/4] overflow-hidden rounded-2xl border border-white/10 bg-on-hero/[0.07] text-left">
                <img src={sitePhoto} alt={t("Location proof", "Patunay ng lokasyon")} className="h-full w-full object-cover" />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-2.5 pt-6">
                  <p className="flex items-center gap-1 text-[12.5px] font-semibold">
                    <Check size={13} className="text-gold" /> {t("Location", "Lokasyon")}
                  </p>
                  <p className="text-[11px] text-on-hero/75">{t("Tap to retake", "Pindutin para ulitin")}</p>
                </div>
              </button>
            )}
          </div>

          {mode === "in" && isLate && (
            <label className="mt-4 block">
              <span className="text-[13px] font-medium text-on-hero/85">
                {t("Late reason (optional · files a late note for HR)", "Dahilan ng pagka-late (opsyonal)")}
              </span>
              <textarea
                value={lateReason}
                onChange={(e) => setLateReason(e.target.value)}
                rows={2}
                placeholder={t("e.g. Heavy traffic along EDSA", "hal. Matinding trapik sa daan")}
                className="mt-1.5 w-full rounded-2xl border border-white/10 bg-on-hero/[0.07] px-3.5 py-2.5 text-[14px] placeholder:text-on-hero/40"
              />
            </label>
          )}

          {mode === "out" && (
            <label className="mt-4 block">
              <span className="text-[13px] font-medium text-on-hero/85">
                {worker.role === "ojt"
                  ? t("Daily OJT shift summary (optional)", "Buod ng OJT ngayong araw (opsyonal)")
                  : t("End-of-day note (optional)", "Tala sa pagtatapos ng araw (opsyonal)")}
              </span>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                placeholder={t("Tasks finished today…", "Mga natapos na gawain ngayon…")}
                className="mt-1.5 w-full rounded-2xl border border-white/10 bg-on-hero/[0.07] px-3.5 py-2.5 text-[14px] placeholder:text-on-hero/40"
              />
            </label>
          )}

          {error && <p className="mt-3 rounded-xl bg-clay/25 px-3.5 py-2.5 text-[13px] text-[#eaa98a]">{error}</p>}

          <div className="mt-auto pt-6">
            <PrimaryButton tone="gold" disabled={busy} onClick={submit}>
              {busy
                ? t("Submitting…", "Isinusumite…")
                : mode === "in"
                  ? t("Confirm Clock In", "Kumpirmahin ang Time In")
                  : mode === "out"
                    ? t("Confirm Clock Out", "Kumpirmahin ang Time Out")
                    : t("Open My Workspace", "Buksan ang Aking Portal")}
            </PrimaryButton>
          </div>
        </>
      )}

      {step === "done" && worker && (
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <div className="relative grid h-28 w-28 place-items-center">
            <span className="anim-pulse-ring absolute inset-0 rounded-full bg-gold/40" />
            <span className="relative grid h-24 w-24 place-items-center rounded-full bg-gold text-on-accent">
              <Check size={44} strokeWidth={2.6} />
            </span>
          </div>
          <p className="mt-8 font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-gold">
            {worker.name} · {mode === "in" ? "TIME IN" : "TIME OUT"}
          </p>
          <p className="mt-2 font-mono text-[46px] font-semibold leading-none tracking-tight">{fmtTime(doneTime)}</p>
          <p className="mt-3 max-w-[320px] text-[14.5px] text-on-hero/80">
            {mode === "in"
              ? doneLate
                ? t("Clocked in (marked late).", "Naka-time in na (namarkahang late).")
                : t("Clocked in on time. Have a productive day.", "Naka-time in sa tamang oras. Magandang araw sa trabaho.")
              : doneMins > 0
                ? t(`Clocked out after ${fmtHours(doneMins)} today.`, `Naka-time out na pagkatapos ng ${fmtHours(doneMins)} ngayong araw.`)
                : t("Clocked out for today.", "Naka-time out na para ngayong araw.")}
          </p>
          <div className="mt-auto w-full pt-8">
            <PrimaryButton tone="gold" onClick={onClose}>
              {t("Continue", "Magpatuloy")}
            </PrimaryButton>
          </div>
        </div>
      )}
    </FlowFrame>
  );
}

function CoreQrStep({
  expectedWorkerId,
  onVerify,
  onDone,
}: {
  expectedWorkerId?: string;
  onVerify: (code: string) => Promise<CoreWorker>;
  onDone: (w: CoreWorker) => void;
}) {
  const { t } = useLang();
  const cam = useCamera("environment");
  const fileRef = useRef<HTMLInputElement>(null);
  const [found, setFound] = useState<CoreWorker | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const lastTriedRef = useRef("");
  const checkingRef = useRef(false);

  const handleCode = async (raw: string) => {
    const clean = raw.trim();
    if (!clean || checkingRef.current || found) return;
    checkingRef.current = true;
    setChecking(true);
    setError("");
    try {
      const w = await onVerify(clean);
      if (expectedWorkerId && w.id !== expectedWorkerId) {
        throw new Error(t(`That badge belongs to ${w.name}.`, `Ang badge na iyan ay kay ${w.name}.`));
      }
      setFound(w);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Invalid badge", "Hindi valid na badge"));
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  };

  useEffect(() => {
    if (cam.state !== "live" || found) return;
    let cancelled = false;
    let busy = false;
    const loop = setInterval(async () => {
      if (cancelled || busy || !cam.videoRef.current) return;
      busy = true;
      try {
        const decoded = await decodeQrFromVideo(cam.videoRef.current);
        if (decoded && decoded !== lastTriedRef.current && !cancelled) {
          lastTriedRef.current = decoded;
          await handleCode(decoded);
          setTimeout(() => {
            lastTriedRef.current = "";
          }, 2500);
        }
      } finally {
        busy = false;
      }
    }, 220);
    return () => {
      cancelled = true;
      clearInterval(loop);
    };
  }, [cam.state, found]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!found) return;
    const timer = setTimeout(() => onDone(found), 750);
    return () => clearTimeout(timer);
  }, [found]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <StepHeading
        title={t("Scan office ID badge", "I-scan ang office ID badge")}
        body={t(
          "Hold your ARC-CORE QR badge inside the frame, upload a badge photo, or enter your Employee ID.",
          "Itapat ang iyong ARC-CORE QR badge sa frame, mag-upload ng larawan, o ilagay ang Employee ID.",
        )}
      />
      <CameraFeed cam={cam} className="aspect-square w-full rounded-[26px]">
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/25">
          <div className="relative h-48 w-48">
            {[
              "left-0 top-0 border-l-[3px] border-t-[3px] rounded-tl-xl",
              "right-0 top-0 border-r-[3px] border-t-[3px] rounded-tr-xl",
              "left-0 bottom-0 border-l-[3px] border-b-[3px] rounded-bl-xl",
              "right-0 bottom-0 border-r-[3px] border-b-[3px] rounded-br-xl",
            ].map((c) => (
              <span key={c} className={cx("absolute h-10 w-10 transition-colors", c, found ? "border-gold" : error ? "border-clay" : "border-on-hero")} />
            ))}
            {!found && cam.state === "live" && (
              <span
                className="anim-scan absolute inset-x-3 top-3 h-0.5 rounded-full bg-gold shadow-[0_0_18px_4px_rgba(224,170,98,0.55)]"
                style={{ ["--scan-distance" as string]: "164px" }}
              />
            )}
            {found && (
              <div className="anim-fade absolute inset-0 grid place-items-center">
                <div className="grid h-16 w-16 place-items-center rounded-full bg-gold text-on-accent">
                  <Check size={30} strokeWidth={3} />
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="absolute inset-x-3 bottom-3 rounded-2xl bg-black/65 px-3.5 py-2.5 text-[12.5px] backdrop-blur">
          {found ? (
            <span className="flex items-center gap-2 text-gold">
              <ShieldCheck size={15} /> {t("Verified", "Na-verify")} · <span className="font-mono">{found.employeeNo}</span>
            </span>
          ) : error ? (
            <span className="flex items-center gap-2 text-[#eaa98a]">
              <ShieldAlert size={15} className="shrink-0" /> {error}
            </span>
          ) : (
            <span className="text-on-hero/85">
              {checking
                ? t("Checking badge…", "Sinusuri ang badge…")
                : cam.state === "live"
                  ? t("Scanning for ARC-CORE badge…", "Naghahanap ng ARC-CORE badge…")
                  : t("Scan badge photo or enter Employee ID", "Mag-upload ng larawan ng badge o ilagay ang ID")}
            </span>
          )}
        </div>
      </CameraFeed>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setError("");
          const decoded = await decodeQrFromFile(f).catch(() => null);
          if (!decoded) {
            setError(t("No QR code detected in image.", "Walang QR code na nakita sa larawan."));
            return;
          }
          await handleCode(decoded);
        }}
      />

      {!found && (
        <div className="mt-4 space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={checking}
              onClick={() => fileRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded-full bg-on-hero/10 px-3 py-2.5 text-[12px] font-medium text-on-hero/90 hover:bg-on-hero/15"
            >
              <ImageUp size={14} /> {t("Scan badge image", "Larawan ng badge")}
            </button>
            <button
              type="button"
              onClick={() => setShowManual((s) => !s)}
              className="flex items-center justify-center gap-1.5 rounded-full bg-on-hero/10 px-3 py-2.5 text-[12px] font-medium text-on-hero/90 hover:bg-on-hero/15"
            >
              <Keyboard size={14} /> {t("Enter Employee ID", "Ilagay ang Employee ID")}
            </button>
          </div>
          {showManual && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCode(manualCode);
              }}
              className="anim-fade flex gap-2"
            >
              <input
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value.toUpperCase())}
                placeholder={t("e.g. FT-0231 or OJ-0317", "hal. FT-0231 o OJ-0317")}
                className="min-w-0 flex-1 rounded-full bg-on-hero/10 px-4 py-2.5 font-mono text-[13px] text-on-hero placeholder:text-on-hero/40 focus:ring-1 focus:ring-gold"
              />
              <button
                type="submit"
                disabled={!manualCode.trim() || checking}
                className="rounded-full bg-gold px-5 py-2.5 text-[13px] font-semibold text-on-accent disabled:opacity-40"
              >
                {checking ? "…" : t("Verify", "I-verify")}
              </button>
            </form>
          )}
        </div>
      )}
    </>
  );
}

function CoreFaceStep({
  worker,
  stamp,
  onCancel,
  onDone,
}: {
  worker: CoreWorker;
  stamp: () => string[];
  onCancel: () => void;
  onDone: (r: FaceResult) => void;
}) {
  const { settings } = useStore();
  const { lang, t } = useLang();
  const cam = useCamera("user");
  const [modelsLoading, setModelsLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState("Look straight inside the oval…");
  const [progress, setProgress] = useState(0);
  const [liveSimilarity, setLiveSimilarity] = useState<number | null>(null);
  const [mismatchError, setMismatchError] = useState("");
  const [matched, setMatched] = useState(false);
  const [stage, setStage] = useState<LivenessStage>("align");
  const [challenges, setChallenges] = useState<[LivenessAction, LivenessAction]>(() => generateLivenessChallenges());

  const hasEnrolledFace = hasEnrolledBiometrics(worker);
  const canEnrollNow = !hasEnrolledFace && settings.autoEnrollFirstClock;
  const blockedUnenrolled = !hasEnrolledFace && settings.requireFaceMatch && !canEnrollNow;
  const livenessRequired = settings.requireLiveness !== false;

  const stageRef = useRef<LivenessStage>("align");
  const challengesRef = useRef<[LivenessAction, LivenessAction]>(challenges);
  const baselinePoseRef = useRef<FacePoseMetrics | null>(null);
  const lastPoseRef = useRef<FacePoseMetrics | null>(null);
  const anchorDescRef = useRef<number[] | null>(null);
  const prevDescRef = useRef<number[] | null>(null);
  const startedAtRef = useRef(0);
  const frameCountRef = useRef(0);
  const missingHitsRef = useRef(0);
  const spoofTrapHitsRef = useRef(0);
  const maxParallaxRef = useRef(0);
  const maxNoseDepthRef = useRef(0);
  const maxNonRigidRef = useRef(0);
  const matchHitsRef = useRef(0);
  const lockMissesRef = useRef(0);
  const scoreSumRef = useRef(0);
  const enrollSamplesRef = useRef<number[][]>([]);
  const firedRef = useRef(false);
  const busyRef = useRef(false);
  const liveRef = useRef({ cam, stamp, onDone });
  liveRef.current = { cam, stamp, onDone };

  const restartChallenge = (errMsg?: string, statusText = "Look straight inside the oval…") => {
    const fresh = generateLivenessChallenges();
    challengesRef.current = fresh;
    setChallenges(fresh);
    stageRef.current = "align";
    setStage("align");
    baselinePoseRef.current = null;
    lastPoseRef.current = null;
    anchorDescRef.current = null;
    prevDescRef.current = null;
    startedAtRef.current = 0;
    frameCountRef.current = 0;
    missingHitsRef.current = 0;
    spoofTrapHitsRef.current = 0;
    maxParallaxRef.current = 0;
    maxNoseDepthRef.current = 0;
    maxNonRigidRef.current = 0;
    matchHitsRef.current = 0;
    lockMissesRef.current = 0;
    scoreSumRef.current = 0;
    enrollSamplesRef.current = [];
    setProgress(0);
    if (errMsg) setMismatchError(errMsg);
    setStatusMsg(statusText);
  };

  useEffect(() => {
    let alive = true;
    ensureFaceModels()
      .then(() => {
        if (alive) setModelsLoading(false);
      })
      .catch(() => {
        if (alive) {
          setModelsLoading(false);
          setStatusMsg("Biometric model unavailable.");
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (modelsLoading || blockedUnenrolled || cam.state !== "live" || firedRef.current) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      const { cam: liveCam, stamp: liveStamp, onDone: finishCb } = liveRef.current;
      if (cancelled || busyRef.current || firedRef.current) return;
      busyRef.current = true;
      try {
        if (!liveCam.videoRef.current) return;
        const curStage = stageRef.current;
        const inTurnStage = livenessRequired && (curStage === "challenge-0" || curStage === "challenge-1");
        const res = await analyzeFaceFrame(liveCam.videoRef.current, {
          allowTurnedPose: inTurnStage,
          facing: liveCam.facing,
        });
        if (cancelled || firedRef.current) return;

        if (!res.ok || !res.descriptor || !res.pose) {
          if (res.reason === "spoof-detected" || res.reason === "multiple-faces") {
            restartChallenge(res.hint, res.hint);
          } else {
            if (curStage !== "align") {
              missingHitsRef.current += 1;
              if (missingHitsRef.current > 4) {
                restartChallenge(undefined, "Face lost — look straight inside the oval to restart");
                return;
              }
            }
            setStatusMsg(res.hint);
          }
          return;
        }
        missingHitsRef.current = 0;

        if (livenessRequired) {
          if (curStage === "align") {
            if (hasEnrolledFace && settings.requireFaceMatch) {
              const pre = verifyFaceAgainstProfile(
                res.descriptor,
                worker.faceDescriptor,
                worker.faceDescriptors,
                settings.faceStrictness || "strict",
              );
              setLiveSimilarity(pre.similarityPct);
              if (!pre.matched) {
                setProgress(0);
                setMismatchError(`Access denied — face does not match ${worker.name.split(" ")[0]}'s biometric profile (${pre.similarityPct}%).`);
                return;
              }
            }
            setMismatchError("");
            baselinePoseRef.current = res.pose;
            lastPoseRef.current = res.pose;
            anchorDescRef.current = res.descriptor;
            prevDescRef.current = res.descriptor;
            startedAtRef.current = Date.now();
            frameCountRef.current = 1;
            maxParallaxRef.current = 0;
            maxNoseDepthRef.current = 0;
            maxNonRigidRef.current = 0;
            spoofTrapHitsRef.current = 0;
            matchHitsRef.current = 0;
            scoreSumRef.current = 0;
            if (canEnrollNow) enrollSamplesRef.current = [res.descriptor];
            stageRef.current = "challenge-0";
            setStage("challenge-0");
            setProgress(22);
            setStatusMsg(`Step 1/2: ${LIVENESS_ACTION_META[challengesRef.current[0]].prompt}`);
            return;
          }

          if (startedAtRef.current && Date.now() - startedAtRef.current > 18000) {
            restartChallenge("Liveness check timed out — please try again");
            return;
          }

          if (lastPoseRef.current && anchorDescRef.current) {
            const track = isConsistentLiveTrack(lastPoseRef.current, res.pose, anchorDescRef.current, res.descriptor, prevDescRef.current ?? undefined);
            if (!track.ok) {
              if (track.frozen) {
                setMismatchError(track.reason || "Static image detected — move naturally");
                return;
              }
              restartChallenge(track.reason);
              return;
            }
          }
          lastPoseRef.current = res.pose;
          prevDescRef.current = res.descriptor;
          frameCountRef.current += 1;

          if ((curStage === "challenge-0" || curStage === "challenge-1") && baselinePoseRef.current) {
            const cIdx = curStage === "challenge-0" ? 0 : 1;
            const action = challengesRef.current[cIdx];
            const ev = evaluateLivenessAction(action, res.pose, baselinePoseRef.current);
            maxParallaxRef.current = Math.max(maxParallaxRef.current, ev.jawDelta);
            maxNoseDepthRef.current = Math.max(maxNoseDepthRef.current, ev.noseDelta);
            maxNonRigidRef.current = Math.max(maxNonRigidRef.current, ev.nonRigidDelta);

            if (ev.spoofTrap) {
              spoofTrapHitsRef.current += 1;
              if (spoofTrapHitsRef.current >= 3) {
                restartChallenge("Flat 2D photo or screen detected — present your real 3D face.", "Flat image rejected");
                return;
              }
            } else {
              spoofTrapHitsRef.current = 0;
              setMismatchError("");
            }

            if (ev.satisfied) {
              if (canEnrollNow) {
                const check = isConsistentEnrollmentSample(res.descriptor, enrollSamplesRef.current, true);
                if (check.valid) enrollSamplesRef.current = [...enrollSamplesRef.current, res.descriptor];
              }
              if (cIdx === 0) {
                stageRef.current = "challenge-1";
                setStage("challenge-1");
                setProgress(58);
                setStatusMsg(`Step 2/2: ${LIVENESS_ACTION_META[challengesRef.current[1]].prompt}`);
              } else {
                stageRef.current = "lock";
                setStage("lock");
                setProgress(78);
                setStatusMsg("Look straight ahead to confirm identity…");
              }
            } else {
              setStatusMsg(`Step ${cIdx + 1}/2: ${LIVENESS_ACTION_META[action].prompt}`);
            }
            return;
          }

          const buildProof = (): LivenessProof => ({
            passed: true,
            challenges: [...challengesRef.current],
            parallaxDelta: Number(maxParallaxRef.current.toFixed(4)),
            noseDepthDelta: Number(maxNoseDepthRef.current.toFixed(4)),
            nonRigidDelta: Number(maxNonRigidRef.current.toFixed(4)),
            frameCount: frameCountRef.current,
            durationMs: Math.max(750, Date.now() - startedAtRef.current),
            passiveClean: true,
          });

          if (hasEnrolledFace && settings.requireFaceMatch) {
            const cmp = verifyFaceAgainstProfile(
              res.descriptor,
              worker.faceDescriptor,
              worker.faceDescriptors,
              settings.faceStrictness || "strict",
            );
            setLiveSimilarity(cmp.similarityPct);
            if (!cmp.matched) {
              matchHitsRef.current = 0;
              scoreSumRef.current = 0;
              lockMissesRef.current += 1;
              if (lockMissesRef.current >= 3) {
                restartChallenge(`Access denied — face does not match ${worker.name.split(" ")[0]}'s biometric profile (${cmp.similarityPct}%).`);
              } else {
                setStatusMsg("Hold steady looking straight at the camera…");
              }
              return;
            }
            lockMissesRef.current = 0;
            setMismatchError("");
            matchHitsRef.current += 1;
            scoreSumRef.current += cmp.similarityPct;
            setProgress(Math.min(100, 78 + matchHitsRef.current * 11));
            setStatusMsg(`Biometric lock ${matchHitsRef.current}/${REQUIRED_VERIFY_CONSECUTIVE} (${cmp.similarityPct}%)…`);

            if (matchHitsRef.current >= REQUIRED_VERIFY_CONSECUTIVE && !firedRef.current) {
              firedRef.current = true;
              const avgPct = Math.round((scoreSumRef.current / matchHitsRef.current) * 10) / 10;
              setLiveSimilarity(avgPct);
              setMatched(true);
              setProgress(100);
              const img = liveCam.capture(liveStamp(), `● 3D LIVE FACE ID · ${avgPct}% MATCH`);
              const proof = buildProof();
              setTimeout(() => finishCb({ stampedImg: img, score: avgPct, liveDescriptor: res.descriptor, livenessProof: proof, mode: "live" }), 700);
            }
            return;
          }

          if (canEnrollNow) {
            const check = isConsistentEnrollmentSample(res.descriptor, enrollSamplesRef.current, false);
            if (!check.valid) {
              setStatusMsg(check.reason || "Hold steady straight ahead…");
              return;
            }
            enrollSamplesRef.current = [...enrollSamplesRef.current, res.descriptor];
            const c = enrollSamplesRef.current.length;
            setProgress(Math.min(100, 78 + Math.round(((c - 3) / 2) * 22)));
            setStatusMsg(`Finalizing 3D Face ID enrollment (${c}/5)…`);
            if (c >= 5 && !firedRef.current) {
              firedRef.current = true;
              setMatched(true);
              setProgress(100);
              const bank = enrollSamplesRef.current.slice(0, 5);
              const medoid = selectMedoidDescriptor([bank[0], bank[3], bank[4]]);
              const cleanImg = liveCam.captureClean();
              const stampedImg = liveCam.capture(liveStamp(), "● 3D 5-SAMPLE FACE ID ENROLLED");
              const proof = buildProof();
              setTimeout(
                () =>
                  finishCb({
                    stampedImg,
                    cleanImg,
                    score: 100,
                    liveDescriptor: medoid,
                    livenessProof: proof,
                    enrolledDesc: medoid,
                    enrolledBank: bank,
                    mode: "live",
                  }),
                700,
              );
            }
            return;
          }

          matchHitsRef.current += 1;
          setProgress(Math.min(100, 78 + matchHitsRef.current * 11));
          if (matchHitsRef.current >= 2 && !firedRef.current) {
            firedRef.current = true;
            setMatched(true);
            setProgress(100);
            const stampedImg = liveCam.capture(liveStamp(), "● 3D LIVE FACE CAPTURE");
            const proof = buildProof();
            setTimeout(() => finishCb({ stampedImg, liveDescriptor: res.descriptor, livenessProof: proof, mode: "live" }), 700);
          }
          return;
        }

        if (hasEnrolledFace && settings.requireFaceMatch) {
          const cmp = verifyFaceAgainstProfile(
            res.descriptor,
            worker.faceDescriptor,
            worker.faceDescriptors,
            settings.faceStrictness || "strict",
          );
          setLiveSimilarity(cmp.similarityPct);
          if (cmp.matched) {
            setMismatchError("");
            matchHitsRef.current += 1;
            scoreSumRef.current += cmp.similarityPct;
            setProgress(Math.min(100, matchHitsRef.current * 50));
            if (matchHitsRef.current >= REQUIRED_VERIFY_CONSECUTIVE && !firedRef.current) {
              firedRef.current = true;
              const avgPct = Math.round((scoreSumRef.current / matchHitsRef.current) * 10) / 10;
              setLiveSimilarity(avgPct);
              setMatched(true);
              const img = liveCam.capture(liveStamp(), `● FACE ID VERIFIED · ${avgPct}% MATCH`);
              setTimeout(() => finishCb({ stampedImg: img, score: avgPct, liveDescriptor: res.descriptor, mode: "live" }), 700);
            }
          } else {
            matchHitsRef.current = 0;
            scoreSumRef.current = 0;
            setProgress(0);
            setMismatchError(`Access denied — face mismatch (${cmp.similarityPct}%).`);
          }
        } else if (canEnrollNow) {
          const check = isConsistentEnrollmentSample(res.descriptor, enrollSamplesRef.current);
          if (!check.valid) return setStatusMsg(check.reason || "Hold steady…");
          enrollSamplesRef.current = [...enrollSamplesRef.current, res.descriptor];
          const c = enrollSamplesRef.current.length;
          setProgress(Math.round((c / 5) * 100));
          if (c >= 5 && !firedRef.current) {
            firedRef.current = true;
            setMatched(true);
            const medoid = selectMedoidDescriptor(enrollSamplesRef.current);
            const cleanImg = liveCam.captureClean();
            const stampedImg = liveCam.capture(liveStamp(), "● 5-SAMPLE FACE ID ENROLLED");
            setTimeout(
              () =>
                finishCb({
                  stampedImg,
                  cleanImg,
                  score: 100,
                  liveDescriptor: medoid,
                  enrolledDesc: medoid,
                  enrolledBank: enrollSamplesRef.current,
                  mode: "live",
                }),
              700,
            );
          }
        } else {
          matchHitsRef.current += 1;
          setProgress(Math.min(100, matchHitsRef.current * 50));
          if (matchHitsRef.current >= 2 && !firedRef.current) {
            firedRef.current = true;
            setMatched(true);
            const stampedImg = liveCam.capture(liveStamp(), "● LIVE FACE CAPTURE");
            setTimeout(() => finishCb({ stampedImg, liveDescriptor: res.descriptor, mode: "live" }), 650);
          }
        }
      } finally {
        busyRef.current = false;
        if (!cancelled && !firedRef.current) {
          timer = setTimeout(() => {
            void tick();
          }, 90);
        }
      }
    };

    timer = setTimeout(() => {
      void tick();
    }, 60);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    modelsLoading,
    blockedUnenrolled,
    cam.state,
    livenessRequired,
    hasEnrolledFace,
    canEnrollNow,
    settings.requireFaceMatch,
    settings.faceStrictness,
    worker.faceDescriptor,
    worker.faceDescriptors,
    worker.name,
  ]);

  const allowFallback =
    cam.state === "unavailable" &&
    !settings.strictHardwareCamera &&
    !settings.requireFaceMatch &&
    !livenessRequired &&
    !hasEnrolledFace;

  if (blockedUnenrolled) {
    return (
      <div className="flex flex-1 flex-col justify-center">
        <div className="rounded-[28px] bg-clay/20 p-6 text-center ring-1 ring-clay/35">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-clay/25 text-[#eaa98a]">
            <ShieldAlert size={28} />
          </span>
          <h3 className="mt-4 text-[20px] font-semibold">
            {t("Biometric Face ID Not Enrolled", "Hindi Pa Naka-enroll ang Face ID")}
          </h3>
          <p className="mt-2 text-[13px] leading-relaxed text-on-hero/80">
            <strong>{worker.name}</strong>{" "}
            {t(
              "has no enrolled 3D Face ID yet. Ask the administrator to enroll biometrics first.",
              "ay wala pang naka-enroll na 3D Face ID. Magpa-enroll muna sa administrator.",
            )}
          </p>
          <PrimaryButton tone="gold" className="mt-6" onClick={onCancel}>
            {t("Close", "Isara")}
          </PrimaryButton>
        </div>
      </div>
    );
  }

  const activeAction: LivenessAction | null =
    livenessRequired && stage === "challenge-0"
      ? challenges[0]
      : livenessRequired && stage === "challenge-1"
        ? challenges[1]
        : null;
  const R = 46;
  const C = 2 * Math.PI * R;

  return (
    <>
      <StepHeading
        title={`${t("Verify", "I-verify si")} ${worker.name.split(" ")[0]}`}
        body={
          livenessRequired
            ? canEnrollNow && !hasEnrolledFace
              ? t(
                  "First scan — complete the 2-step 3D movement check to enroll 5-sample Face ID.",
                  "Unang scan — gawin ang 2-step na galaw para ma-enroll ang 5-sample Face ID.",
                )
              : t(
                  "Complete the 2-step live 3D movement check inside the oval.",
                  "Sundin ang 2-step na galaw sa loob ng bilog.",
                )
            : t("Center your face inside the oval.", "Igitna ang mukha sa loob ng bilog.")
        }
      />
      <CameraFeed cam={cam} className="aspect-[3/4] w-full rounded-[28px]">
        {cam.state === "live" && !modelsLoading && !matched && (
          <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex justify-center">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-gold px-3.5 py-1.5 text-[12px] font-semibold text-on-accent shadow-lg">
              {activeAction === "turn-left" && <ArrowLeft size={14} />}
              {activeAction === "smile" && <Smile size={14} />}
              {activeAction
                ? `${stage === "challenge-0" ? t("Step 1/2", "Hakbang 1/2") : t("Step 2/2", "Hakbang 2/2")} · ${livenessPrompt(activeAction, lang)}`
                : stage === "lock"
                  ? t("Look straight ahead to finish", "Tumingin nang diretso para matapos")
                  : t("Align straight inside oval", "Igitna ang mukha sa bilog")}
              {activeAction === "turn-right" && <ArrowRight size={14} />}
            </span>
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <svg viewBox="0 0 100 100" className="h-[78%] w-[78%]">
            <defs>
              <mask id="core-face-hole">
                <rect width="100" height="100" fill="white" />
                <ellipse cx="50" cy="48" rx="30" ry="38" fill="black" />
              </mask>
            </defs>
            <rect x="-50" y="-50" width="200" height="200" fill="rgba(13,8,11,0.55)" mask="url(#core-face-hole)" />
            <circle cx="50" cy="48" r={R} fill="none" stroke="rgba(246,235,220,0.16)" strokeWidth="1.2" />
            <circle
              cx="50"
              cy="48"
              r={R}
              fill="none"
              stroke={mismatchError ? "#b87153" : "#e0aa62"}
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - progress / 100)}
              transform="rotate(-90 50 48)"
            />
          </svg>
        </div>
        <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 rounded-2xl bg-black/65 px-3.5 py-2.5 text-[12px] backdrop-blur">
          {matched ? (
            <span className="flex items-center gap-2 text-gold">
              <ShieldCheck size={15} />
              {hasEnrolledFace
                ? `${t("3D Live Face verified", "Na-verify ang 3D Live Face")} · ${liveSimilarity ?? 97}%`
                : canEnrollNow
                  ? t("3D 5-sample Face ID enrolled", "Na-enroll ang 3D Face ID")
                  : t("3D live face verified", "Na-verify ang 3D live face")}
            </span>
          ) : modelsLoading ? (
            <span className="flex items-center gap-2 text-on-hero/85">
              <Loader2 size={14} className="animate-spin text-gold" /> {t("Loading Face ID…", "Nilo-load ang Face ID…")}
            </span>
          ) : mismatchError ? (
            <span className="flex items-center gap-2 text-[#eaa98a]">
              <ShieldAlert size={15} className="shrink-0" /> {translateFaceHint(mismatchError, lang)}
            </span>
          ) : cam.state === "unavailable" ? (
            <span className="text-[#eaa98a]">{t("Live camera required", "Kailangan ng live camera")}</span>
          ) : (
            <span className="text-on-hero/85">{translateFaceHint(statusMsg, lang)}</span>
          )}
          <span className="shrink-0 font-mono text-gold">{progress}%</span>
        </div>
      </CameraFeed>

      {allowFallback && (
        <div className="mt-4 rounded-2xl bg-on-hero/[0.08] p-4">
          <p className="text-[12px] text-on-hero/78">
            {t("No camera detected. Continue with an audit-flagged entry.", "Walang camera na nakita. Magpatuloy gamit ang audit-flagged entry.")}
          </p>
          <PrimaryButton
            tone="gold"
            className="mt-3"
            onClick={() => {
              if (firedRef.current) return;
              firedRef.current = true;
              onDone({ stampedImg: cam.capture(stamp(), "○ NO-CAMERA AUDIT FALLBACK"), mode: "fallback" });
            }}
          >
            {t("Continue with audit fallback", "Magpatuloy (audit fallback)")}
          </PrimaryButton>
        </div>
      )}
    </>
  );
}

function CorePinStep({ worker, onVerify }: { worker: CoreWorker; onVerify: (pin: string) => Promise<void> }) {
  const { t } = useLang();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await onVerify(pin);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : t("Incorrect passcode", "Maling passcode"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-1 flex-col">
      <StepHeading
        title={t("Executive verification", "Beripikasyon ng Ehekutibo")}
        body={t(
          `Enter the administrator passcode for ${worker.name} to confirm this shift event.`,
          `Ilagay ang passcode ng administrator para kay ${worker.name} upang makumpirma ang shift na ito.`,
        )}
      />
      <div className="rounded-[24px] bg-on-hero/[0.06] p-4">
        <label className="block">
          <span className="mb-1.5 block font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-on-hero/65">
            {t("Administrator Passcode", "Passcode ng Administrator")}
          </span>
          <input
            autoFocus
            type="password"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="••••"
            className={cx(inputCls, "border-on-hero/15 bg-on-hero/[0.06] text-on-hero placeholder:text-on-hero/40")}
          />
        </label>
        {err && <p className="mt-2 text-[12px] text-[#eaa98a]">{err}</p>}
      </div>
      <div className="mt-auto pt-6">
        <PrimaryButton type="submit" tone="gold" disabled={busy || pin.length < 4}>
          {busy ? t("Verifying…", "Sinusuri…") : t("Verify & continue", "I-verify at magpatuloy")}
        </PrimaryButton>
      </div>
    </form>
  );
}

function CorePhotoStep({
  title,
  body,
  label,
  stamp,
  location,
  onDone,
}: {
  title: string;
  body: string;
  label: string;
  stamp: () => string[];
  location: string;
  onDone: (img: string) => void;
}) {
  const { t } = useLang();
  const cam = useCamera("environment");
  const [shot, setShot] = useState("");
  return (
    <>
      <StepHeading title={title} body={body} />
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-[26px]">
        {shot ? (
          <img src={shot} alt={t("Captured", "Kuha")} className="anim-fade h-full w-full object-cover" />
        ) : (
          <CameraFeed cam={cam} className="h-full w-full">
            <div className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1 text-[10px] text-on-hero/85 backdrop-blur">
              <MapPin size={11} /> {location.split(" · ")[0]}
            </div>
          </CameraFeed>
        )}
      </div>
      <div className="mt-5">
        {shot ? (
          <div className="flex w-full gap-3">
            <button type="button" onClick={() => setShot("")} className="flex flex-1 items-center justify-center gap-2 rounded-full bg-on-hero/10 py-3.5 text-[15px] font-semibold">
              <RotateCcw size={16} /> {t("Retake", "Ulitin")}
            </button>
            <PrimaryButton tone="gold" className="flex-1" onClick={() => onDone(shot)}>
              {t("Use photo", "Gamitin")}
            </PrimaryButton>
          </div>
        ) : (
          <div className="flex justify-center">
            <button
              type="button"
              aria-label={t("Take photo", "Kumuha ng larawan")}
              disabled={cam.state === "starting"}
              onClick={() => setShot(cam.capture(stamp(), `● ${label} · LIVE`))}
              className="grid h-[76px] w-[76px] place-items-center rounded-full border-[3px] border-gold transition active:scale-95 disabled:opacity-35"
            >
              <span className="h-[60px] w-[60px] rounded-full bg-on-hero" />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
