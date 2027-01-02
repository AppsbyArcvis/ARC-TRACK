import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Clock3,
  HardHat,
  ImageUp,
  Keyboard,
  KeyRound,
  Loader2,
  MapPin,
  QrCode,
  RotateCcw,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  Smile,
  Timer,
  X,
} from "lucide-react";
import { CameraFeed, useCamera } from "../camera";
import {
  fmtHours,
  fmtTime,
  hasEnrolledBiometrics,
  nowMinutes,
  overtimeMinutes,
  overtimePhase,
  todayKey,
  visionStatusFor,
  visionWorkedMinutes,
  type VisionOvertime,
  type VisionPerson,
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
import { LanguageSelect, livenessPrompt, translateFaceHint, translateWorkerRole, useLang } from "../i18n";
import { decodeQrFromFile, decodeQrFromVideo } from "../qr";
import { useStore } from "../store";
import { Avatar, PrimaryButton, ProofPhoto, cx, inputCls, useNow } from "../ui";

export type CrewAction = "in" | "out" | "ot-start" | "ot-end";

export const ACTION_META: Record<CrewAction, { title: string; short: string; verb: string; titleTl: string; shortTl: string; verbTl: string }> = {
  in: { title: "Clock in", short: "Time in", verb: "Confirm clock in", titleTl: "Mag-time in", shortTl: "Time in", verbTl: "Kumpirmahin ang time in" },
  out: { title: "Clock out", short: "Time out", verb: "Confirm clock out", titleTl: "Mag-time out", shortTl: "Time out", verbTl: "Kumpirmahin ang time out" },
  "ot-start": { title: "Start overtime", short: "OT start", verb: "Start overtime", titleTl: "Simulan ang OT", shortTl: "Simula ng OT", verbTl: "Simulan ang overtime" },
  "ot-end": { title: "End overtime", short: "OT end", verb: "End overtime", titleTl: "Tapusin ang OT", shortTl: "Tapos ng OT", verbTl: "Tapusin ang overtime" },
};

interface FaceResult {
  stampedImg: string;
  cleanImg?: string;
  score?: number;
  liveDescriptor?: number[];
  livenessProof?: LivenessProof;
  enrolledDesc?: number[];
  enrolledBank?: number[][];
  mode: "live" | "fallback" | "manual-override";
  overrideReason?: string;
}

function useLocation(base: string) {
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
  person,
  steps,
  stepIndex,
  done,
  onClose,
  children,
}: {
  kicker: string;
  title: string;
  person?: VisionPerson | null;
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
            {person ? <Avatar name={person.name} kind={person.kind} size={38} photo={person.avatarPhoto} /> : null}
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-gold">{kicker}</p>
              <p className="truncate text-[16px] font-semibold tracking-tight">{person ? person.name : title}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <LanguageSelect dark compact />
            {!done && (
              <button type="button" onClick={onClose} aria-label={t("Cancel", "Kanselahin")} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-on-hero/10 hover:bg-on-hero/15">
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

const darkInput = cx(inputCls, "border-on-hero/15 bg-on-hero/[0.06] text-on-hero placeholder:text-on-hero/40 focus:border-gold");

function QrStep({
  title,
  body,
  expectedId,
  validate,
  onIdentified,
}: {
  title: string;
  body: string;
  expectedId?: string;
  validate?: (w: VisionPerson) => string | null;
  onIdentified: (w: VisionPerson) => void;
}) {
  const { query } = useStore();
  const { lang, t } = useLang();
  const cam = useCamera("environment");
  const fileRef = useRef<HTMLInputElement>(null);
  const [found, setFound] = useState<VisionPerson | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const lastTriedRef = useRef("");
  const checkingRef = useRef(false);

  useEffect(() => {
    void ensureFaceModels().catch(() => {});
  }, []);

  const handleCode = async (raw: string) => {
    const clean = raw.trim();
    if (!clean || checkingRef.current || found) return;
    checkingRef.current = true;
    setChecking(true);
    setError("");
    try {
      const { worker } = await query<{ worker: VisionPerson }>("/api/vision/badge/verify", { code: clean });
      if (expectedId && worker.id !== expectedId) {
        throw new Error(
          t(
            `That badge belongs to ${worker.name}. Scan the selected worker's badge.`,
            `Ang badge na iyan ay kay ${worker.name}. I-scan ang badge ng napiling worker.`,
          ),
        );
      }
      const problem = validate?.(worker);
      if (problem) throw new Error(problem);
      setFound(worker);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Invalid badge QR", "Hindi valid na badge QR"));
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
    const t = setTimeout(() => onIdentified(found), 850);
    return () => clearTimeout(t);
  }, [found]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleImageFile = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    const decoded = await decodeQrFromFile(file).catch(() => null);
    if (!decoded) {
      setError(t("No QR code found in that image. Try a clearer badge photo.", "Walang QR code na nakita sa larawan. Subukan ang mas malinaw na kuha."));
      return;
    }
    await handleCode(decoded);
  };

  return (
    <>
      <StepHeading title={title} body={body} />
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
        <div className="absolute inset-x-3 bottom-3 rounded-2xl bg-black/65 px-3.5 py-2.5 text-[12px] backdrop-blur">
          {found ? (
            <span className="flex items-center gap-2 text-gold">
              <ShieldCheck size={15} /> {t("Badge verified", "Na-verify ang badge")} · <span className="font-mono">{found.employeeNo}</span>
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
                  ? t("Scanning for ARC-VISION site badge…", "Naghahanap ng ARC-VISION site badge…")
                  : cam.state === "starting"
                    ? t("Starting camera…", "Binubuksan ang camera…")
                    : t("Scan a badge photo or enter Employee ID", "Mag-upload ng larawan ng badge o ilagay ang Employee ID")}
            </span>
          )}
        </div>
      </CameraFeed>

      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => handleImageFile(e.target.files?.[0])} />

      {found ? (
        <div className="anim-rise mt-4 flex items-center gap-3 rounded-2xl bg-on-hero/[0.08] p-3">
          <Avatar name={found.name} kind={found.kind} size={44} photo={found.avatarPhoto} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold">{found.name}</p>
            <p className="truncate text-[12px] text-on-hero/70">
              {translateWorkerRole(found.role, lang)} · {t("3D Live Face ID next", "Sunod: 3D Live Face ID")}
            </p>
          </div>
          <ScanFace size={20} className="text-gold" />
        </div>
      ) : (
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
              <Keyboard size={14} /> {t("Enter Employee ID", "Ilagay ang ID")}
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
                placeholder={t("e.g. AV-1002", "hal. AV-1002")}
                className="min-w-0 flex-1 rounded-full bg-on-hero/10 px-4 py-2.5 font-mono text-[13px] text-on-hero placeholder:text-on-hero/40 focus:ring-1 focus:ring-gold"
              />
              <button type="submit" disabled={!manualCode.trim() || checking} className="rounded-full bg-gold px-5 py-2.5 text-[13px] font-semibold text-on-accent disabled:opacity-40">
                {checking ? "…" : t("Verify", "I-verify")}
              </button>
            </form>
          )}
        </div>
      )}
    </>
  );
}

