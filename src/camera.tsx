import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { CameraOff, Loader2, RefreshCw, SwitchCamera } from "lucide-react";
import { useLang } from "./i18n";
import { cx } from "./ui";

export type Facing = "user" | "environment";
export type CamState = "starting" | "live" | "unavailable";

async function openBestCameraStream(facing: Facing, preferredDeviceId?: string): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Camera API unavailable (HTTPS required)");
  }

  const attempts: MediaStreamConstraints[] = preferredDeviceId
    ? [
        { video: { deviceId: { exact: preferredDeviceId }, width: { ideal: 960, max: 1280 }, height: { ideal: 720, max: 960 }, frameRate: { ideal: 24, max: 30 } }, audio: false },
        { video: { deviceId: { exact: preferredDeviceId } }, audio: false },
      ]
    : [
        { video: { facingMode: { ideal: facing }, width: { ideal: 960, max: 1280 }, height: { ideal: 720, max: 960 }, frameRate: { ideal: 24, max: 30 } }, audio: false },
        { video: { facingMode: { ideal: facing }, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false },
        { video: { facingMode: facing }, audio: false },
        { video: true, audio: false },
      ];

  let lastErr: unknown;
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      lastErr = err;
      const name = err instanceof Error ? err.name : "";
      // Don't retry if user explicitly denied permission
      if (name === "NotAllowedError" || name === "PermissionDeniedError") throw err;
    }
  }
  throw lastErr ?? new Error("Could not open camera");
}

function applyOptimalTrackSettings(stream: MediaStream) {
  const track = stream.getVideoTracks()[0];
  if (!track || typeof track.getCapabilities !== "function" || typeof track.applyConstraints !== "function") return;
  try {
    const caps = track.getCapabilities() as Record<string, unknown>;
    const advanced: Record<string, unknown> = {};
    if (Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) advanced.focusMode = "continuous";
    if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes("continuous")) advanced.exposureMode = "continuous";
    if (Array.isArray(caps.whiteBalanceMode) && caps.whiteBalanceMode.includes("continuous")) advanced.whiteBalanceMode = "continuous";
    if (Object.keys(advanced).length > 0) {
      void track.applyConstraints({ advanced: [advanced as MediaTrackConstraintSet] }).catch(() => {});
    }
  } catch {
    // Ignore unsupported camera capability extensions
  }
}

function waitForVideoDimensions(video: HTMLVideoElement, timeoutMs = 3500): Promise<void> {
  if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      video.removeEventListener("loadedmetadata", onReady);
      video.removeEventListener("canplay", onReady);
      resolve();
    };
    const onReady = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    video.addEventListener("loadedmetadata", onReady);
    video.addEventListener("canplay", onReady);
  });
}

