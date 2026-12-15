export type BiometricStrictness = "strict" | "standard";

export type LivenessAction = "turn-left" | "turn-right" | "smile";

export interface LivenessProof {
  passed: boolean;
  challenges: LivenessAction[];
  parallaxDelta: number;
  noseDepthDelta: number;
  nonRigidDelta: number;
  frameCount: number;
  durationMs: number;
  passiveClean: boolean;
}

export interface FacePoseMetrics {
  rollDeg: number;
  rawJawYaw: number;
  rawNoseBridgeYaw: number;
  screenJawYaw: number;
  screenNoseYaw: number;
  yawSymmetry: number;
  mouthWidthRatio: number;
  mouthOpenRatio: number;
  boxCenter: { x: number; y: number };
  relWidth: number;
  boxAspect: number;
}

export const LIVENESS_ACTION_META: Record<LivenessAction, { prompt: string; short: string }> = {
  "turn-left": { prompt: "Turn head slightly left ←", short: "Head left" },
  "turn-right": { prompt: "Turn head slightly right →", short: "Head right" },
  smile: { prompt: "Smile or open mouth slightly", short: "Expression" },
};

const CHALLENGE_POOL: [LivenessAction, LivenessAction][] = [
  ["turn-left", "turn-right"],
  ["turn-right", "turn-left"],
  ["turn-left", "smile"],
  ["turn-right", "smile"],
  ["smile", "turn-left"],
  ["smile", "turn-right"],
];

export function generateLivenessChallenges(): [LivenessAction, LivenessAction] {
  let idx = 0;
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    idx = arr[0] % CHALLENGE_POOL.length;
  } else {
    idx = Math.floor(Math.random() * CHALLENGE_POOL.length);
  }
  const pair = CHALLENGE_POOL[idx];
  return [pair[0], pair[1]];
}

export function euclideanDistance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

/**
 * Picks the medoid descriptor (the real, un-averaged sample closest to all other samples in the bank)
 * so we never shrink vector norm by averaging un-normalized embeddings.
 */
export function selectMedoidDescriptor(samples: number[][]): number[] {
  if (samples.length === 0) return [];
  if (samples.length === 1) return samples[0];

  let bestIdx = 0;
  let bestMean = Infinity;
  for (let i = 0; i < samples.length; i++) {
    let total = 0;
    for (let j = 0; j < samples.length; j++) {
      if (i !== j) total += euclideanDistance(samples[i], samples[j]);
    }
    const mean = total / (samples.length - 1);
    if (mean < bestMean) {
      bestMean = mean;
      bestIdx = i;
    }
  }
  return samples[bestIdx];
}

const STRICTNESS_THRESHOLDS: Record<
  BiometricStrictness,
  { maxMeanDist: number; maxMinDist: number; minCosine: number }
> = {
  strict: { maxMeanDist: 0.4, maxMinDist: 0.38, minCosine: 0.922 },
  standard: { maxMeanDist: 0.43, maxMinDist: 0.41, minCosine: 0.908 },
};

/**
 * Verifies a live 128-D face descriptor against an enrolled multi-sample bank (or primary descriptor)
 * using BOTH Euclidean distance consensus AND L2 Cosine similarity.
 */
export function verifyFaceAgainstProfile(
  live: number[],
  enrolledPrimary?: number[],
  enrolledBank?: number[][],
  strictness: BiometricStrictness = "strict",
): {
  matched: boolean;
  meanDistance: number;
  minDistance: number;
  maxCosine: number;
  similarityPct: number;
} {
  const bank =
    enrolledBank && enrolledBank.length > 0
      ? enrolledBank.filter((d) => Array.isArray(d) && d.length === 128)
      : enrolledPrimary && enrolledPrimary.length === 128
        ? [enrolledPrimary]
        : [];

  if (live.length !== 128 || bank.length === 0) {
    return { matched: false, meanDistance: 1, minDistance: 1, maxCosine: 0, similarityPct: 0 };
  }

  let distSum = 0;
  let minDistance = Infinity;
  let maxCosine = -1;

  for (const ref of bank) {
    const d = euclideanDistance(live, ref);
    const c = cosineSimilarity(live, ref);
    distSum += d;
    if (d < minDistance) minDistance = d;
    if (c > maxCosine) maxCosine = c;
  }

  const meanDistance = distSum / bank.length;
  const limits = STRICTNESS_THRESHOLDS[strictness] ?? STRICTNESS_THRESHOLDS.strict;

  const matched =
    meanDistance <= limits.maxMeanDist &&
    minDistance <= limits.maxMinDist &&
    maxCosine >= limits.minCosine;

  let similarityPct: number;
  if (matched) {
    const ratio = Math.max(0, Math.min(1, meanDistance / limits.maxMeanDist));
    similarityPct = Math.round((99.6 - ratio * 15.6) * 10) / 10;
  } else {
    const over = Math.max(0, (meanDistance - limits.maxMeanDist) / (0.85 - limits.maxMeanDist));
    similarityPct = Math.round(Math.max(8, Math.min(73.9, 73.9 - over * 62)) * 10) / 10;
  }

  return { matched, meanDistance, minDistance, maxCosine, similarityPct };
}

/**
 * Evaluates a single live pose against the user's frontal baseline for a 3D liveness challenge.
 * Flat 2D photos tilted/shifted in front of a lens have zero nasal z-depth protrusion (`dNose ≈ 0`)
 * and trigger the planar spoof trap when rotated/foreshortened.
 */