type LivenessStage = "align" | "challenge-0" | "challenge-1" | "lock";
const REQUIRED_VERIFY_CONSECUTIVE = 2;

function FaceStep({
  person,
  allowInitialEnroll = false,
  allowManualOverride = false,
  stamp,
  onCancel,
  onDone,
}: {
  person: VisionPerson;
  allowInitialEnroll?: boolean;
  allowManualOverride?: boolean;
  stamp: () => string[];
  onCancel?: () => void;
  onDone: (r: FaceResult) => void;
}) {
  const { settings } = useStore();
  const { lang, t } = useLang();
  const cam = useCamera("user");
  const overrideFileRef = useRef<HTMLInputElement>(null);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState("Look straight inside the oval…");
  const [progress, setProgress] = useState(0);
  const [liveSimilarity, setLiveSimilarity] = useState<number | null>(null);
  const [mismatchError, setMismatchError] = useState("");
  const [matched, setMatched] = useState(false);
  const [stage, setStage] = useState<LivenessStage>("align");
  const [challenges, setChallenges] = useState<[LivenessAction, LivenessAction]>(() => generateLivenessChallenges());
  const [manualMode, setManualMode] = useState(false);
  const [overrideShot, setOverrideShot] = useState("");
  const [overrideReason, setOverrideReason] = useState("");

  const hasEnrolledFace = hasEnrolledBiometrics(person);
  const canEnrollNow = !hasEnrolledFace && (Boolean(allowInitialEnroll) || settings.autoEnrollFirstClock);
  const blockedUnenrolled = !hasEnrolledFace && settings.requireFaceMatch && !canEnrollNow;
  const livenessRequired = settings.requireLiveness !== false;

  const stageRef = useRef<LivenessStage>("align");
  const challengesRef = useRef<[LivenessAction, LivenessAction]>(challenges);
  const baselinePoseRef = useRef<FacePoseMetrics | null>(null);
  const lastPoseRef = useRef<FacePoseMetrics | null>(null);
  const anchorDescRef = useRef<number[] | null>(null);
  const prevDescRef = useRef<number[] | null>(null);
  const startedAtRef = useRef<number>(0);
  const frameCountRef = useRef<number>(0);
  const missingHitsRef = useRef<number>(0);
  const spoofTrapHitsRef = useRef<number>(0);
  const maxParallaxRef = useRef<number>(0);
  const maxNoseDepthRef = useRef<number>(0);
  const maxNonRigidRef = useRef<number>(0);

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
    if (manualMode || modelsLoading || blockedUnenrolled || cam.state !== "live" || firedRef.current) return;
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
                person.faceDescriptor,
                person.faceDescriptors,
                settings.faceStrictness || "strict",
              );
              setLiveSimilarity(pre.similarityPct);
              if (!pre.matched) {
                setProgress(0);
                setMismatchError(`Access denied — face does not match ${person.name.split(" ")[0]}'s biometric profile (${pre.similarityPct}%).`);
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
                restartChallenge("Flat 2D photo or screen detected — present your real 3D face directly.", "Flat image rejected");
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
              person.faceDescriptor,
              person.faceDescriptors,
              settings.faceStrictness || "strict",
            );
            setLiveSimilarity(cmp.similarityPct);
            if (!cmp.matched) {
              matchHitsRef.current = 0;
              scoreSumRef.current = 0;
              lockMissesRef.current += 1;
              if (lockMissesRef.current >= 3) {
                restartChallenge(`Access denied — face does not match ${person.name.split(" ")[0]}'s biometric profile (${cmp.similarityPct}%).`);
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
              setTimeout(() => {
                finishCb({ stampedImg: img, score: avgPct, liveDescriptor: res.descriptor, livenessProof: proof, mode: "live" });
              }, 750);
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
            const count = enrollSamplesRef.current.length;
            setProgress(Math.min(100, 78 + Math.round(((count - 3) / 2) * 22)));
            setStatusMsg(`Finalizing 3D Face ID enrollment (${count}/5)…`);
            if (count >= 5 && !firedRef.current) {
              firedRef.current = true;
              setMatched(true);
              setProgress(100);
              const bank = enrollSamplesRef.current.slice(0, 5);
              const medoid = selectMedoidDescriptor([bank[0], bank[3], bank[4]]);
              const cleanImg = liveCam.captureClean();
              const stampedImg = liveCam.capture(liveStamp(), "● 3D 5-SAMPLE FACE ID ENROLLED");
              const proof = buildProof();
              setTimeout(() => {
                finishCb({
                  stampedImg,
                  cleanImg,
                  score: 100,
                  liveDescriptor: medoid,
                  livenessProof: proof,
                  enrolledDesc: medoid,
                  enrolledBank: bank,
                  mode: "live",
                });
              }, 750);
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
            setTimeout(() => {
              finishCb({ stampedImg, liveDescriptor: res.descriptor, livenessProof: proof, mode: "live" });
            }, 700);
          }
          return;
        }

        if (hasEnrolledFace && settings.requireFaceMatch) {
          const cmp = verifyFaceAgainstProfile(
            res.descriptor,
            person.faceDescriptor,
            person.faceDescriptors,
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
              setTimeout(() => finishCb({ stampedImg: img, score: avgPct, liveDescriptor: res.descriptor, mode: "live" }), 750);
            }
          } else {
            matchHitsRef.current = 0;
            scoreSumRef.current = 0;
            setProgress(0);
            setMismatchError(`Access denied — face does not match ${person.name.split(" ")[0]}'s biometric profile (${cmp.similarityPct}%).`);
          }
        } else if (canEnrollNow) {
          const check = isConsistentEnrollmentSample(res.descriptor, enrollSamplesRef.current);
          if (!check.valid) return setStatusMsg(check.reason || "Hold steady…");
          enrollSamplesRef.current = [...enrollSamplesRef.current, res.descriptor];
          const c = enrollSamplesRef.current.length;
          setProgress(Math.min(100, Math.round((c / 5) * 100)));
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
              750,
            );
          }
        } else {
          matchHitsRef.current += 1;
          setProgress(Math.min(100, matchHitsRef.current * 50));
          if (matchHitsRef.current >= 2 && !firedRef.current) {
            firedRef.current = true;
            setMatched(true);
            const stampedImg = liveCam.capture(liveStamp(), "● LIVE FACE CAPTURE");
            setTimeout(() => finishCb({ stampedImg, liveDescriptor: res.descriptor, mode: "live" }), 700);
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
    manualMode,
    modelsLoading,
    blockedUnenrolled,
    cam.state,
    livenessRequired,
    hasEnrolledFace,
    canEnrollNow,
    settings.requireFaceMatch,
    settings.faceStrictness,
    person.faceDescriptor,
    person.faceDescriptors,
    person.name,
  ]);

  const allowCameraFallback =
    cam.state === "unavailable" &&
    !settings.strictHardwareCamera &&
    !settings.requireFaceMatch &&
    !livenessRequired &&
    !hasEnrolledFace;

  const handleFallbackContinue = () => {
    if (firedRef.current || !allowCameraFallback) return;
    firedRef.current = true;
    onDone({ stampedImg: cam.capture(stamp(), "○ NO-CAMERA AUDIT FALLBACK"), mode: "fallback" });
  };

  if (manualMode && allowManualOverride) {
    const reasons = [
      t("Face ID bugging", "Nagloloko ang Face ID"),
      t("Low light / glare", "Madilim / masilaw ang ilaw"),
      t("Helmet / PPE / dust", "Helmet / PPE / alikabok"),
      t("Phone camera issue", "May problema sa camera ng phone"),
    ];
    return (
      <>
        <StepHeading
          title={t("Manual Override · Worker Photo", "Manual Override · Larawan ng Worker")}
          body={t(
            "Take or upload a clear photo of the worker. This entry and reason will be flagged for CEO/Executive audit.",
            "Kunan o mag-upload ng malinaw na larawan ng worker. Ang entry at dahilan na ito ay makikita ng CEO/Executive para sa audit.",
          )}
        />
        <div className="relative aspect-[3/4] w-full overflow-hidden rounded-[26px] bg-black/40">
          {overrideShot ? (
            <img src={overrideShot} alt={t("Worker override photo", "Larawan ng worker")} className="anim-fade h-full w-full object-cover" />
          ) : (
            <CameraFeed cam={cam} className="h-full w-full">
              <div className="pointer-events-none absolute inset-x-3 top-3 flex justify-center">
                <span className="rounded-full bg-clay px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-on-hero shadow">
                  {t("Manual Override", "Manual Override")}
                </span>
              </div>
            </CameraFeed>
          )}
        </div>
        <input
          ref={overrideFileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) {
              setOverrideShot(await stampUploadedImage(f, stamp(), "▲ SITE MANAGER MANUAL OVERRIDE"));
            }
            e.target.value = "";
          }}
        />
        <div className="mt-3">
          {overrideShot ? (
            <button
              type="button"
              onClick={() => setOverrideShot("")}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-on-hero/10 py-2.5 text-[13px] font-semibold hover:bg-on-hero/15"
            >
              <RotateCcw size={15} /> {t("Retake photo", "Ulitin ang larawan")}
            </button>
          ) : (
            <div className="flex items-center justify-center gap-6">
              <span className="w-[76px]" />
              <button
                type="button"
                aria-label={t("Take worker photo", "Kunan ng larawan ang worker")}
                disabled={cam.state === "starting"}
                onClick={() => setOverrideShot(cam.capture(stamp(), "▲ SITE MANAGER MANUAL OVERRIDE"))}
                className="grid h-[70px] w-[70px] place-items-center rounded-full border-[3px] border-gold transition active:scale-95 disabled:opacity-35"
              >
                <span className="h-[54px] w-[54px] rounded-full bg-on-hero" />
              </button>
              <button
                type="button"
                onClick={() => overrideFileRef.current?.click()}
                className="flex w-[76px] flex-col items-center gap-1 text-[11px] font-medium text-on-hero/80"
              >
                <span className="grid h-11 w-11 place-items-center rounded-full bg-on-hero/10 hover:bg-on-hero/15">
                  <ImageUp size={18} />
                </span>
                {t("Upload", "Mag-upload")}
              </button>
            </div>
          )}
        </div>

        <div className="mt-4 space-y-2">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-on-hero/65">
            {t("Reason for override (required)", "Dahilan ng override (kailangan)")}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {reasons.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setOverrideReason(r)}
                className={cx(
                  "rounded-full px-3 py-1.5 text-[11px] font-medium transition",
                  overrideReason === r ? "bg-gold text-on-accent" : "bg-on-hero/10 text-on-hero/80 hover:bg-on-hero/15",
                )}
              >
                {r}
              </button>
            ))}
          </div>
          <input
            value={overrideReason}
            onChange={(e) => setOverrideReason(e.target.value)}
            placeholder={t("Or type a brief reason…", "O mag-type ng maikling dahilan…")}
            className={cx(darkInput, "py-2.5 text-[13px]")}
          />
        </div>

        <div className="mt-5 space-y-2">
          <PrimaryButton
            tone="gold"
            disabled={!overrideShot || overrideReason.trim().length < 3}
            onClick={() => {
              if (firedRef.current) return;
              firedRef.current = true;
              onDone({
                stampedImg: overrideShot,
                mode: "manual-override",
                overrideReason: overrideReason.trim(),
              });
            }}
          >
            {t("Confirm Override Photo", "Kumpirmahin ang Override Photo")}
          </PrimaryButton>
          <button
            type="button"
            onClick={() => {
              setManualMode(false);
              setOverrideShot("");
            }}
            className="w-full rounded-full py-2 text-[12px] font-medium text-on-hero/70 hover:text-on-hero"
          >
            {t("Back to 3D Face ID", "Bumalik sa 3D Face ID")}
          </button>
        </div>
      </>
    );
  }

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
            <strong>{person.name}</strong>{" "}
            {t(
              "does not have an enrolled 3D Face ID yet. Ask the executive office or enroll them directly from",
              "ay wala pang naka-enroll na 3D Face ID. I-enroll muna siya sa",
            )}{" "}
            <strong>{t("Crew → Worker → Enroll 3D Face ID", "Crew → Worker → I-enroll ang Face ID")}</strong>{" "}
            {t("before clocking in.", "bago mag-time in.")}
          </p>
          {allowManualOverride && (
            <button
              type="button"
              onClick={() => setManualMode(true)}
              className="mt-5 w-full rounded-full bg-on-hero/12 px-4 py-3 text-[13px] font-semibold text-gold hover:bg-on-hero/18"
            >
              {t("Manual Override · Send Worker Photo", "Manual Override · Magpadala ng Larawan ng Worker")}
            </button>
          )}
          {onCancel && (
            <PrimaryButton tone="gold" className="mt-3" onClick={onCancel}>
              {t("Return to site", "Bumalik sa site")}
            </PrimaryButton>
          )}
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
        title={`${t("Verify", "I-verify si")} ${person.name.split(" ")[0]}`}
        body={
          livenessRequired
            ? canEnrollNow && !hasEnrolledFace
              ? t(
                  "First site check-in — complete the 2-step 3D movement check to enroll 5-sample Face ID.",
                  "Unang site check-in — gawin ang 2-step na galaw para ma-enroll ang 5-sample Face ID.",
                )
              : t(
                  "Follow the 2-step live 3D movement check inside the oval. Screen photos and flat printouts are rejected.",
                  "Sundin ang 2-step na galaw sa loob ng bilog. Hindi tinatanggap ang larawan sa screen o print.",
                )
            : hasEnrolledFace
              ? t(
                  "Look straight at the camera inside the oval to match your enrolled 128-D Face ID.",
                  "Tumingin nang diretso sa camera sa loob ng bilog para itugma ang Face ID.",
                )
              : t("Center the face inside the oval for live capture.", "Igitna ang mukha sa loob ng bilog.")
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
              <mask id="vision-face-hole">
                <rect width="100" height="100" fill="white" />
                <ellipse cx="50" cy="48" rx="30" ry="38" fill="black" />
              </mask>
            </defs>
            <rect x="-50" y="-50" width="200" height="200" fill="rgba(13,8,11,0.55)" mask="url(#vision-face-hole)" />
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
                  ? t("3D 5-sample Face ID enrolled & verified", "Na-enroll at na-verify ang 3D Face ID")
                  : t("3D live face verified", "Na-verify ang 3D live face")}
            </span>
          ) : modelsLoading ? (
            <span className="flex items-center gap-2 text-on-hero/85">
              <Loader2 size={14} className="animate-spin text-gold" /> {t("Loading 3D anti-spoof Face ID…", "Nilo-load ang 3D Face ID…")}
            </span>
          ) : mismatchError ? (
            <span className="flex items-center gap-2 text-[#eaa98a]">
              <ShieldAlert size={15} className="shrink-0" /> {translateFaceHint(mismatchError, lang)}
            </span>
          ) : cam.state === "unavailable" ? (
            <span className="text-[#eaa98a]">
              {t("Live camera required — allow camera permission and retry", "Kailangan ng camera — payagan ang camera at subukan ulit")}
            </span>
          ) : (
            <span className="text-on-hero/85">{translateFaceHint(statusMsg, lang)}</span>
          )}
          <span className="shrink-0 font-mono text-gold">{progress}%</span>
        </div>
      </CameraFeed>

      {allowCameraFallback && (
        <div className="mt-4 rounded-2xl bg-on-hero/[0.08] p-4">
          <p className="text-[12px] text-on-hero/78">
            {t(
              "No camera hardware was found. Continue with an audit-flagged entry the executive office can review.",
              "Walang camera na nakita. Magpatuloy gamit ang audit-flagged entry para sa review ng executive office.",
            )}
          </p>
          <PrimaryButton tone="gold" className="mt-3" onClick={handleFallbackContinue}>
            {t("Continue with audit-flagged fallback", "Magpatuloy (audit fallback)")}
          </PrimaryButton>
        </div>
      )}

      {allowManualOverride && (
        <button
          type="button"
          onClick={() => setManualMode(true)}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-on-hero/[0.08] px-4 py-3 text-[12px] font-semibold text-gold ring-1 ring-gold/25 transition hover:bg-on-hero/[0.14]"
        >
          <Camera size={15} />
          {t(
            "Face ID having trouble? Manual Override (Send Worker Photo)",
            "Nagloloko ang Face ID? Manual Override (Magpadala ng Larawan ng Worker)",
          )}
        </button>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {[
          t("Single live face", "Isang live na mukha"),
          t("3D parallax liveness", "3D parallax liveness"),
          t("Anti-spoof screen guard", "Anti-spoof screen guard"),
        ].map((chip) => (
          <span key={chip} className="rounded-full bg-on-hero/[0.06] px-3 py-1.5 text-[11px] text-on-hero/72">
            {chip}
          </span>
        ))}
      </div>
    </>
  );
}

