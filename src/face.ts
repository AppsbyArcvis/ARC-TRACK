import {
  cosineSimilarity,
  euclideanDistance,
  evaluateLivenessAction,
  generateLivenessChallenges,
  isConsistentLiveTrack,
  LIVENESS_ACTION_META,
  selectMedoidDescriptor,
  validateLivenessProof,
  verifyFaceAgainstProfile,
  type BiometricStrictness,
  type FacePoseMetrics,
  type LivenessAction,
  type LivenessProof,
} from "../shared/biometrics";

export {
  cosineSimilarity,
  euclideanDistance,
  evaluateLivenessAction,
  generateLivenessChallenges,
  isConsistentLiveTrack,
  LIVENESS_ACTION_META,
  selectMedoidDescriptor,
  validateLivenessProof,
  verifyFaceAgainstProfile,
};
export type { BiometricStrictness, FacePoseMetrics, LivenessAction, LivenessProof };

type FaceApiModule = typeof import("@vladmandic/face-api");

export type BiometricRejectionReason =
  | "no-face"
  | "multiple-faces"
  | "low-confidence"
  | "too-far"
  | "off-center"
  | "tilted"
  | "turned"
  | "spoof-detected";

export interface FaceFrameAnalysis {
  ok: boolean;
  reason?: BiometricRejectionReason;
  hint: string;
  descriptor?: number[];
  confidence?: number;
  pose?: FacePoseMetrics;
}

let faceApiMod: FaceApiModule | null = null;
let modelsPromise: Promise<FaceApiModule> | null = null;
let modelsReady = false;
let spoofCanvas: HTMLCanvasElement | null = null;
let workCanvas: HTMLCanvasElement | null = null;

// Precomputed gamma-lift lookup table (gamma ~ 0.72) for dim/low-light phone cameras
const LOW_LIGHT_LUT = new Uint8ClampedArray(256);
for (let i = 0; i < 256; i++) {
  LOW_LIGHT_LUT[i] = Math.min(255, Math.round(Math.pow(i / 255, 0.72) * 255));
}

/**
 * Normalizes any phone camera stream (4K, 1080p, portrait 9:16, landscape 16:9, or low-light)
 * into a fast <= 512px working canvas with automatic low-light gamma lifting.
 */
function prepareNormalizedFrame(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
): {
  input: HTMLCanvasElement | HTMLVideoElement | HTMLImageElement;
  w: number;
  h: number;
  scaleX: number;
  scaleY: number;
  lighting: "ok" | "dark" | "glare";
} {
  const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (typeof document === "undefined" || !srcW || !srcH) {
    return { input: source, w: srcW, h: srcH, scaleX: 1, scaleY: 1, lighting: "ok" };
  }

  const maxDim = 512;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(64, Math.round(srcW * scale));
  const h = Math.max(64, Math.round(srcH * scale));

  if (!workCanvas) workCanvas = document.createElement("canvas");
  if (workCanvas.width !== w || workCanvas.height !== h) {
    workCanvas.width = w;
    workCanvas.height = h;
  }
  const ctx = workCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return { input: source, w: srcW, h: srcH, scaleX: 1, scaleY: 1, lighting: "ok" };
  }

  ctx.drawImage(source, 0, 0, w, h);

  // Sample center region luminance to detect dim lighting or harsh backlight glare
  let lighting: "ok" | "dark" | "glare" = "ok";
  try {
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const x0 = Math.floor(w * 0.22);
    const x1 = Math.ceil(w * 0.78);
    const y0 = Math.floor(h * 0.18);
    const y1 = Math.ceil(h * 0.82);
    let lumSum = 0;
    let brightCount = 0;
    let samples = 0;
    for (let y = y0; y < y1; y += 3) {
      for (let x = x0; x < x1; x += 3) {
        const idx = (y * w + x) * 4;
        const l = 0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2];
        lumSum += l;
        if (l > 242) brightCount++;
        samples++;
      }
    }
    const meanLum = lumSum / Math.max(1, samples);
    const brightRatio = brightCount / Math.max(1, samples);

    if (meanLum < 72) {
      lighting = meanLum < 40 ? "dark" : "ok";
      // Lift shadows gently with LUT so dim phone cameras still yield accurate 128-D descriptors
      for (let i = 0; i < d.length; i += 4) {
        d[i] = LOW_LIGHT_LUT[d[i]];
        d[i + 1] = LOW_LIGHT_LUT[d[i + 1]];
        d[i + 2] = LOW_LIGHT_LUT[d[i + 2]];
      }
      ctx.putImageData(imgData, 0, 0);
    } else if (brightRatio > 0.35 && meanLum > 205) {
      lighting = "glare";
    }
  } catch {
    // Keep un-enhanced working canvas if getImageData fails
  }

  return {
    input: workCanvas,
    w,
    h,
    scaleX: srcW / w,
    scaleY: srcH / h,
    lighting,
  };
}

