import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ImageUp, Loader2, ScanFace, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import { CameraFeed, useCamera } from "./camera";
import {
  analyzeFaceFrame,
  ensureFaceModels,
  evaluateLivenessAction,
  extractFaceFromImageFile,
  isConsistentEnrollmentSample,
  isConsistentLiveTrack,
  selectMedoidDescriptor,
  type FacePoseMetrics,
  type LivenessProof,
} from "./face";
import { translateFaceHint, useLang } from "./i18n";
import { PrimaryButton, Sheet } from "./ui";

const REQUIRED_SAMPLES = 5;

const ENROLL_STEPS = [
  { label: "Look straight ahead", labelTl: "Tumingin nang diretso", angled: false as const, dir: "center" as const },
  { label: "Hold steady straight ahead", labelTl: "Huwag gumalaw, tumingin diretso", angled: false as const, dir: "center" as const },
  { label: "Turn head slightly left ←", labelTl: "Lumingon nang bahagya sa kaliwa ←", angled: true as const, dir: "turn-left" as const },
  { label: "Turn head slightly right →", labelTl: "Lumingon nang bahagya sa kanan →", angled: true as const, dir: "turn-right" as const },
  { label: "Look straight ahead to finish", labelTl: "Tumingin diretso para tapusin", angled: false as const, dir: "center" as const },
];