async function stampUploadedImage(file: File, stamp: string[], label: string): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const scale = Math.min(1, 1100 / Math.max(img.width, img.height));
    const W = Math.round(img.width * scale);
    const H = Math.round(img.height * scale);
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0, W, H);
    const g = ctx.createLinearGradient(0, H - 170, 0, H);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,0.82)");
    ctx.fillStyle = g;
    ctx.fillRect(0, H - 170, W, 170);
    ctx.fillStyle = "#e0aa62";
    ctx.font = "600 20px 'Geist Mono', monospace";
    ctx.fillText(label, 24, H - 86);
    ctx.fillStyle = "#f6ebdc";
    ctx.font = "500 18px 'Geist Mono', monospace";
    stamp.forEach((s, i) => ctx.fillText(s, 24, H - 52 + i * 26));
    return c.toDataURL("image/jpeg", 0.78);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function PhotoStep({
  title,
  body,
  stamp,
  label,
  location,
  allowUpload,
  compareWith,
  onDone,
}: {
  title: string;
  body: string;
  stamp: () => string[];
  label: string;
  location: string;
  allowUpload?: boolean;
  compareWith?: string;
  onDone: (img: string) => void;
}) {
  const { t } = useLang();
  const cam = useCamera("environment");
  const fileRef = useRef<HTMLInputElement>(null);
  const [shot, setShot] = useState("");
  return (
    <>
      <StepHeading title={title} body={body} />
      {compareWith && !shot && (
        <div className="mb-3 flex items-center gap-3 rounded-2xl bg-on-hero/[0.07] p-2.5">
          <ProofPhoto id={compareWith} alt="Before overtime" className="h-14 w-14 shrink-0 rounded-xl" />
          <p className="text-[12px] text-on-hero/75">
            {t(
              "Frame the same area as the before photo so the executive office can compare progress.",
              "Kunan ang parehong lugar gaya ng before photo para maikumpara ng executive office.",
            )}
          </p>
        </div>
      )}
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-[26px]">
        {shot ? (
          <img src={shot} alt="Captured" className="anim-fade h-full w-full object-cover" />
        ) : (
          <CameraFeed cam={cam} className="h-full w-full">
            <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
              {Array.from({ length: 9 }).map((_, i) => (
                <span key={i} className="border-[0.5px] border-on-hero/10" />
              ))}
            </div>
            <div className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1 text-[10px] text-on-hero/85 backdrop-blur">
              <MapPin size={11} /> {location.split(" · ")[0]}
            </div>
          </CameraFeed>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) setShot(await stampUploadedImage(f, stamp(), `▲ ${label} · UPLOADED`));
          e.target.value = "";
        }}
      />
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
          <div className="flex items-center justify-center gap-6">
            {allowUpload && <span className="w-[76px]" />}
            <button
              type="button"
              aria-label={t("Take photo", "Kumuha ng larawan")}
              disabled={cam.state === "starting"}
              onClick={() => setShot(cam.capture(stamp(), `● ${label} · LIVE`))}
              className="grid h-[76px] w-[76px] place-items-center rounded-full border-[3px] border-gold transition active:scale-95 disabled:opacity-35"
            >
              <span className="h-[60px] w-[60px] rounded-full bg-on-hero" />
            </button>
            {allowUpload && (
              <button type="button" onClick={() => fileRef.current?.click()} className="flex w-[76px] flex-col items-center gap-1 text-[11px] font-medium text-on-hero/80">
                <span className="grid h-11 w-11 place-items-center rounded-full bg-on-hero/10">
                  <ImageUp size={18} />
                </span>
                {t("Upload", "Mag-upload")}
              </button>
            )}
          </div>
        )}
      </div>
      <p className="mt-4 text-center text-[11px] text-on-hero/60">
        {t("Photos are watermarked with the date, time, badge ID and site.", "May watermark ang larawan na may petsa, oras, badge ID at site.")}
      </p>
    </>
  );
}

