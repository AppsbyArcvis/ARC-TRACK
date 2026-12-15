import jsQR from "jsqr";
import QRCode from "qrcode";
import { fmtTime, type Settings } from "./data";

type NativeBarcodeDetector = {
  detect: (source: ImageBitmapSource) => Promise<{ rawValue: string }[]>;
};

let nativeDetector: NativeBarcodeDetector | null | undefined;

function getNativeDetector(): NativeBarcodeDetector | null {
  if (nativeDetector !== undefined) return nativeDetector;
  const Ctor = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => NativeBarcodeDetector }).BarcodeDetector;
  try {
    nativeDetector = Ctor ? new Ctor({ formats: ["qr_code"] }) : null;
  } catch {
    nativeDetector = null;
  }
  return nativeDetector;
}

let scanCanvas: HTMLCanvasElement | null = null;

/** Cross-browser live video frame QR decoder using native BarcodeDetector + jsQR fallback. */
export async function decodeQrFromVideo(video: HTMLVideoElement): Promise<string | null> {
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;

  const detector = getNativeDetector();
  if (detector) {
    try {
      const hits = await detector.detect(video);
      if (hits[0]?.rawValue) return hits[0].rawValue;
    } catch {
      // fall through to jsQR
    }
  }

  if (!scanCanvas) scanCanvas = document.createElement("canvas");
  const maxDim = 540;
  const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
  const w = Math.max(1, Math.floor(video.videoWidth * scale));
  const h = Math.max(1, Math.floor(video.videoHeight * scale));
  scanCanvas.width = w;
  scanCanvas.height = h;
  const ctx = scanCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  const code = jsQR(img.data, w, h, { inversionAttempts: "attemptBoth" });
  return code?.data?.trim() || null;
}