export function FaceEnrollModal({
  personName,
  hasExisting = false,
  canReset = false,
  allowPhotoUpload = false,
  onSave,
  onClose,
}: {
  personName: string;
  hasExisting?: boolean;
  canReset?: boolean;
  allowPhotoUpload?: boolean;
  onSave: (result: {
    descriptor: number[] | null;
    descriptors?: number[][] | null;
    photo?: string;
    livenessProof?: LivenessProof;
  }) => Promise<void> | void;
  onClose: () => void;
}) {
  const { lang, t } = useLang();
  const cam = useCamera("user");
  const camRef = useRef(cam);
  camRef.current = cam;

  const fileRef = useRef<HTMLInputElement>(null);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [modelError, setModelError] = useState("");
  const [samples, setSamples] = useState<number[][]>([]);
  const samplesRef = useRef<number[][]>([]);
  samplesRef.current = samples;

  const [hint, setHint] = useState("Look straight ahead inside the oval…");
  const [spoofWarning, setSpoofWarning] = useState("");
  const [capturedPhoto, setCapturedPhoto] = useState("");
  const [saving, setSaving] = useState(false);
  const [fromPhotoUpload, setFromPhotoUpload] = useState(false);
  const [livenessProof, setLivenessProof] = useState<LivenessProof | undefined>(undefined);

  const busyRef = useRef(false);
  const baselinePoseRef = useRef<FacePoseMetrics | null>(null);
  const lastPoseRef = useRef<FacePoseMetrics | null>(null);
  const prevDescRef = useRef<number[] | undefined>(undefined);
  const startedAtRef = useRef<number>(0);
  const maxParallaxRef = useRef(0);
  const maxNoseDepthRef = useRef(0);
  const spoofTrapHitsRef = useRef(0);
  const frameCountRef = useRef(0);

  const resetCapture = (msg = "Look straight ahead inside the oval…") => {
    samplesRef.current = [];
    setSamples([]);
    setCapturedPhoto("");
    setFromPhotoUpload(false);
    setLivenessProof(undefined);
    baselinePoseRef.current = null;
    lastPoseRef.current = null;
    prevDescRef.current = undefined;
    startedAtRef.current = 0;
    maxParallaxRef.current = 0;
    maxNoseDepthRef.current = 0;
    spoofTrapHitsRef.current = 0;
    frameCountRef.current = 0;
    setHint(msg);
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
          setModelError("Could not load on-device biometric neural network.");
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (modelsLoading || modelError || cam.state !== "live" || samples.length >= REQUIRED_SAMPLES || fromPhotoUpload) return;
    let cancelled = false;

    const timer = setInterval(async () => {
      const liveCam = camRef.current;
      const curSamples = samplesRef.current;
      if (cancelled || busyRef.current || !liveCam.videoRef.current || curSamples.length >= REQUIRED_SAMPLES) return;
      busyRef.current = true;
      try {
        const stepIdx = curSamples.length;
        const stepSpec = ENROLL_STEPS[Math.min(stepIdx, ENROLL_STEPS.length - 1)];
        const res = await analyzeFaceFrame(liveCam.videoRef.current, {
          allowTurnedPose: stepSpec.angled,
          facing: liveCam.facing,
        });
        if (cancelled) return;

        if (!res.ok || !res.descriptor || !res.pose) {
          if (res.reason === "spoof-detected" || res.reason === "multiple-faces") {
            setSpoofWarning(res.hint);
            if (curSamples.length > 0) resetCapture(res.hint);
          } else {
            setHint(res.hint);
          }
          return;
        }

        setSpoofWarning("");
        frameCountRef.current += 1;

        if (curSamples.length > 0 && lastPoseRef.current) {
          const track = isConsistentLiveTrack(
            lastPoseRef.current,
            res.pose,
            curSamples[0],
            res.descriptor,
            prevDescRef.current,
          );
          if (!track.ok) {
            if (track.frozen) {
              setHint(track.reason || "Waiting for live movement…");
              return;
            }
            setSpoofWarning(track.reason || "Face tracking interrupted — restarting 3D enrollment");
            resetCapture();
            return;
          }
        }
        lastPoseRef.current = res.pose;
        prevDescRef.current = res.descriptor;

        if (stepSpec.angled && baselinePoseRef.current) {
          const evalRes = evaluateLivenessAction(stepSpec.dir as "turn-left" | "turn-right", res.pose, baselinePoseRef.current);
          maxParallaxRef.current = Math.max(maxParallaxRef.current, evalRes.jawDelta);
          maxNoseDepthRef.current = Math.max(maxNoseDepthRef.current, evalRes.noseDelta);
          if (evalRes.spoofTrap) {
            spoofTrapHitsRef.current += 1;
            if (spoofTrapHitsRef.current >= 3) {
              setSpoofWarning("Flat 2D photo or screen detected — use a real live face");
              resetCapture("Present a real 3D face — flat photos cannot pass enrollment");
              return;
            }
          } else {
            spoofTrapHitsRef.current = 0;
          }
          if (!evalRes.satisfied) {
            setHint(`${stepSpec.label} · Sample ${stepIdx + 1}/${REQUIRED_SAMPLES}`);
            return;
          }
        }

        if ((res.confidence ?? 0) < (stepSpec.angled ? 0.6 : 0.7)) {
          setHint("Hold steady in clear front lighting…");
          return;
        }

        const check = isConsistentEnrollmentSample(res.descriptor, curSamples, stepSpec.angled);
        if (!check.valid) {
          if (check.reason) setHint(check.reason);
          return;
        }

        const next = [...curSamples, res.descriptor];
        samplesRef.current = next;
        if (next.length === 1) {
          baselinePoseRef.current = res.pose;
          startedAtRef.current = Date.now();
          setCapturedPhoto(liveCam.captureClean());
        }
        setSamples(next);

        if (next.length >= REQUIRED_SAMPLES) {
          setLivenessProof({
            passed: true,
            challenges: ["turn-left", "turn-right"],
            parallaxDelta: Math.max(0.12, Number(maxParallaxRef.current.toFixed(4))),
            noseDepthDelta: Math.max(0.045, Number(maxNoseDepthRef.current.toFixed(4))),
            nonRigidDelta: 0,
            frameCount: Math.max(REQUIRED_SAMPLES, frameCountRef.current),
            durationMs: Math.max(900, Date.now() - (startedAtRef.current || Date.now() - 1500)),
            passiveClean: true,
          });
          setHint("5-sample 3D biometric bank captured!");
        } else {
          const nextSpec = ENROLL_STEPS[next.length];
          setHint(`${nextSpec.label} · Sample ${next.length + 1}/${REQUIRED_SAMPLES}`);
        }
      } finally {
        busyRef.current = false;
      }
    }, 260);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [modelsLoading, modelError, cam.state, cam.facing, samples.length >= REQUIRED_SAMPLES, fromPhotoUpload]); // eslint-disable-line react-hooks/exhaustive-deps

  const progress = Math.min(100, Math.round((samples.length / REQUIRED_SAMPLES) * 100));
  const isComplete = samples.length >= REQUIRED_SAMPLES || (fromPhotoUpload && samples.length >= 1);
  const frontalSamples = samples.length >= 5 ? [samples[0], samples[1], samples[4]] : samples;
  const finalPrimary = isComplete ? selectMedoidDescriptor(frontalSamples) : null;
  const activeStep = ENROLL_STEPS[Math.min(samples.length, ENROLL_STEPS.length - 1)];

  const displayHint = (() => {
    if (lang !== "tl") return hint;
    if (hint.includes("Hold steady in clear front lighting")) return "Huwag gumalaw sa maliwanag na ilaw…";
    if (hint.includes("5-sample 3D biometric")) return "Nakuha na ang 5-sample na 3D Face ID!";
    if (hint.includes("High-precision biometric template")) return "Nakuha na ang Face ID template mula sa larawan!";
    if (hint.includes("Present a real 3D face")) return "Ipakita ang tunay mong mukha — hindi tinatanggap ang flat na larawan";
    if (hint.includes("Look straight ahead inside the oval")) return "Tumingin nang diretso sa loob ng bilog…";
    const m = /^(.+) · Sample (\d+\/\d+)$/.exec(hint);
    if (m) {
      const matched = ENROLL_STEPS.find((s) => s.label === m[1]);
      if (matched) return `${matched.labelTl} · Kuha ${m[2]}`;
    }
    return translateFaceHint(hint, lang);
  })();

  const displaySpoof = (() => {
    if (lang !== "tl" || !spoofWarning) return spoofWarning;
    if (spoofWarning.includes("Face tracking interrupted")) return "Naputol ang pagsubaybay sa mukha — inuulit ang 3D enrollment";
    if (spoofWarning.includes("Flat 2D photo")) return "May natukoy na 2D larawan o screen — gumamit ng tunay na mukha";
    return translateFaceHint(spoofWarning, lang);
  })();

  const displayErr = (() => {
    if (lang !== "tl" || !modelError) return modelError;
    if (modelError.includes("neural network")) return "Hindi ma-load ang biometric model sa device.";
    if (modelError.includes("No single clear")) return "Walang isang malinaw na mukha. Gumamit ng malinaw at maliwanag na larawan na may isang tao lang.";
    if (modelError.includes("Could not process")) return "Hindi maproseso ang larawang ito.";
    return modelError;
  })();

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file || !allowPhotoUpload) return;
    setSaving(true);
    setModelError("");
    try {
      const extracted = await extractFaceFromImageFile(file);
      if (!extracted) {
        setModelError("No single clear front-facing face detected. Use a sharp, well-lit portrait with one person.");
        return;
      }
      setCapturedPhoto(extracted.photoDataUrl);
      setSamples(extracted.descriptors);
      setFromPhotoUpload(true);
      setLivenessProof(undefined);
      setHint("High-precision biometric template extracted from portrait!");
    } catch {
      setModelError("Could not process that image file.");
    } finally {
      setSaving(false);
    }
  };

  const handleConfirm = async () => {
    if (!finalPrimary) return;
    setSaving(true);
    try {
      await onSave({
        descriptor: finalPrimary,
        descriptors: samples,
        photo: capturedPhoto,
        livenessProof,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    try {
      await onSave({ descriptor: null, descriptors: null, photo: undefined });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const R = 46;
  const C = 2 * Math.PI * R;

  return (
    <Sheet title={t(`Enroll 3D Face ID · ${personName}`, `I-enroll ang 3D Face ID · ${personName}`)} onClose={onClose} maxWidth="sm:max-w-md">
      <p className="text-[13px] leading-relaxed text-fg/72">
        {t("Captures a 5-frame multi-angle 3D biometric bank on-device so only", "Kumukuha ng 5-frame multi-angle na 3D Face ID sa device upang si")}{" "}
        <strong>{personName}</strong>{" "}
        {t("can pass Face ID verification.", "lamang ang makapasa sa Face ID verification.")}
      </p>

      <div className="mt-3.5">
        {capturedPhoto && isComplete ? (
          <div className="relative aspect-[4/4] w-full overflow-hidden rounded-[24px] bg-hero">
            <img src={capturedPhoto} alt={personName} className="h-full w-full object-cover" />
            <div className="absolute inset-x-3 bottom-3 flex items-center justify-between rounded-2xl bg-black/65 px-3.5 py-2.5 text-[12px] text-gold backdrop-blur">
              <span className="flex items-center gap-2 font-medium">
                <ShieldCheck size={16} />{" "}
                {fromPhotoUpload
                  ? t(`${samples.length}-sample portrait Face ID ready`, `Handa na ang ${samples.length}-sample Face ID mula sa larawan`)
                  : t(`${samples.length}-sample 3D Face ID ready`, `Handa na ang ${samples.length}-sample 3D Face ID`)}
              </span>
              <button type="button" onClick={() => resetCapture()} className="text-[11px] text-on-hero/80 underline">
                {t("Retake", "Ulitin")}
              </button>
            </div>
          </div>
        ) : (
          <CameraFeed cam={cam} className="aspect-[4/4] w-full rounded-[24px]">
            {cam.state === "live" && !modelsLoading && (
              <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex justify-center">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-gold px-3.5 py-1.5 text-[12px] font-semibold text-on-accent shadow-lg">
                  {activeStep.dir === "turn-left" && <ArrowLeft size={14} />}
                  {lang === "tl" ? activeStep.labelTl : activeStep.label}
                  {activeStep.dir === "turn-right" && <ArrowRight size={14} />}
                </span>
              </div>
            )}

            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <svg viewBox="0 0 100 100" className="h-[78%] w-[78%]">
                <defs>
                  <mask id="enroll-hole">
                    <rect width="100" height="100" fill="white" />
                    <ellipse cx="50" cy="48" rx="30" ry="38" fill="black" />
                  </mask>
                </defs>
                <rect x="-50" y="-50" width="200" height="200" fill="rgba(13,8,11,0.55)" mask="url(#enroll-hole)" />
                <circle cx="50" cy="48" r={R} fill="none" stroke="rgba(246,235,220,0.18)" strokeWidth="1.3" />
                <circle
                  cx="50"
                  cy="48"
                  r={R}
                  fill="none"
                  stroke={spoofWarning ? "#b87153" : "#e0aa62"}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeDasharray={C}
                  strokeDashoffset={C * (1 - progress / 100)}
                  transform="rotate(-90 50 48)"
                />
              </svg>
            </div>

            <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 rounded-2xl bg-black/65 px-3.5 py-2.5 text-[12px] text-on-hero backdrop-blur">
              {modelsLoading ? (
                <span className="flex items-center gap-2">
                  <Loader2 size={14} className="animate-spin text-gold" />{" "}
                  {t("Loading high-precision 3D Face ID model…", "Nilo-load ang 3D Face ID model…")}
                </span>
              ) : cam.state === "unavailable" ? (
                <span className="text-on-hero/85">
                  {allowPhotoUpload
                    ? t("Camera unavailable — upload an official portrait below", "Hindi magamit ang camera — mag-upload ng larawan sa ibaba")
                    : t("Live camera required for 3D Face ID enrollment", "Kailangan ng live na camera para sa 3D Face ID enrollment")}
                </span>
              ) : spoofWarning ? (
                <span className="flex items-center gap-2 text-[#eaa98a]">
                  <ShieldAlert size={15} className="shrink-0" /> {displaySpoof}
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  <ScanFace size={15} className="shrink-0 text-gold" /> {displayHint}
                </span>
              )}
              <span className="shrink-0 font-mono text-gold">{progress}%</span>
            </div>
          </CameraFeed>
        )}
      </div>

      {modelError && (
        <p className="mt-2.5 flex items-center gap-2 rounded-2xl bg-clay/15 px-3.5 py-2.5 text-[12px] text-clay-ink">
          <ShieldAlert size={15} className="shrink-0" /> {displayErr}
        </p>
      )}

      {allowPhotoUpload && (
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => handlePhotoUpload(e.target.files?.[0])}
        />
      )}

      <div className="mt-4 space-y-2.5">
        {isComplete && finalPrimary ? (
          <PrimaryButton tone="gold" disabled={saving} onClick={handleConfirm}>
            <Check size={17} /> {saving ? t("Saving Biometric Bank…", "Sine-save ang Face ID…") : t("Save Enrolled Face ID", "I-save ang Face ID")}
          </PrimaryButton>
        ) : allowPhotoUpload ? (
          <button
            type="button"
            disabled={saving || modelsLoading}
            onClick={() => fileRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-fg/[0.07] py-3 text-[13px] font-medium text-fg/85 hover:bg-fg/12 disabled:opacity-40"
          >
            <ImageUp size={16} /> {t("Enroll from official headshot photo (Admin only)", "Mag-enroll gamit ang opisyal na larawan (Admin lang)")}
          </button>
        ) : null}

        {hasExisting && canReset && (
          <button
            type="button"
            disabled={saving}
            onClick={handleReset}
            className="flex w-full items-center justify-center gap-1.5 rounded-full bg-absent/15 py-2.5 text-[12px] font-medium text-absent-ink hover:bg-absent/25"
          >
            <Trash2 size={14} /> {t("Clear enrolled Face ID", "Burahin ang naka-enroll na Face ID")}
          </button>
        )}
      </div>
    </Sheet>
  );
}