function ProofTile({ img, label, sub, icon: Icon }: { img?: string; label: string; sub: string; icon?: typeof QrCode }) {
  return (
    <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-on-hero/[0.07]">
      {img ? <img src={img} alt={label} className="absolute inset-0 h-full w-full object-cover" /> : Icon ? <Icon size={22} className="absolute left-3 top-3 text-gold" /> : null}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-2.5 pt-6">
        <p className="flex items-center gap-1 text-[12px] font-semibold">
          <Check size={12} className="text-gold" /> {label}
        </p>
        <p className="truncate text-[10px] text-on-hero/72">{sub}</p>
      </div>
    </div>
  );
}

function DoneView({ kicker, big, body, cta, onClose }: { kicker: string; big: string; body: string; cta: string; onClose: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center text-center">
      <div className="relative grid h-28 w-28 place-items-center">
        <span className="anim-pulse-ring absolute inset-0 rounded-full bg-gold/40" />
        <span className="relative grid h-24 w-24 place-items-center rounded-full bg-gold text-on-accent">
          <Check size={44} strokeWidth={2.6} />
        </span>
      </div>
      <p className="mt-8 font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-gold">{kicker}</p>
      <p className="mt-2 font-mono text-[46px] font-semibold leading-none tracking-tight">{big}</p>
      <p className="mt-3 max-w-[320px] text-[14px] text-on-hero/75">{body}</p>
      <div className="mt-auto w-full pt-8">
        <PrimaryButton tone="gold" onClick={onClose}>
          {cta}
        </PrimaryButton>
      </div>
    </div>
  );
}