export function useCamera(initialFacing: Facing) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [facing, setFacing] = useState<Facing>(initialFacing);
  const [state, setState] = useState<CamState>("starting");
  const [errorReason, setErrorReason] = useState<string>("");
  const [canSwitch, setCanSwitch] = useState(false);
  const [deviceIds, setDeviceIds] = useState<string[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setFacing(initialFacing);
    setActiveDeviceId(undefined);
  }, [initialFacing]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    setState("starting");
    setErrorReason("");

    const fallbackTimer = setTimeout(() => {
      if (!cancelled) setState((s) => (s === "starting" ? "unavailable" : s));
    }, 8000);

    (async () => {
      try {
        stream = await openBestCameraStream(facing, activeDeviceId);
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        applyOptimalTrackSettings(stream);
        const v = videoRef.current;
        if (v) {
          v.srcObject = stream;
          await v.play().catch(() => {});
          await waitForVideoDimensions(v);
        }
        const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        const cams = devices.filter((d) => d.kind === "videoinput");
        if (!cancelled) {
          setDeviceIds(cams.map((d) => d.deviceId).filter(Boolean));
          setCanSwitch(cams.length > 1);
          setState("live");
        }
      } catch (err) {
        if (!cancelled) {
          const name = err instanceof Error ? err.name : "";
          const msg = err instanceof Error ? err.message : "";
          if (msg.includes("HTTPS")) {
            setErrorReason("https-required");
          } else if (name === "NotAllowedError" || name === "PermissionDeniedError") {
            setErrorReason("denied");
          } else if (name === "NotReadableError" || name === "TrackStartError") {
            setErrorReason("busy");
          } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
            setErrorReason("not-found");
          } else {
            setErrorReason("unavailable");
          }
          setState("unavailable");
        }
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(fallbackTimer);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [facing, activeDeviceId, attempt]);

  const toggleFacing = useCallback(() => {
    if (deviceIds.length > 2 && activeDeviceId) {
      const idx = deviceIds.indexOf(activeDeviceId);
      const nextIdx = (idx + 1) % deviceIds.length;
      setActiveDeviceId(deviceIds[nextIdx]);
      return;
    }
    setActiveDeviceId(undefined);
    setFacing((f) => (f === "user" ? "environment" : "user"));
  }, [deviceIds, activeDeviceId]);

  const retry = useCallback(() => {
    setActiveDeviceId(undefined);
    setAttempt((n) => n + 1);
  }, []);

  const captureClean = useCallback(() => {
    const W = 360;
    const H = 360;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d")!;
    const v = videoRef.current;
    if (state === "live" && v && v.videoWidth) {
      const scale = Math.max(W / v.videoWidth, H / v.videoHeight);
      const dw = v.videoWidth * scale;
      const dh = v.videoHeight * scale;
      ctx.save();
      if (facing === "user") {
        ctx.translate(W, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh);
      ctx.restore();
    } else {
      paintFallbackFrame(ctx, W, H, facing);
    }
    return c.toDataURL("image/jpeg", 0.8);
  }, [state, facing]);

  const capture = useCallback(
    (stamp: string[], badgeLabel?: string) => {
      const W = 720;
      const H = 960;
      const c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      const ctx = c.getContext("2d")!;
      const v = videoRef.current;
      const isLive = state === "live" && v && v.videoWidth > 0;
      if (isLive && v) {
        const scale = Math.max(W / v.videoWidth, H / v.videoHeight);
        const dw = v.videoWidth * scale;
        const dh = v.videoHeight * scale;
        ctx.save();
        if (facing === "user") {
          ctx.translate(W, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh);
        ctx.restore();
      } else {
        paintFallbackFrame(ctx, W, H, facing);
      }
      const g = ctx.createLinearGradient(0, H - 220, 0, H);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, "rgba(0,0,0,0.82)");
      ctx.fillStyle = g;
      ctx.fillRect(0, H - 220, W, 220);
      ctx.fillStyle = isLive ? "#e0aa62" : "#b87153";
      ctx.font = "600 24px 'Geist Mono', monospace";
      ctx.fillText(badgeLabel || (isLive ? "● ARC-TRACK LIVE CAPTURE" : "○ NO-CAMERA FALLBACK"), 36, H - 116);
      ctx.fillStyle = "#f3e7d6";
      ctx.font = "500 22px 'Geist Mono', monospace";
      stamp.forEach((s, i) => ctx.fillText(s, 36, H - 74 + i * 32));
      return c.toDataURL("image/jpeg", 0.76);
    },
    [state, facing],
  );

  return { videoRef, state, errorReason, facing, canSwitch, toggleFacing, retry, capture, captureClean };
}

function paintFallbackFrame(ctx: CanvasRenderingContext2D, W: number, H: number, facing: Facing) {
  const g = ctx.createLinearGradient(0, 0, W, H);
  if (facing === "user") {
    g.addColorStop(0, "#4a3442");
    g.addColorStop(1, "#1a1016");
  } else {
    g.addColorStop(0, "#d9b98a");
    g.addColorStop(0.5, "#827985");
    g.addColorStop(1, "#2e1a28");
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  if (facing === "user") {
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.beginPath();
    ctx.ellipse(W / 2, H * 0.42, W * 0.2, H * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(W / 2, H * 0.95, W * 0.42, H * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    for (let i = 0; i < 6; i++) ctx.fillRect(60 + i * 110, 180 + (i % 2) * 40, 80, 420 - (i % 3) * 60);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.fillRect(0, H * 0.68, W, H * 0.32);
  }
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.font = "500 20px 'Geist Mono', monospace";
  ctx.fillText("ARC-TRACK · NO CAMERA STREAM", 36, 56);
}

export function CameraFeed({
  cam,
  className,
  children,
}: {
  cam: ReturnType<typeof useCamera>;
  className?: string;
  children?: ReactNode;
}) {
  const { t } = useLang();
  const reasonText =
    cam.errorReason === "https-required"
      ? t("Camera API unavailable (HTTPS required)", "Hindi magamit ang camera (kailangan ng HTTPS)")
      : cam.errorReason === "denied"
        ? t("Camera permission denied — allow camera access in browser settings", "Tinanggihan ang camera — payagan ito sa settings ng browser")
        : cam.errorReason === "busy"
          ? t("Camera busy — close other apps using the camera and retry", "Ginagamit ng ibang app ang camera — isara ito at subukan ulit")
          : cam.errorReason === "not-found"
            ? t("No camera detected on this device", "Walang nakitang camera sa device na ito")
            : cam.errorReason === "unavailable"
              ? t("Camera unavailable — tap Retry or switch lens", "Hindi magamit ang camera — pindutin ang Subukan ulit o palitan ang lens")
              : cam.errorReason || t("No live camera detected", "Walang live na camera na nakita");

  return (
    <div className={cx("relative overflow-hidden bg-hero", className)}>
      <video
        ref={cam.videoRef}
        playsInline
        muted
        className={cx(
          "absolute inset-0 h-full w-full object-cover",
          cam.facing === "user" && "-scale-x-100",
          cam.state !== "live" && "opacity-0",
        )}
      />
      {cam.state === "live" && cam.canSwitch && (
        <button
          type="button"
          onClick={cam.toggleFacing}
          aria-label={t("Switch camera", "Palitan ang camera")}
          title={t("Switch camera", "Palitan ang camera")}
          className="absolute right-3 top-3 z-20 grid h-9 w-9 place-items-center rounded-full bg-black/45 text-on-hero backdrop-blur hover:bg-black/60"
        >
          <SwitchCamera size={16} />
        </button>
      )}
      {cam.state === "unavailable" && (
        <div
          className={cx(
            "anim-drift absolute inset-0",
            cam.facing === "user"
              ? "bg-[linear-gradient(135deg,#4a3442,#1a1016,#35222f)]"
              : "bg-[linear-gradient(135deg,#d9b98a,#827985,#2e1a28,#b87153)]",
          )}
        >
          <div className="absolute left-3 right-3 top-3 z-20 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 text-[10px] font-medium text-on-hero/85 backdrop-blur">
              <CameraOff size={11} className="shrink-0" /> {reasonText}
            </span>
            <button
              type="button"
              onClick={cam.retry}
              className="flex shrink-0 items-center gap-1 rounded-full bg-black/45 px-2.5 py-1 text-[10px] font-medium text-on-hero/90 backdrop-blur hover:bg-black/65"
            >
              <RefreshCw size={10} /> {t("Retry", "Subukan ulit")}
            </button>
          </div>
        </div>
      )}
      {cam.state === "starting" && (
        <div className="absolute inset-0 grid place-items-center text-on-hero/75">
          <div className="flex flex-col items-center gap-2 text-[12px]">
            <Loader2 className="animate-spin" size={22} />
            {t("Initializing live camera…", "Binubuksan ang live na camera…")}
          </div>
        </div>
      )}
      {children}
    </div>
  );
}
