export * from "../shared/model.ts";
import {
  ROLE_META,
  addDays,
  coreWorkedMinutes,
  dateKey,
  dayOfWeek,
  fmtDate,
  fmtTime,
  isWeekday,
  nowMinutes,
  overtimePhase,
  pad,
  parseKey,
  todayKey,
  type CoreAttendance,
  type CoreAttendanceStatus,
  type CoreWorker,
  type NoteTag,
  type VisionAttendance,
  type VisionOvertime,
} from "../shared/model.ts";

export const NOTE_TAGS: { value: NoteTag; label: string; cls: string }[] = [
  { value: "general", label: "General", cls: "bg-mauve/25 text-mauve-ink" },
  { value: "progress", label: "Progress", cls: "bg-gold/25 text-gold-ink" },
  { value: "safety", label: "Safety", cls: "bg-clay/20 text-clay-ink" },
  { value: "issue", label: "Issue", cls: "bg-absent/15 text-absent-ink" },
];

export const cleanCsvCell = (v: string | number) =>
  String(v)
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u00B7\u2022]/g, "-")
    .replace(/[\u00A0\u202F]/g, " ")
    .replace(/\u20B1/g, "PHP ");

export function toCsv(rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = cleanCsvCell(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(esc).join(",")).join("\n");
}

export function coreToCSV(rows: CoreAttendance[], workersById: Map<string, CoreWorker>) {
  const header = [
    "Date",
    "Day",
    "Employee No",
    "Name",
    "Type",
    "Shift",
    "Time In",
    "Time Out",
    "Hours",
    "Status",
    "Face Match %",
    "Capture",
    "Station",
    "Location",
  ];
  const today = todayKey();
  const dataRows: (string | number)[][] = [...rows]
    .sort((a, b) => (a.date === b.date ? a.workerId.localeCompare(b.workerId) : a.date.localeCompare(b.date)))
    .map((r) => {
      const w = workersById.get(r.workerId);
      const mins = r.timeIn != null ? coreWorkedMinutes(r, r.timeOut == null && r.date === today ? nowMinutes() : undefined) : 0;
      return [
        r.date,
        fmtDate(r.date, { weekday: "short" }),
        w?.employeeNo ?? "",
        w?.name ?? "",
        w ? (w.isCeo ? "CEO" : ROLE_META[w.role].short) : "",
        w ? `${fmtTime(w.shiftStart)}-${fmtTime(w.shiftEnd)}` : "",
        fmtTime(r.timeIn),
        fmtTime(r.timeOut),
        (mins / 60).toFixed(2),
        r.status,
        r.faceScore != null ? `${r.faceScore.toFixed(1)}%` : "",
        r.captureMode ?? "live",
        r.station ?? "",
        r.location ?? "",
      ];
    });
  return toCsv([header, ...dataRows]);
}

export function downloadCSV(filename: string, csv: string) {
  const content = csv.startsWith("\uFEFF") ? csv : `\uFEFF${csv}`;
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const toHHMM = (m: number) => `${pad(Math.floor(m / 60) % 24)}:${pad(Math.floor(m % 60))}`;
export const fromHHMM = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

export type LiveTone = "idle" | "on" | "late" | "out" | "ot";
export const LIVE_DOT: Record<LiveTone, string> = {
  idle: "bg-fg/20",
  on: "bg-gold",
  late: "bg-clay",
  out: "bg-mauve",
  ot: "bg-clay",
};

/** Live on-site status of a VISION worker or site manager for a given day. */
export function liveStatus(workerId: string, attendance: VisionAttendance[], overtime: VisionOvertime[], day: string) {
  const rec = attendance.find((a) => a.workerId === workerId && a.date === day);
  const ot = overtime.find((o) => o.workerId === workerId && o.date === day && o.status === "approved");
  const otPhase = ot ? overtimePhase(ot, day) : undefined;
  if (ot && otPhase === "in-progress") return { tone: "ot" as LiveTone, label: `OT since ${fmtTime(ot.startedAt)}`, rec, ot, otPhase };
  if (!rec) return { tone: "idle" as LiveTone, label: "Not in yet", rec, ot, otPhase };
  if (rec.timeOut != null) return { tone: "out" as LiveTone, label: `Out ${fmtTime(rec.timeOut)}`, rec, ot, otPhase };
  return { tone: (rec.status === "late" ? "late" : "on") as LiveTone, label: `In ${fmtTime(rec.timeIn)}`, rec, ot, otPhase };
}

/** Live office status of a CORE worker for today. */
export function coreLiveState(r?: CoreAttendance) {
  if (!r) return { label: "Not in", dot: "bg-fg/20" };
  if (r.status === "leave") return { label: "On leave", dot: "bg-mauve" };
  if (r.status === "absent") return { label: "Absent", dot: "bg-absent" };
  if (r.timeOut != null) return { label: `Out ${fmtTime(r.timeOut)}`, dot: "bg-mauve" };
  return { label: `In ${fmtTime(r.timeIn)}`, dot: r.status === "late" ? "bg-clay" : "bg-gold" };
}

const normalizeDateKey = (k: string) => (k.length === 7 ? `${k}-01` : k);

export function buildRange(from: string, to: string): string[] {
  const start = parseKey(normalizeDateKey(from));
  const end = parseKey(normalizeDateKey(to));
  const out: string[] = [];
  for (let d = new Date(start), count = 0; d <= end && count < 400; d.setDate(d.getDate() + 1), count++) {
    out.push(dateKey(d));
  }
  return out;
}

export function startOfWeek(k: string): string {
  return addDays(k, -dayOfWeek(k));
}

export function startOfMonth(k: string): string {
  const n = normalizeDateKey(k);
  return `${n.slice(0, 7)}-01`;
}

export function addMonths(k: string, delta: number): string {
  const d = parseKey(startOfMonth(k));
  d.setMonth(d.getMonth() + delta);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
}

export function monthDays(k: string): string[] {
  const start = parseKey(startOfMonth(k));
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
  return buildRange(dateKey(start), dateKey(end));
}

export function monthName(k: string): string {
  return parseKey(startOfMonth(k)).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

export function monthsInYear(year: number): string[] {
  return Array.from({ length: 12 }, (_, i) => `${year}-${pad(i + 1)}`);
}

export function isWeekdayKey(k: string): boolean {
  return isWeekday(parseKey(k));
}

export function statusLabel(s: CoreAttendanceStatus): string {
  if (s === "on-time") return "On time";
  if (s === "late") return "Late";
  if (s === "leave") return "On leave";
  return "Absent";
}