/**
 * Loads high-accuracy SsdMobilenetv1 + full 68-point FaceLandmark68Net + 128-D ResNet-34 FaceRecognitionNet.
 */
export function ensureFaceModels(): Promise<FaceApiModule> {
  if (modelsReady && faceApiMod) return Promise.resolve(faceApiMod);
  if (modelsPromise) return modelsPromise;

  modelsPromise = (async () => {
    const faceapi = await import("@vladmandic/face-api");
    const base = `${import.meta.env.BASE_URL}face-models`.replace(/\/+$/, "");
    await Promise.all([
      faceapi.nets.ssdMobilenetv1.loadFromUri(base),
      faceapi.nets.faceLandmark68Net.loadFromUri(base),
      faceapi.nets.faceRecognitionNet.loadFromUri(base),
    ]);
    faceApiMod = faceapi;
    modelsReady = true;
    return faceapi;
  })().catch((err) => {
    modelsPromise = null;
    throw err;
  });

  return modelsPromise;
}

export function areFaceModelsLoaded(): boolean {
  return modelsReady;
}

function centroid(pts: { x: number; y: number }[]): { x: number; y: number } {
  let sx = 0;
  let sy = 0;
  for (const p of pts) {
    sx += p.x;
    sy += p.y;
  }
  const n = pts.length || 1;
  return { x: sx / n, y: sy / n };
}

/**
 * Passive Presentation Attack Detection (PAD) for backlit screens & moiré pixel grids.
 * Always runs on the raw unmodified video frame so low-light lifting cannot mask glare/moiré.
 */