/** Decodes a QR code from an uploaded/saved badge image file. */
export async function decodeQrFromFile(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const detector = getNativeDetector();
    if (detector) {
      try {
        const hits = await detector.detect(img);
        if (hits[0]?.rawValue) return hits[0].rawValue.trim();
      } catch {
        // fall through to jsQR
      }
    }
    for (const maxDim of [900, 1400]) {
      const c = document.createElement("canvas");
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.floor(img.width * scale));
      const h = Math.max(1, Math.floor(img.height * scale));
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      if (!ctx) continue;
      ctx.drawImage(img, 0, 0, w, h);
      const full = ctx.getImageData(0, 0, w, h);
      const hit = jsQR(full.data, w, h, { inversionAttempts: "attemptBoth" });
      if (hit?.data) return hit.data.trim();

      const cropY = Math.floor(h * 0.42);
      const cropH = h - cropY;
      if (cropH > 64) {
        const sub = ctx.getImageData(0, cropY, w, cropH);
        const subHit = jsQR(sub.data, w, cropH, { inversionAttempts: "attemptBoth" });
        if (subHit?.data) return subHit.data.trim();
      }
    }
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function generateQrDataUrl(payload: string, size = 512): Promise<string> {
  return QRCode.toDataURL(payload, {
    errorCorrectionLevel: "H",
    margin: 1,
    width: size,
    color: { dark: "#1c1017", light: "#f7f0e6" },
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBrandMark(ctx: CanvasRenderingContext2D, x: number, y: number, width: number) {
  const scale = width / 480;
  ctx.save();
  ctx.translate(x, y - 60 * scale);
  ctx.scale(scale, scale);
  ctx.lineJoin = "miter";

  ctx.beginPath();
  ctx.moveTo(70, 226);
  ctx.lineTo(216, 322);
  ctx.strokeStyle = "#f6ebdc";
  ctx.lineWidth = 9;
  ctx.stroke();

  const shapes: [string, [number, number][]][] = [
    ["#827985", [[24, 186], [216, 106], [216, 160], [12, 250]]],
    ["#e0aa62", [[264, 290], [456, 184], [456, 230], [264, 340]]],
    ["#b87153", [[216, 104], [266, 86], [266, 350], [216, 384]]],
  ];
  for (const [fill, pts] of shapes) {
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = "#0a0806";
    ctx.lineWidth = 12;
    ctx.stroke();
  }
  ctx.restore();
}

export interface BadgeCardSpec {
  divisionLabel: string;
  headerBadge: string;
  name: string;
  subtitle: string;
  pillTitle: string;
  shiftStart: number;
  shiftEnd: number;
  employeeNo: string;
  badgeToken: string;
  qrPayload: string;
  footerText: string;
  accentHex: string;
  avatarPhoto?: string;
}

/** Renders a high-resolution CR80-proportioned printable PNG ID Badge Card for CORE, VISION, or CEO. */
export async function renderBadgeCardPng(spec: BadgeCardSpec, settings: Settings): Promise<string> {
  const W = 880;
  const H = 1360;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;

  roundRect(ctx, 0, 0, W, H, 56);
  ctx.fillStyle = "#2e1a28";
  ctx.fill();

  ctx.save();
  roundRect(ctx, 0, 0, W, H, 56);
  ctx.clip();
  ctx.fillStyle = spec.accentHex;
  ctx.fillRect(0, 0, W, 22);
  ctx.restore();

  roundRect(ctx, W / 2 - 70, 52, 140, 22, 11);
  ctx.fillStyle = "rgba(13, 8, 11, 0.65)";
  ctx.fill();

  drawBrandMark(ctx, 64, 118, 112);
  ctx.fillStyle = "#f6ebdc";
  ctx.font = "700 34px 'Geist', system-ui, sans-serif";
  ctx.fillText(settings.appName.toUpperCase(), 194, 152);
  ctx.fillStyle = "rgba(246, 235, 220, 0.68)";
  ctx.font = "500 20px 'Geist Mono', monospace";
  ctx.fillText(`${settings.companyName.toUpperCase()} · ${spec.divisionLabel}`, 194, 184);

  roundRect(ctx, 48, 238, W - 96, H - 310, 40);
  ctx.fillStyle = "#f7f0e6";
  ctx.fill();

  const cx = W / 2;
  const cy = 370;
  const r = 88;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
  ctx.fillStyle = spec.accentHex;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = spec.accentHex;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  if (spec.avatarPhoto) {
    try {
      const av = await loadImage(spec.avatarPhoto);
      const s = Math.max((r * 2) / av.width, (r * 2) / av.height);
      ctx.drawImage(av, cx - (av.width * s) / 2, cy - (av.height * s) / 2, av.width * s, av.height * s);
    } catch {
      drawInitials(ctx, spec.name, cx, cy);
    }
  } else {
    drawInitials(ctx, spec.name, cx, cy);
  }
  ctx.restore();

  ctx.textAlign = "center";
  ctx.fillStyle = "#1c1017";
  ctx.font = "700 42px 'Geist', system-ui, sans-serif";
  ctx.fillText(spec.name.slice(0, 28), cx, 514);

  ctx.fillStyle = "#6a5d64";
  ctx.font = "500 24px 'Geist', system-ui, sans-serif";
  ctx.fillText(spec.subtitle.slice(0, 42), cx, 552);

  const pillText = `${spec.pillTitle}  ·  ${fmtTime(spec.shiftStart)} – ${fmtTime(spec.shiftEnd)}`;
  ctx.font = "600 18px 'Geist Mono', monospace";
  const pw = Math.min(W - 180, ctx.measureText(pillText).width + 48);
  roundRect(ctx, cx - pw / 2, 578, pw, 42, 21);
  ctx.fillStyle = "#e9dfd1";
  ctx.fill();
  ctx.fillStyle = "#2e1a28";
  ctx.fillText(pillText, cx, 606);

  const qrImg = await loadImage(await generateQrDataUrl(spec.qrPayload, 520));
  const qrSize = 420;
  roundRect(ctx, cx - qrSize / 2 - 20, 650, qrSize + 40, qrSize + 40, 28);
  ctx.strokeStyle = "#cdbdaa";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.drawImage(qrImg, cx - qrSize / 2, 670, qrSize, qrSize);

  ctx.fillStyle = "#1c1017";
  ctx.font = "700 34px 'Geist Mono', monospace";
  ctx.fillText(spec.employeeNo, cx, 1158);
  ctx.fillStyle = "#6a5d64";
  ctx.font = "500 18px 'Geist Mono', monospace";
  ctx.fillText(spec.headerBadge, cx, 1192);

  ctx.fillStyle = "rgba(246, 235, 220, 0.65)";
  ctx.font = "500 18px 'Geist Mono', monospace";
  ctx.fillText(`${spec.footerText} · TOKEN ${spec.badgeToken.slice(0, 6)}`, cx, 1306);

  return c.toDataURL("image/png");
}

function drawInitials(ctx: CanvasRenderingContext2D, name: string, cx: number, cy: number) {
  const init = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
  ctx.fillStyle = "#f7f0e6";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "700 62px 'Geist', system-ui, sans-serif";
  ctx.fillText(init, cx, cy + 3);
  ctx.textBaseline = "alphabetic";
}
