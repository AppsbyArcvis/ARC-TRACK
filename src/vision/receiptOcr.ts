import { matchReceiptItemToBom, todayKey, uid, type VisionBomItem, type VisionReceiptLine } from "../data";

export interface ParsedBomRow {
  itemName: string;
  category: string;
  unit: string;
  estimatedQty: number;
  estimatedUnitCost: number;
  estimatedTotal: number;
  notes?: string;
}

export const BOM_CSV_TEMPLATE = [
  "Item Name,Category,Unit,Quantity,Unit Cost,Total,Notes",
  "Portland Cement (40kg),Masonry & Concrete,bags,200,265,53000,40kg Type 1",
  "Deformed Steel Bar 10mm x 6m,Steel & Rebar,pcs,180,195,35100,Grade 40",
  "CHB 4\" Hollow Block,Masonry & Concrete,pcs,1200,18,21600,Load-bearing",
  "Marine Plywood 1/2\" x 4x8,Carpentry & Formworks,sheets,45,780,35100,Formworks",
  "THHN Stranded Wire 3.5mm,Electrical,boxes,10,3850,38500,150m/box",
].join("\n");

function parseNum(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  const s = String(raw ?? "")
    .replace(/[₱$€,]/g, "")
    .replace(/\b(php|usd|pesos?)\b/gi, "")
    .trim();
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function splitDelimitedLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delim && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Parses a BOM uploaded as CSV, TSV (Excel/Sheets copy-paste), or JSON array.
 */
export function parseBomFileText(rawText: string): ParsedBomRow[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed.items) ? parsed.items : Array.isArray(parsed.bom) ? parsed.bom : [];
      return arr
        .map((r: Record<string, unknown>): ParsedBomRow | null => {
          const itemName = String(r.itemName ?? r.item ?? r.material ?? r.name ?? r.description ?? "").trim();
          if (!itemName) return null;
          const estimatedQty = Math.max(0, parseNum(r.estimatedQty ?? r.qty ?? r.quantity ?? 1));
          const estimatedUnitCost = Math.max(0, parseNum(r.estimatedUnitCost ?? r.unitCost ?? r.unitPrice ?? r.price ?? r.rate ?? 0));
          const explicitTotal = Math.max(0, parseNum(r.estimatedTotal ?? r.total ?? r.amount ?? 0));
          const estimatedTotal =
            explicitTotal > 0 ? Math.round(explicitTotal * 100) / 100 : Math.round(estimatedQty * estimatedUnitCost * 100) / 100;
          return {
            itemName,
            category: String(r.category ?? r.trade ?? r.division ?? "General").trim() || "General",
            unit: String(r.unit ?? r.uom ?? "pcs").trim() || "pcs",
            estimatedQty,
            estimatedUnitCost: estimatedUnitCost > 0 ? estimatedUnitCost : estimatedQty > 0 ? Math.round((estimatedTotal / estimatedQty) * 100) / 100 : 0,
            estimatedTotal,
            notes: r.notes ? String(r.notes).trim() : undefined,
          };
        })
        .filter((x: ParsedBomRow | null): x is ParsedBomRow => Boolean(x));
    } catch {
      // fall through to delimited text parsing
    }
  }

  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const delim = lines[0].includes("\t") ? "\t" : lines[0].includes(";") && !lines[0].includes(",") ? ";" : ",";
  const rows = lines.map((l) => splitDelimitedLine(l, delim));

  const headerProbe = rows[0].map((c) => c.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim());
  const hasHeader = headerProbe.some((h) =>
    /^(item|item name|material|materials|description|particulars|name|qty|quantity|unit|uom|unit cost|unit price|price|rate|total|amount)$/.test(h),
  );

  let idxName = 0;
  let idxCat = -1;
  let idxUnit = -1;
  let idxQty = -1;
  let idxPrice = -1;
  let idxTotal = -1;
  let idxNotes = -1;

  if (hasHeader) {
    headerProbe.forEach((h, i) => {
      if (/(item|material|desc|particular|name)/.test(h) && !/cat/.test(h)) idxName = i;
      else if (/(cat|trade|group|div|scope)/.test(h)) idxCat = i;
      else if (/^(unit|uom|units)$/.test(h)) idxUnit = i;
      else if (/(qty|quant)/.test(h)) idxQty = i;
      else if (/(unit cost|unit price|price|rate|cost)/.test(h) && !/total/.test(h)) idxPrice = i;
      else if (/(total|amount|subtotal|est)/.test(h)) idxTotal = i;
      else if (/(note|remark|spec)/.test(h)) idxNotes = i;
    });
  } else {
    // Positional fallback: Name, [Category], [Unit], Qty, Unit Cost, [Total]
    const cols = rows[0].length;
    if (cols >= 5) {
      idxName = 0;
      idxCat = 1;
      idxUnit = 2;
      idxQty = 3;
      idxPrice = 4;
      idxTotal = cols >= 6 ? 5 : -1;
      idxNotes = cols >= 7 ? 6 : -1;
    } else if (cols === 4) {
      idxName = 0;
      idxUnit = 1;
      idxQty = 2;
      idxPrice = 3;
    } else if (cols === 3) {
      idxName = 0;
      idxQty = 1;
      idxPrice = 2;
    } else if (cols === 2) {
      idxName = 0;
      idxTotal = 1;
    }
  }

  const startRow = hasHeader ? 1 : 0;
  const out: ParsedBomRow[] = [];
  for (let i = startRow; i < rows.length; i++) {
    const cols = rows[i];
    const itemName = (cols[idxName] ?? "").trim();
    if (!itemName || /^(grand\s*total|sub\s*total|total\b)/i.test(itemName)) continue;

    const qtyRaw = idxQty >= 0 ? parseNum(cols[idxQty]) : 1;
    const priceRaw = idxPrice >= 0 ? parseNum(cols[idxPrice]) : 0;
    const totalRaw = idxTotal >= 0 ? parseNum(cols[idxTotal]) : 0;

    const estimatedQty = qtyRaw > 0 ? Math.round(qtyRaw * 1000) / 1000 : 1;
    const estimatedTotal =
      totalRaw > 0 ? Math.round(totalRaw * 100) / 100 : Math.round(estimatedQty * priceRaw * 100) / 100;
    const estimatedUnitCost =
      priceRaw > 0 ? Math.round(priceRaw * 100) / 100 : estimatedQty > 0 ? Math.round((estimatedTotal / estimatedQty) * 100) / 100 : 0;

    out.push({
      itemName,
      category: (idxCat >= 0 ? cols[idxCat] : "")?.trim() || "General",
      unit: (idxUnit >= 0 ? cols[idxUnit] : "")?.trim() || "pcs",
      estimatedQty,
      estimatedUnitCost,
      estimatedTotal,
      notes: (idxNotes >= 0 ? cols[idxNotes] : "")?.trim() || undefined,
    });
  }
  return out;
}