function analyzeScreenSpoof(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  box: { x: number; y: number; width: number; height: number },
  srcW: number,
  srcH: number,
): { spoof: boolean; hint?: string } {
  if (typeof document === "undefined" || !srcW || !srcH) return { spoof: false };
  if (!spoofCanvas) {
    spoofCanvas = document.createElement("canvas");
    spoofCanvas.width = 128;
    spoofCanvas.height = 128;
  }
  const ctx = spoofCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { spoof: false };

  const padX = box.width * 0.15;
  const padY = box.height * 0.15;
  const sx = Math.max(0, Math.floor(box.x - padX));
  const sy = Math.max(0, Math.floor(box.y - padY));
  const sw = Math.max(16, Math.min(srcW - sx, Math.ceil(box.width + padX * 2)));
  const sh = Math.max(16, Math.min(srcH - sy, Math.ceil(box.height + padY * 2)));

  try {
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, 128, 128);
    const { data } = ctx.getImageData(0, 0, 128, 128);
    const lum = (x: number, y: number) => {
      const idx = (y * 128 + x) * 4;
      return 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    };

    let highFreqSum = 0;
    let coarseSum = 0;
    let innerCount = 0;
    let clippedWhite = 0;
    let innerLumSum = 0;

    for (let y = 24; y < 104; y++) {
      for (let x = 24; x < 104; x++) {
        const idx = (y * 128 + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const c = 0.299 * r + 0.587 * g + 0.114 * b;
        const hf =
          Math.abs(2 * c - lum(x - 1, y) - lum(x + 1, y)) +
          Math.abs(2 * c - lum(x, y - 1) - lum(x, y + 1));
        const cg =
          Math.abs(lum(x + 2, y) - lum(x - 2, y)) +
          Math.abs(lum(x, y + 2) - lum(x, y - 2));
        highFreqSum += hf;
        coarseSum += cg;
        innerLumSum += c;
        if (r > 249 && g > 249 && b > 249) clippedWhite++;
        innerCount++;
      }
    }

    let borderCount = 0;
    let borderDark = 0;
    let borderLumSum = 0;
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        if (x >= 12 && x < 116 && y >= 12 && y < 116) continue;
        const l = lum(x, y);
        borderLumSum += l;
        if (l < 45) borderDark++;
        borderCount++;
      }
    }

    const meanHigh = highFreqSum / Math.max(1, innerCount);
    const meanCoarse = coarseSum / Math.max(1, innerCount);
    // Calibrated so heavily-sharpened budget Android front ISPs don't false-trigger while screen moiré still triggers
    const moireDetected = meanHigh > 15 && meanHigh / (meanCoarse + 1) > 1.75;

    const clippedRatio = clippedWhite / Math.max(1, innerCount);
    const borderDarkRatio = borderDark / Math.max(1, borderCount);
    const innerMeanLum = innerLumSum / Math.max(1, innerCount);
    const borderMeanLum = borderLumSum / Math.max(1, borderCount);
    const glareBezelDetected =
      clippedRatio > 0.18 && borderDarkRatio > 0.48 && innerMeanLum - borderMeanLum > 100;

    if (moireDetected || glareBezelDetected) {
      return {
        spoof: true,
        hint: "Screen or photo reflection detected — present your live face directly",
      };
    }
  } catch {
    return { spoof: false };
  }
  return { spoof: false };
}

/**
 * Multi-gate biometric frame analyzer with SsdMobilenetv1 + 68-landmark 3D pose & passive anti-spoof forensics.
 */