type CrewStep = "qr" | "face" | "photo" | "confirm" | "done";

export function CrewFlow({ action, worker: preset, onClose }: { action: CrewAction; worker?: VisionPerson; onClose: () => void }) {
  const { vision, meVisionSupervisor: me, settings, call } = useStore();
  const { lang, t } = useLang();
  const isSelf = Boolean(preset && me && preset.id === me.id);
  const [step, setStep] = useState<CrewStep>(() => (isSelf ? "face" : "qr"));
  const [worker, setWorker] = useState<VisionPerson | null>(() => (isSelf ? preset ?? null : null));
  const [face, setFace] = useState<FaceResult | null>(null);
  const [photo, setPhoto] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [doneTime, setDoneTime] = useState(0);
  const siteName = me?.siteName ?? "Site";
  const location = useLocation(me?.siteAddress || siteName);
  const now = useNow();
  const mins = now.getHours() * 60 + now.getMinutes();
  const today = todayKey();
  const meta = ACTION_META[action];
  const metaTitle = lang === "tl" ? meta.titleTl : meta.title;
  const metaShort = lang === "tl" ? meta.shortTl : meta.short;
  const metaVerb = lang === "tl" ? meta.verbTl : meta.verb;
  const isOt = action === "ot-start" || action === "ot-end";

  const todayRecord = (w: VisionPerson) => vision.attendance.find((a) => a.workerId === w.id && a.date === today);
  const otFor = (w: VisionPerson): VisionOvertime | undefined =>
    vision.overtime.find((o) => o.workerId === w.id && overtimePhase(o, today) === (action === "ot-start" ? "ready" : "in-progress"));

  const validate = (w: VisionPerson) => {
    const rec = todayRecord(w);
    if (action === "in" && rec) return `${w.name} ${t("already clocked in at", "ay naka-time in na noong")} ${fmtTime(rec.timeIn)}`;
    if (action === "out" && !rec) return `${w.name} ${t("has not clocked in today", "ay hindi pa naka-time in ngayon")}`;
    if (action === "out" && rec?.timeOut != null) return `${w.name} ${t("already clocked out at", "ay naka-time out na noong")} ${fmtTime(rec.timeOut)}`;
    if (action === "ot-start" && !otFor(w)) return `${w.name} ${t("has no approved overtime ready to start today", "ay walang aprubadong overtime ngayon")}`;
    if (action === "ot-end" && !otFor(w)) return `${w.name} ${t("has no overtime in progress", "ay walang kasalukuyang overtime")}`;
    return null;
  };

  const ot = worker ? otFor(worker) : undefined;
  const rec = worker ? todayRecord(worker) : undefined;
  const stamp = () => stampNow(`${worker?.employeeNo ?? ""} · ${siteName} · ${meta.short.toUpperCase()}`);

  const steps = [
    ...(!isSelf ? [{ key: "qr", label: t("QR badge", "QR badge"), icon: QrCode }] : []),
    { key: "face", label: t("Face ID", "Face ID"), icon: ScanFace },
    ...(isOt ? [{ key: "photo", label: action === "ot-start" ? t("Before", "Bago") : t("After", "Pagkatapos"), icon: Camera }] : []),
    { key: "confirm", label: t("Confirm", "Kumpirma"), icon: Check },
  ];
  const stepIndex = steps.findIndex((s) => s.key === step);

  const submit = async () => {
    if (!worker || !face) return;
    setBusy(true);
    setError("");
    const time = nowMinutes();
    const verify = {
      facePhoto: face.stampedImg,
      faceScore: face.score,
      captureMode: face.mode,
      overrideReason: face.overrideReason,
      liveDescriptor: face.liveDescriptor,
      livenessProof: face.livenessProof,
      enrollDescriptor: face.enrolledDesc,
      enrollDescriptors: face.enrolledBank,
      portrait: face.cleanImg,
    };
    try {
      if (action === "in") await call("/api/vision/clock-in", "POST", { workerId: worker.id, date: today, time, ...verify });
      if (action === "out") await call("/api/vision/clock-out", "POST", { workerId: worker.id, date: today, time, ...verify });
      if (action === "ot-start" && ot) await call(`/api/vision/overtime/${ot.id}/start`, "POST", { time, beforePhoto: photo, ...verify });
      if (action === "ot-end" && ot) await call(`/api/vision/overtime/${ot.id}/end`, "POST", { time, afterPhoto: photo, ...verify });
      if (note.trim()) {
        await call("/api/vision/notes", "POST", { workerId: worker.id, tag: action === "in" ? "general" : "progress", text: `${meta.title}: ${note.trim()}` });
      }
      setDoneTime(time);
      setStep("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Could not save the record", "Hindi ma-save ang record"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FlowFrame
      kicker={`${metaTitle} · ${siteName}`}
      title={t("Scan worker badge", "I-scan ang badge ng worker")}
      person={worker}
      steps={steps}
      stepIndex={stepIndex}
      done={step === "done"}
      onClose={onClose}
    >
      {step === "qr" && (
        <QrStep
          title={preset ? `${t("Scan", "I-scan ang badge ni")} ${preset.name.split(" ")[0]}` : t("Scan worker badge", "I-scan ang badge ng worker")}
          body={t(
            `Hold the worker's ARC-VISION QR badge inside the frame to ${meta.title.toLowerCase()}. 3D Live Face ID follows.`,
            `Itapat ang ARC-VISION QR badge ng worker sa frame para ${meta.titleTl.toLowerCase()}. Susunod ang 3D Live Face ID.`,
          )}
          expectedId={preset?.id}
          validate={validate}
          onIdentified={(w) => {
            setWorker(w);
            setStep("face");
          }}
        />
      )}
      {step === "face" && worker && (
        <FaceStep
          person={worker}
          allowManualOverride
          stamp={stamp}
          onCancel={onClose}
          onDone={(r) => {
            setFace(r);
            setStep(isOt ? "photo" : "confirm");
          }}
        />
      )}
      {step === "photo" && worker && (
        <PhotoStep
          title={action === "ot-start" ? t("Before-OT photo", "Larawan bago mag-OT") : t("After-OT photo", "Larawan pagkatapos ng OT")}
          body={
            action === "ot-start"
              ? t("Capture or upload the work area as it looks before overtime begins.", "Kunan o mag-upload ng larawan ng lugar bago magsimula ang overtime.")
              : t("Capture or upload the same work area now that overtime is done.", "Kunan o mag-upload ng parehong lugar ngayong tapos na ang overtime.")
          }
          label={action === "ot-start" ? "BEFORE OT" : "AFTER OT"}
          stamp={stamp}
          location={location}
          allowUpload
          compareWith={action === "ot-end" ? ot?.beforePhotoId : undefined}
          onDone={(img) => {
            setPhoto(img);
            setStep("confirm");
          }}
        />
      )}
      {step === "confirm" && worker && face && (
        <>
          <StepHeading
            title={`${t("Ready", "Handa na")} · ${metaShort}`}
            body={
              face.mode === "manual-override"
                ? t("Manual override photo attached. Review and confirm for CEO audit.", "May nakalakip na manual override photo. Suriin at kumpirmahin para sa CEO audit.")
                : isSelf
                  ? t("Face ID verified. Review and confirm.", "Na-verify ang Face ID. Suriin at kumpirmahin.")
                  : t("QR badge and Face ID verified. Review and confirm.", "Na-verify ang QR badge at Face ID. Suriin at kumpirmahin.")
            }
          />
          <div className="rounded-[24px] bg-on-hero/[0.06] p-5">
            <p className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-on-hero/60">{metaShort}</p>
            <p className="mt-1 font-mono text-[44px] font-medium leading-none tracking-tight">{fmtTime(mins)}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px]">
              {face.mode === "manual-override" && (
                <span className="rounded-full bg-clay/30 px-2.5 py-1 font-medium text-[#eaa98a]">
                  {t("Manual Override · Photo Proof", "Manual Override · Larawan ng Patunay")}
                </span>
              )}
              {action === "in" &&
                (visionStatusFor(worker, mins, settings.graceMinutes) === "late" ? (
                  <span className="rounded-full bg-clay/25 px-2.5 py-1 font-medium text-[#eaa98a]">
                    {t("Late by", "Late ng")} {Math.round(mins - worker.shiftStart)} min
                  </span>
                ) : (
                  <span className="rounded-full bg-gold/25 px-2.5 py-1 font-medium text-gold">{t("On time", "Nasa oras")}</span>
                ))}
              {action === "out" && rec && (
                <span className="rounded-full bg-gold/25 px-2.5 py-1 font-medium text-gold">
                  {fmtHours(visionWorkedMinutes({ ...rec, timeOut: mins }))} {t("regular", "regular")}
                </span>
              )}
              {action === "ot-start" && ot && (
                <span className="rounded-full bg-gold/25 px-2.5 py-1 font-medium text-gold">
                  {t("Approved", "Aprubado")} {fmtTime(ot.plannedStart)} – {fmtTime(ot.plannedEnd)}
                </span>
              )}
              {action === "ot-end" && ot && (
                <span className="rounded-full bg-gold/25 px-2.5 py-1 font-medium text-gold">
                  {fmtHours(overtimeMinutes(ot, mins < (ot.startedAt ?? 0) ? mins + 1440 : mins))} {t("overtime", "overtime")}
                </span>
              )}
              <span className="text-on-hero/60">
                {t("Shift", "Shift")} {fmtTime(worker.shiftStart)} – {fmtTime(worker.shiftEnd)}
              </span>
            </div>
            {face.mode === "manual-override" && face.overrideReason && (
              <p className="mt-3 border-t border-on-hero/10 pt-3 text-[12px] text-[#eaa98a]">
                {t("Override reason:", "Dahilan ng override:")} {face.overrideReason}
              </p>
            )}
            {ot && <p className="mt-3 border-t border-on-hero/10 pt-3 text-[12px] text-on-hero/72">{ot.reason}</p>}
          </div>

          {action === "ot-end" && ot ? (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <ProofPhoto id={ot.beforePhotoId} alt="Before overtime" label={t("Before", "Bago")} className="aspect-[3/4] rounded-2xl" />
              <div className="relative aspect-[3/4] overflow-hidden rounded-2xl">
                <img src={photo} alt="After overtime" className="absolute inset-0 h-full w-full object-cover" />
                <span className="absolute left-2 top-2 rounded-full bg-gold px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-on-accent">
                  {t("After", "Pagkatapos")}
                </span>
              </div>
            </div>
          ) : null}

          <div className={cx("mt-3 grid gap-2", action === "ot-start" ? "grid-cols-3" : "grid-cols-2")}>
            <ProofTile label={isSelf ? t("Site Manager", "Site Manager") : t("QR badge", "QR badge")} sub={worker.employeeNo} icon={isSelf ? ShieldCheck : QrCode} />
            <ProofTile
              img={face.stampedImg}
              label={face.mode === "manual-override" ? t("Override photo", "Override photo") : "Face ID"}
              sub={
                face.mode === "manual-override"
                  ? t("Site manager override", "Site manager override")
                  : face.mode === "fallback"
                    ? t("Audit fallback", "Audit fallback")
                    : face.enrolledDesc
                      ? t("3D 5-sample Face ID enrolled", "Na-enroll ang 3D Face ID")
                      : face.score != null
                        ? `${face.livenessProof?.passed ? "3D Live · " : ""}${face.score.toFixed(1)}% ${t("match", "tugma")}`
                        : t("3D live capture", "3D live na kuha")
              }
            />
            {action === "ot-start" && <ProofTile img={photo} label={t("Before OT", "Bago mag-OT")} sub={t("Tap retake below", "Pindutin ang ulitin sa ibaba")} />}
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-[11px] text-on-hero/60">
            <MapPin size={12} /> {location}
          </p>

          <label className="mt-5 block">
            <span className="text-[13px] font-medium">
              {t("Note", "Tala")} <span className="font-normal text-on-hero/55">({t("optional", "opsyonal")})</span>
            </span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder={
                action === "in"
                  ? t("e.g. Assigned to rebar tying, 5th floor", "hal. Nakatalaga sa rebar tying, 5th floor")
                  : t("What was accomplished?", "Ano ang natapos?")
              }
              className="mt-2 w-full rounded-2xl bg-on-hero/[0.06] px-3.5 py-3 text-[14px] placeholder:text-on-hero/40"
            />
          </label>

          {error && <p className="mt-3 rounded-2xl bg-clay/25 px-3.5 py-2.5 text-[12px] text-[#eaa98a]">{error}</p>}
          <div className="mt-auto flex gap-2 pt-6">
            {isOt && (
              <button type="button" onClick={() => setStep("photo")} className="grid w-14 shrink-0 place-items-center rounded-full bg-on-hero/10" aria-label={t("Retake photo", "Ulitin ang larawan")}>
                <RotateCcw size={17} />
              </button>
            )}
            <PrimaryButton tone="gold" disabled={busy} onClick={submit}>
              {busy ? t("Saving…", "Sine-save…") : `${metaVerb} · ${fmtTime(mins)}`}
            </PrimaryButton>
          </div>
        </>
      )}
      {step === "done" && worker && (
        <DoneView
          kicker={`${worker.name} · ${metaShort}`}
          big={fmtTime(doneTime)}
          body={
            action === "in"
              ? visionStatusFor(worker, doneTime, settings.graceMinutes) === "late"
                ? t("Clocked in and marked late.", "Naka-time in na at namarkahang late.")
                : t("Clocked in on time. Have a safe shift.", "Naka-time in sa tamang oras. Mag-ingat sa trabaho.")
              : action === "out"
                ? t(
                    `Clocked out${rec ? ` after ${fmtHours(visionWorkedMinutes({ ...rec, timeOut: doneTime }))} of regular work` : ""}.`,
                    `Naka-time out na${rec ? ` pagkatapos ng ${fmtHours(visionWorkedMinutes({ ...rec, timeOut: doneTime }))} ng regular na trabaho` : ""}.`,
                  )
                : action === "ot-start"
                  ? t(
                      "Overtime started. Scan the badge again with an after photo to end it.",
                      "Nagsimula na ang overtime. I-scan ulit ang badge na may after photo para tapusin.",
                    )
                  : t(
                      "Overtime ended. Before/after photos sent to the executive office for payroll.",
                      "Tapos na ang overtime. Naipadala na sa executive office ang mga larawan para sa payroll.",
                    )
          }
          cta={t("Done", "Tapos")}
          onClose={onClose}
        />
      )}
    </FlowFrame>
  );
}

type SignStep = "credentials" | "face" | "site" | "confirm";

export function SupervisorSignIn({ onClose }: { onClose: () => void }) {
  const { query, call } = useStore();
  const { t } = useLang();
  const [step, setStep] = useState<SignStep>("credentials");
  const [employeeNo, setEmployeeNo] = useState("");
  const [passcode, setPasscode] = useState("");
  const [sup, setSup] = useState<VisionPerson | null>(null);
  const [face, setFace] = useState<FaceResult | null>(null);
  const [sitePhoto, setSitePhoto] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const location = useLocation(sup?.siteAddress || sup?.siteName || "Job site");
  const stamp = () => stampNow(`${sup?.employeeNo ?? ""} · ${sup?.siteName ?? ""} · SITE CHECK-IN`);

  const steps = [
    { key: "credentials", label: t("Credentials", "Account"), icon: KeyRound },
    { key: "face", label: "Face ID", icon: ScanFace },
    { key: "site", label: t("Site photo", "Larawan"), icon: Camera },
    { key: "confirm", label: t("Open site", "Buksan"), icon: HardHat },
  ];

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await query<{ supervisor: VisionPerson }>("/api/vision/supervisor-verify", {
        employeeNo: employeeNo.trim(),
        passcode: passcode.trim(),
      });
      setSup(res.supervisor);
      setStep("face");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Could not verify credentials", "Hindi ma-verify ang account"));
    } finally {
      setBusy(false);
    }
  };

  const openSite = async () => {
    if (!sup || !face) return;
    setBusy(true);
    setError("");
    try {
      await call("/api/vision/supervisor-login", "POST", {
        employeeNo: employeeNo.trim(),
        passcode: passcode.trim(),
        date: todayKey(),
        time: nowMinutes(),
        facePhoto: face.stampedImg,
        faceScore: face.score,
        liveDescriptor: face.liveDescriptor,
        livenessProof: face.livenessProof,
        enrollDescriptor: face.enrolledDesc,
        enrollDescriptors: face.enrolledBank,
        portrait: face.cleanImg,
        captureMode: face.mode,
        sitePhoto,
        location,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Could not open site session", "Hindi mabuksan ang site session"));
      setBusy(false);
    }
  };

  return (
    <FlowFrame
      kicker={t("ARC-VISION · Site supervisor check-in", "ARC-VISION · Check-in ng Site Manager")}
      title={t("Verify credentials", "I-verify ang account")}
      person={sup}
      steps={steps}
      stepIndex={steps.findIndex((s) => s.key === step)}
      done={false}
      onClose={onClose}
    >
      {step === "credentials" && (
        <form onSubmit={verify} className="flex flex-1 flex-col">
          <StepHeading
            title={t("Supervisor credentials", "Account ng Supervisor")}
            body={t(
              "Enter the Supervisor ID and passcode issued by the executive office. 3D Live Face ID and a live site photo follow.",
              "Ilagay ang Supervisor ID at passcode na ibinigay ng opisina. Susunod ang 3D Live Face ID at larawan ng site.",
            )}
          />
          <div className="space-y-3 rounded-[24px] bg-on-hero/[0.06] p-4">
            <label className="block">
              <span className="mb-1.5 block font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-on-hero/65">Supervisor ID</span>
              <input autoFocus value={employeeNo} onChange={(e) => setEmployeeNo(e.target.value.toUpperCase())} placeholder={t("e.g. SS-101", "hal. SS-101")} className={cx(darkInput, "font-mono")} />
            </label>
            <label className="block">
              <span className="mb-1.5 block font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-on-hero/65">Passcode</span>
              <input type="password" value={passcode} onChange={(e) => setPasscode(e.target.value)} placeholder="••••" className={darkInput} />
            </label>
            {error && (
              <p className="flex items-center gap-1.5 text-[12px] text-[#eaa98a]">
                <ShieldAlert size={14} /> {error}
              </p>
            )}
          </div>
          <div className="mt-auto pt-6">
            <PrimaryButton type="submit" tone="gold" disabled={busy || employeeNo.trim().length < 2 || passcode.trim().length < 4}>
              {busy ? t("Verifying…", "Sinusuri…") : t("Verify & continue", "I-verify at magpatuloy")} <ArrowRight size={17} />
            </PrimaryButton>
          </div>
        </form>
      )}
      {step === "face" && sup && (
        <FaceStep
          person={sup}
          allowInitialEnroll={!hasEnrolledBiometrics(sup)}
          stamp={stamp}
          onCancel={onClose}
          onDone={(r) => {
            setFace(r);
            setStep("site");
          }}
        />
      )}
      {step === "site" && sup && (
        <PhotoStep
          title={t("Photo of the site", "Larawan ng site")}
          body={t(
            `Take a live photo of ${sup.siteName ?? "your site"} so the executive office can confirm you are on location. Uploads are disabled.`,
            `Kumuha ng live na larawan ng ${sup.siteName ?? "site mo"} para makita ng opisina na nasa lokasyon ka. Bawal ang upload.`,
          )}
          label="SITE CHECK-IN"
          stamp={stamp}
          location={location}
          onDone={(img) => {
            setSitePhoto(img);
            setStep("confirm");
          }}
        />
      )}
      {step === "confirm" && sup && face && (
        <>
          <StepHeading
            title={t("Open site session", "Buksan ang site session")}
            body={t("Credentials, 3D Live Face ID and site photo verified.", "Na-verify ang account, 3D Live Face ID at larawan ng site.")}
          />
          <div className="rounded-[24px] bg-on-hero/[0.06] p-5">
            <p className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-gold">{t("Assigned site", "Nakatalagang site")}</p>
            <p className="mt-1 text-[24px] font-semibold leading-tight tracking-tight">{sup.siteName}</p>
            <p className="mt-2 flex items-center gap-1.5 text-[12px] text-on-hero/68">
              <MapPin size={12} /> {location}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-[12px] text-on-hero/68">
              <Clock3 size={12} /> Check-in {fmtTime(nowMinutes())} · {t("session lasts 18 hours", "18 oras ang session")}
            </p>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <ProofTile label={t("Credentials", "Account")} sub={sup.employeeNo} icon={KeyRound} />
            <ProofTile
              img={face.stampedImg}
              label="Face ID"
              sub={face.enrolledDesc ? t("3D Enrolled now", "Na-enroll na") : face.score != null ? `${face.score.toFixed(1)}% match` : "3D Live"}
            />
            <button type="button" onClick={() => setStep("site")} className="text-left">
              <ProofTile img={sitePhoto} label={t("Site photo", "Larawan")} sub={t("Tap to retake", "Pindutin para ulitin")} />
            </button>
          </div>
          {error && <p className="mt-3 rounded-2xl bg-clay/25 px-3.5 py-2.5 text-[12px] text-[#eaa98a]">{error}</p>}
          <div className="mt-auto pt-6">
            <PrimaryButton tone="gold" disabled={busy} onClick={openSite}>
              <Timer size={17} /> {busy ? t("Opening site…", "Binubuksan…") : t("Open site session", "Buksan ang site session")}
            </PrimaryButton>
          </div>
        </>
      )}
    </FlowFrame>
  );
}