/* ---------- Receipt OCR Parsing & Image Preprocessing ---------- */

export interface ParsedReceiptDraft {
  vendor: string;
  date: string;
  receiptNo: string;
  items: VisionReceiptLine[];
  rawText: string;
}

const RECEIPT_SKIP_LINE =
  /\b(sub[\s-]*total|grand\s*total|total\s*(due|amount|sales|payable)?|vat[\s-]*able|vatable|vat\s*exempt|zero[\s-]*rated|12%\s*vat|\bvat\b|tax|cash\s*(tendered|paid)?|change|amount\s*due|balance|discount|less\s*disc|tin\b|min\b|ptu\b|serial|permit|accredited|official\s*receipt|sales\s*invoice|thank\s*you|please\s*come\s*again|cashier|pos\s*terminal|customer|address|date\s*:|time\s*:|page\s*\d)\b/i;

function cleanMoney(raw: string): number {
  const n = Number(raw.replace(/[₱$€,\s]/g, "").replace(/^p(?=\d)/i, ""));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function parseReceiptDate(text: string): string {
  const iso = text.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) {
    const [, y, m, d] = iso;
    if (+m >= 1 && +m <= 12 && +d >= 1 && +d <= 31) {
      return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
    }
  }
  const mdy = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/);
  if (mdy) {
    const [, a, b, y] = mdy;
    const m = +a <= 12 ? +a : +b;
    const d = +a <= 12 ? +b : +a;
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }
  return todayKey();
}

function attachBomMatch(line: Omit<VisionReceiptLine, "id">, bomItems: VisionBomItem[]): VisionReceiptLine {
  const match = matchReceiptItemToBom(line.scannedName, bomItems);
  return {
    id: `rl-${uid()}`,
    ...line,
    matchedBomItemId: match?.item.id,
    matchedBomName: match?.item.itemName,
    matchScore: match?.score,
  };
}

/**
 * Extracts vendor, date, receipt number, and purchased items (name, qty, unit price, line total)
 * from raw OCR or pasted receipt text, and matches each item against the site's BOM.
 */