export async function analyzeFaceFrame(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  opts: {
    allowSmallerCrop?: boolean;
    allowTurnedPose?: boolean;
    facing?: "user" | "environment";
    skipPassiveSpoof?: boolean;
  } = {},
): Promise<FaceFrameAnalysis> {
  const faceapi = await ensureFaceModels();

  if (source instanceof HTMLVideoElement && (source.readyState < 2 || !source.videoWidth)) {
    return { ok: false, reason: "no-face", hint: "Waiting for live camera stream…" };
  }

  const rawW = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const rawH = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  const frame = source instanceof HTMLVideoElement ? prepareNormalizedFrame(source) : { input: source, w: rawW, h: rawH, scaleX: 1, scaleY: 1, lighting: "ok" as const };

  const detectorOpts = new faceapi.SsdMobilenetv1Options({
    minConfidence: opts.allowTurnedPose ? 0.52 : 0.58,
    maxResults: 4,
  });

  const detections = await faceapi
    .detectAllFaces(frame.input, detectorOpts)
    .withFaceLandmarks(false)
    .withFaceDescriptors();

  if (!detections || detections.length === 0) {
    const hint =
      frame.lighting === "dark"
        ? "Too dark — move toward light or brighten your phone screen"
        : frame.lighting === "glare"
          ? "Strong backlight detected — turn away from bright windows"
          : "Center face inside the oval in clear front lighting";
    return { ok: false, reason: "no-face", hint };
  }

  if (detections.length > 1) {
    return {
      ok: false,
      reason: "multiple-faces",
      hint: "Multiple faces detected — only the badge holder may be in view",
    };
  }

  const det = detections[0];
  const score = det.detection.score;
  const minScore = opts.allowTurnedPose ? 0.55 : 0.63;
  if (score < minScore) {
    const hint =
      frame.lighting === "dark"
        ? "Low light — step into brighter front lighting"
        : frame.lighting === "glare"
          ? "Glare detected — angle slightly away from bright light"
          : "Hold steady in brighter, even front lighting";
    return { ok: false, reason: "low-confidence", hint };
  }

  const srcW = frame.w;
  const srcH = frame.h;
  const box = det.detection.box;

  // Normalize face scale against the shorter frame dimension so portrait 9:16 iPhones and wide 16:9 Androids behave consistently
  const shortDim = Math.max(1, Math.min(srcW, srcH));
  const relWidth = box.width / shortDim;
  const centerX = srcW ? (box.x + box.width / 2) / srcW : 0.5;
  const centerY = srcH ? (box.y + box.height / 2) / srcH : 0.5;
  const boxAspect = box.width / Math.max(1, box.height);

  const minRelWidth = opts.allowSmallerCrop ? 0.14 : 0.2;
  const minPixelWidth = opts.allowSmallerCrop ? 52 : 68;
  if (relWidth < minRelWidth || box.width < minPixelWidth) {
    return { ok: false, reason: "too-far", hint: "Move closer so the face fills the oval" };
  }

  if (!opts.allowSmallerCrop && (centerX < 0.16 || centerX > 0.84 || centerY < 0.14 || centerY > 0.86)) {
    return { ok: false, reason: "off-center", hint: "Center the face inside the oval" };
  }

  const pos = det.landmarks.positions;
  const leftEye = centroid(det.landmarks.getLeftEye());
  const rightEye = centroid(det.landmarks.getRightEye());
  const eyeVecX = rightEye.x - leftEye.x;
  const eyeVecY = rightEye.y - leftEye.y;
  const eyeDist = Math.hypot(eyeVecX, eyeVecY) || 1;
  const eyeUnitX = eyeVecX / eyeDist;
  const eyeUnitY = eyeVecY / eyeDist;

  const rollDeg = Math.abs(Math.atan2(eyeVecY, eyeVecX) * (180 / Math.PI));
  if (rollDeg > 24) {
    return { ok: false, reason: "tilted", hint: "Keep head upright and level" };
  }

  const jawLeft = centroid([pos[1], pos[2], pos[3]]);
  const jawRight = centroid([pos[13], pos[14], pos[15]]);
  const jawMidX = (jawLeft.x + jawRight.x) * 0.5;
  const jawMidY = (jawLeft.y + jawRight.y) * 0.5;
  const jawWidth = Math.hypot(jawRight.x - jawLeft.x, jawRight.y - jawLeft.y) || 1;

  const noseBridge = pos[27];
  const noseTip = pos[30] || det.landmarks.getNose()[3] || det.landmarks.getNose()[0];

  const rawJawYaw = ((noseTip.x - jawMidX) * eyeUnitX + (noseTip.y - jawMidY) * eyeUnitY) / (jawWidth * 0.5);
  const rawNoseBridgeYaw =
    noseBridge && noseTip
      ? ((noseTip.x - noseBridge.x) * eyeUnitX + (noseTip.y - noseBridge.y) * eyeUnitY) / eyeDist
      : 0;

  const facing = opts.facing ?? "user";
  const mirrorSign = facing === "user" ? -1 : 1;
  const screenJawYaw = mirrorSign * rawJawYaw;
  const screenNoseYaw = mirrorSign * rawNoseBridgeYaw;

  const dLeft = Math.max(0, noseTip.x - leftEye.x);
  const dRight = Math.max(0, rightEye.x - noseTip.x);
  const yawSymmetry = Math.min(dLeft, dRight) / Math.max(dLeft, dRight, 1e-5);

  if (!opts.allowTurnedPose && (yawSymmetry < 0.42 || Math.abs(rawJawYaw) > 0.18)) {
    return { ok: false, reason: "turned", hint: "Look straight ahead directly at the camera" };
  }
  if (opts.allowTurnedPose && yawSymmetry < 0.12) {
    return { ok: false, reason: "turned", hint: "Keep the face visible inside the oval" };
  }

  const mouthWidth = pos[54] && pos[48] ? Math.hypot(pos[54].x - pos[48].x, pos[54].y - pos[48].y) : eyeDist * 0.8;
  const mouthOpen = pos[66] && pos[62] ? Math.hypot(pos[66].x - pos[62].x, pos[66].y - pos[62].y) : 0;
  const mouthWidthRatio = mouthWidth / eyeDist;
  const mouthOpenRatio = mouthOpen / Math.max(1, mouthWidth);

  if (source instanceof HTMLVideoElement && !opts.skipPassiveSpoof) {
    const rawBox = {
      x: box.x * frame.scaleX,
      y: box.y * frame.scaleY,
      width: box.width * frame.scaleX,
      height: box.height * frame.scaleY,
    };
    const padCheck = analyzeScreenSpoof(source, rawBox, rawW, rawH);
    if (padCheck.spoof) {
      return {
        ok: false,
        reason: "spoof-detected",
        hint: padCheck.hint || "Screen or photo reflection detected — present your live face directly",
      };
    }
  }

  return {
    ok: true,
    hint: "Face aligned",
    descriptor: Array.from(det.descriptor).map((v) => Number(v.toFixed(6))),
    confidence: score,
    pose: {
      rollDeg,
      rawJawYaw,
      rawNoseBridgeYaw,
      screenJawYaw,
      screenNoseYaw,
      yawSymmetry,
      mouthWidthRatio,
      mouthOpenRatio,
      boxCenter: { x: centerX, y: centerY },
      relWidth,
      boxAspect,
    },
  };
}