export function evaluateLivenessAction(
  action: LivenessAction,
  pose: FacePoseMetrics,
  baseline: FacePoseMetrics,
): {
  satisfied: boolean;
  spoofTrap: boolean;
  jawDelta: number;
  noseDelta: number;
  nonRigidDelta: number;
} {
  const dJaw = pose.screenJawYaw - baseline.screenJawYaw;
  const dNose = pose.screenNoseYaw - baseline.screenNoseYaw;
  const dWidth = pose.mouthWidthRatio - baseline.mouthWidthRatio;
  const dOpen = pose.mouthOpenRatio - baseline.mouthOpenRatio;
  const nonRigidDelta = Math.max(
    dWidth,
    baseline.mouthWidthRatio > 0 ? pose.mouthWidthRatio / baseline.mouthWidthRatio - 1 : 0,
    dOpen,
  );

  if (action === "turn-left" || action === "turn-right") {
    const planarForeshortened = pose.boxAspect < baseline.boxAspect * 0.86;
    if ((Math.abs(dJaw) >= 0.11 || planarForeshortened) && Math.abs(dNose) < 0.018) {
      return {
        satisfied: false,
        spoofTrap: true,
        jawDelta: Math.abs(dJaw),
        noseDelta: Math.abs(dNose),
        nonRigidDelta,
      };
    }
    const satisfied =
      action === "turn-left"
        ? dJaw <= -0.105 && dNose <= -0.042
        : dJaw >= 0.105 && dNose >= 0.042;
    return {
      satisfied,
      spoofTrap: false,
      jawDelta: Math.abs(dJaw),
      noseDelta: Math.abs(dNose),
      nonRigidDelta,
    };
  }

  const frontalEnough = Math.abs(dJaw) < 0.15;
  const smiled =
    dWidth >= 0.085 ||
    (baseline.mouthWidthRatio > 0 && pose.mouthWidthRatio >= baseline.mouthWidthRatio * 1.11) ||
    dOpen >= 0.11;

  return {
    satisfied: frontalEnough && smiled,
    spoofTrap: false,
    jawDelta: Math.abs(dJaw),
    noseDelta: Math.abs(dNose),
    nonRigidDelta,
  };
}

/**
 * Ensures continuous face tracking without photo-swapping or frozen video frames.
 * Frozen-frame checks compare consecutive frames (`prevDesc ?? anchorDesc`),
 * while identity-swap checks compare against the anchor frame (`anchorDesc`).
 */
export function isConsistentLiveTrack(
  prevPose: FacePoseMetrics,
  nextPose: FacePoseMetrics,
  anchorDesc: number[],
  nextDesc: number[],
  prevDesc?: number[],
): { ok: boolean; frozen?: boolean; reason?: string } {
  const centerShift = Math.hypot(nextPose.boxCenter.x - prevPose.boxCenter.x, nextPose.boxCenter.y - prevPose.boxCenter.y);
  if (centerShift > 0.28) {
    return { ok: false, reason: "Face moved too abruptly — restart liveness check" };
  }
  const refForFreeze = prevDesc && prevDesc.length === 128 ? prevDesc : anchorDesc;
  if (refForFreeze.length === 128 && nextDesc.length === 128) {
    const freezeDist = euclideanDistance(refForFreeze, nextDesc);
    if (freezeDist <= 0.002) {
      return { ok: false, frozen: true, reason: "Static image detected — move naturally in live video" };
    }
  }
  if (anchorDesc.length === 128 && nextDesc.length === 128) {
    const anchorDist = euclideanDistance(anchorDesc, nextDesc);
    if (anchorDist > 0.52) {
      return { ok: false, reason: "Identity changed during verification — restart check" };
    }
  }
  return { ok: true };
}

/**
 * Server-side & shared validation of a submitted 3D liveness proof.
 */
export function validateLivenessProof(proof: unknown): { ok: boolean; error?: string } {
  if (!proof || typeof proof !== "object") {
    return { ok: false, error: "3D live biometric verification is required — static photos or bypassed streams are rejected." };
  }
  const p = proof as Partial<LivenessProof>;
  if (p.passed !== true || p.passiveClean !== true) {
    return { ok: false, error: "3D liveness & anti-spoof check did not pass." };
  }
  if (!Array.isArray(p.challenges) || p.challenges.length < 2) {
    return { ok: false, error: "Incomplete randomized 3D liveness challenge." };
  }
  const hasTurn = p.challenges.some((c) => c === "turn-left" || c === "turn-right");
  if (!hasTurn) {
    return { ok: false, error: "3D head-turn parallax verification is required." };
  }
  if (typeof p.frameCount !== "number" || p.frameCount < 5) {
    return { ok: false, error: "Insufficient live video frames captured during liveness verification." };
  }
  if (typeof p.durationMs !== "number" || p.durationMs < 700) {
    return { ok: false, error: "Liveness verification completed impossibly fast." };
  }
  if (typeof p.parallaxDelta !== "number" || p.parallaxDelta < 0.1) {
    return { ok: false, error: "Insufficient 3D yaw parallax detected." };
  }
  if (typeof p.noseDepthDelta !== "number" || p.noseDepthDelta < 0.042) {
    return { ok: false, error: "Flat 2D image detected — insufficient 3D nasal protrusion depth change." };
  }
  return { ok: true };
}