export function parseReceiptOcrText(rawText: string, bomItems: VisionBomItem[]): ParsedReceiptDraft {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length >= 2);

  let vendor = "";
  for (const l of lines.slice(0, 6)) {
    if (/[a-zA-Z]{3,}/.test(l) && !/^(tin|tel|cel|vat|reg|non-vat|official|sales\s*invoice|date|receipt)/i.test(l)) {
      vendor = l.replace(/[^a-zA-Z0-9\s.&'-]/g, "").trim();
      if (vendor.length >= 3) break;
    }
  }

  const rcptMatch = rawText.match(/(?:OR|SI|INV|RECEIPT|NO\.?)\s*[:#-]?\s*([A-Z0-9-]{4,18})/i);
  const receiptNo = rcptMatch ? rcptMatch[1] : "";
  const date = parseReceiptDate(rawText);

  const items: VisionReceiptLine[] = [];
  let pendingName: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (RECEIPT_SKIP_LINE.test(line)) {
      pendingName = null;
      continue;
    }

    // Pattern A: Multi-line POS detail line following an item name, e.g. "10 x 265.00   2,650.00" or "10 @ 265.00 = 2,650.00"
    const detailOnly = line.match(
      /^(\d+(?:\.\d+)?)\s*(?:pcs?|bags?|sacks?|kgs?|sheets?|boxes?|rolls?|lengths?|gal|l|m|sets?)?\s*[xX@*]\s*[₱$P]?\s*([\d,]+(?:\.\d{1,2})?)(?:\s*[=]?\s*[₱$P]?\s*([\d,]+(?:\.\d{1,2})?))?$/i,
    );
    if (detailOnly && pendingName) {
      const quantity = Math.max(0.001, Number(detailOnly[1]) || 1);
      const unitPrice = cleanMoney(detailOnly[2]);
      const lineTotal = detailOnly[3] ? cleanMoney(detailOnly[3]) : Math.round(quantity * unitPrice * 100) / 100;
      if (lineTotal > 0 || unitPrice > 0) {
        items.push(
          attachBomMatch(
            { scannedName: pendingName, quantity, unitPrice: unitPrice || Math.round((lineTotal / quantity) * 100) / 100, lineTotal },
            bomItems,
          ),
        );
      }
      pendingName = null;
      continue;
    }

    // Pattern B: Leading qty + name + price(s), e.g. "20 Portland Cement 40kg 265.00 5,300.00" or "2x Tie Wire #16 190.00"
    const qtyLead = line.match(
      /^(\d+(?:\.\d+)?)\s*[xX*]?\s+([A-Za-z][A-Za-z0-9\s"'#/.()-]{2,}?)\s+[₱$P]?\s*([\d,]+(?:\.\d{1,2})?)(?:\s+[₱$P]?\s*([\d,]+(?:\.\d{1,2})?))?$/,
    );
    if (qtyLead) {
      const quantity = Math.max(0.001, Number(qtyLead[1]) || 1);
      const scannedName = qtyLead[2].replace(/\s+(pcs?|bags?|sacks?|kgs?|sheets?|boxes?|rolls?|lengths?)$/i, "").trim();
      const firstNum = cleanMoney(qtyLead[3]);
      const secondNum = qtyLead[4] ? cleanMoney(qtyLead[4]) : 0;
      let unitPrice = firstNum;
      let lineTotal = secondNum;
      if (secondNum > 0) {
        unitPrice = firstNum;
        lineTotal = secondNum;
      } else {
        lineTotal = firstNum;
        unitPrice = Math.round((lineTotal / quantity) * 100) / 100;
      }
      if (scannedName.length >= 2 && lineTotal > 0) {
        items.push(attachBomMatch({ scannedName, quantity, unitPrice, lineTotal }, bomItems));
        pendingName = null;
        continue;
      }
    }

    // Pattern C: Name + Qty + UnitPrice + Total, e.g. "Portland Cement 40kg  10  265.00  2,650.00"
    const nameThreeNums = line.match(
      /^([A-Za-z][A-Za-z0-9\s"'#/.()-]{2,}?)\s+(\d+(?:\.\d+)?)\s*(?:pcs?|bags?|sacks?|kgs?|sheets?|boxes?|rolls?|lengths?)?\s+[₱$P]?\s*([\d,]+(?:\.\d{1,2})?)\s+[₱$P]?\s*([\d,]+(?:\.\d{1,2})?)$/i,
    );
    if (nameThreeNums) {
      const scannedName = nameThreeNums[1].trim();
      const quantity = Math.max(0.001, Number(nameThreeNums[2]) || 1);
      const unitPrice = cleanMoney(nameThreeNums[3]);
      const lineTotal = cleanMoney(nameThreeNums[4]);
      if (scannedName.length >= 2 && lineTotal > 0) {
        items.push(attachBomMatch({ scannedName, quantity, unitPrice, lineTotal }, bomItems));
        pendingName = null;
        continue;
      }
    }

    // Pattern D: Name + Qty @ UnitPrice, e.g. "CHB 4\" Hollow Block 150 @ 18.50"
    const nameAtPrice = line.match(
      /^([A-Za-z][A-Za-z0-9\s"'#/.()-]{2,}?)\s+(\d+(?:\.\d+)?)\s*[xX@*]\s*[₱$P]?\s*([\d,]+(?:\.\d{1,2})?)(?:\s+[₱$P]?\s*([\d,]+(?:\.\d{1,2})?))?$/,
    );
    if (nameAtPrice) {
      const scannedName = nameAtPrice[1].trim();
      const quantity = Math.max(0.001, Number(nameAtPrice[2]) || 1);
      const unitPrice = cleanMoney(nameAtPrice[3]);
      const lineTotal = nameAtPrice[4] ? cleanMoney(nameAtPrice[4]) : Math.round(quantity * unitPrice * 100) / 100;
      if (scannedName.length >= 2 && lineTotal > 0) {
        items.push(attachBomMatch({ scannedName, quantity, unitPrice, lineTotal }, bomItems));
        pendingName = null;
        continue;
      }
    }

    // Pattern E: Name + single trailing price, e.g. "Marine Plywood 1/2 4x8   780.00"
    const nameOnePrice = line.match(/^([A-Za-z][A-Za-z0-9\s"'#/.()-]{2,}?)\s+[₱$P]?\s*([\d,]+\.\d{2})$/);
    if (nameOnePrice) {
      const scannedName = nameOnePrice[1].trim();
      const price = cleanMoney(nameOnePrice[2]);
      if (scannedName.length >= 3 && price > 0) {
        items.push(attachBomMatch({ scannedName, quantity: 1, unitPrice: price, lineTotal: price }, bomItems));
        pendingName = null;
        continue;
      }
    }

    // Otherwise, remember as potential item name for a multi-line POS receipt
    if (/^[A-Za-z]/.test(line) && line.length >= 3 && line.length <= 64 && !/\d{4,}/.test(line)) {
      pendingName = line;
    } else {
      pendingName = null;
    }
  }

  return {
    vendor: vendor || "Hardware Supplier",
    date,
    receiptNo,
    items,
    rawText,
  };
}

/**
 * Enhances a receipt image (resize + grayscale + contrast stretch) to improve Tesseract OCR accuracy.
 */
async function preprocessReceiptImage(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const targetW = Math.min(1600, Math.max(900, img.naturalWidth || 1200));
      const scale = targetW / Math.max(1, img.naturalWidth || targetW);
      const w = Math.round((img.naturalWidth || targetW) * scale);
      const h = Math.round((img.naturalHeight || 900) * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(dataUrl);
      ctx.drawImage(img, 0, 0, w, h);
      try {
        const frame = ctx.getImageData(0, 0, w, h);
        const d = frame.data;
        for (let i = 0; i < d.length; i += 4) {
          const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          // Gentle contrast boost so faded thermal receipt ink pops cleanly
          const boosted = Math.max(0, Math.min(255, (gray - 128) * 1.45 + 128));
          d[i] = d[i + 1] = d[i + 2] = boosted;
        }
        ctx.putImageData(frame, 0, 0);
        resolve(canvas.toDataURL("image/png"));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Compresses a receipt photo into a lightweight JPEG data URL suitable for Supabase Storage / DB vault.
 */
export async function compressReceiptPhoto(dataUrl: string, maxDim = 1280): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w0 = img.naturalWidth || 1000;
      const h0 = img.naturalHeight || 1000;
      const scale = Math.min(1, maxDim / Math.max(w0, h0));
      const w = Math.round(w0 * scale);
      const h = Math.round(h0 * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(dataUrl);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL("image/jpeg", 0.78));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Runs on-device Tesseract.js OCR on a receipt image and matches detected items to the site's BOM.
 */
export async function scanReceiptImage(
  imageDataUrl: string,
  bomItems: VisionBomItem[],
  onProgress?: (pct: number, status: string) => void,
): Promise<ParsedReceiptDraft> {
  onProgress?.(5, "Enhancing receipt image…");
  const enhanced = await preprocessReceiptImage(imageDataUrl);

  onProgress?.(12, "Loading OCR engine…");
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng", 1, {
    logger: (m) => {
      if (typeof m.progress === "number") {
        const pct = Math.min(95, Math.max(15, Math.round(15 + m.progress * 80)));
        onProgress?.(pct, m.status === "recognizing text" ? "Reading receipt text…" : "Preparing OCR model…");
      }
    },
  });

  try {
    const { data } = await worker.recognize(enhanced);
    onProgress?.(98, "Matching items to BOM…");
    return parseReceiptOcrText(data.text || "", bomItems);
  } finally {
    await worker.terminate();
  }
}