/** Extracts a single high-precision 128-D descriptor bank from an uploaded official portrait photo. */
export async function extractFaceFromImageFile(
  file: File,
): Promise<{ descriptor: number[]; descriptors: number[][]; photoDataUrl: string; error?: string } | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });

    const c = document.createElement("canvas");
    const maxDim = 840;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    c.width = Math.max(1, Math.round(img.width * scale));
    c.height = Math.max(1, Math.round(img.height * scale));
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0, c.width, c.height);

    const res = await analyzeFaceFrame(c, { allowSmallerCrop: true, skipPassiveSpoof: true });
    if (!res.ok || !res.descriptor) {
      return null;
    }
    return {
      descriptor: res.descriptor,
      descriptors: [res.descriptor],
      photoDataUrl: c.toDataURL("image/jpeg", 0.86),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Validates that a new live enrollment sample belongs to the exact same face as sample #1
 * (rejecting motion blur or another person entering the frame) and is not a frozen duplicate frame.
 */
export function isConsistentEnrollmentSample(
  candidate: number[],
  existingSamples: number[][],
  isAngled = false,
): {
  valid: boolean;
  reason?: string;
} {
  if (candidate.length !== 128) return { valid: false, reason: "Invalid biometric vector" };
  if (existingSamples.length === 0) return { valid: true };

  const anchor = existingSamples[0];
  const distToAnchor = euclideanDistance(candidate, anchor);
  const cosToAnchor = cosineSimilarity(candidate, anchor);
  const maxDist = isAngled ? 0.42 : 0.34;
  const minCos = isAngled ? 0.9 : 0.935;
  if (distToAnchor > maxDist || cosToAnchor < minCos) {
    return { valid: false, reason: "Keep the same live face steady inside the oval" };
  }

  const prev = existingSamples[existingSamples.length - 1];
  const distToPrev = euclideanDistance(candidate, prev);
  if (distToPrev < 0.005) {
    return { valid: false, reason: "Waiting for live movement…" };
  }

  return { valid: true };
}
