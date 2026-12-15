import type { BiometricStrictness } from "./biometrics.ts";

/**
 * ARC-TRACK unified domain model combining strictly separated ARC-CORE (Office & OJT)
 * and ARC-VISION (Field & Site Personnel) rosters under one shared database & CEO session.
 * Imported by the browser app, Node PostgreSQL/SQLite server, and IndexedDB fallback,
 * so it must stay free of DOM and Node APIs.
 */

/* ---------- Shared Organization & Executive Profile ---------- */

export interface Settings {
  initialized: boolean;
  appName: string;
  companyName: string;
  stationCode: string;
  officeAddress: string;
  // ARC-CORE policy
  emailDomain: string;
  graceMinutes: number;
  ojtRequiredHours: number;
  // ARC-VISION policy
  currency: string;
  workDaysPerWeek: number;
  cashAdvanceWednesdayOnly: boolean;
  // Shared Biometric & Security policy
  requireFaceMatch: boolean;
  faceStrictness: BiometricStrictness;
  requireLiveness: boolean;
  autoEnrollFirstClock: boolean;
  strictHardwareCamera: boolean;
}

export const DEFAULT_GRACE_MIN = 10;
export const DEFAULT_OJT_REQUIRED = 600;

export const DEFAULT_SETTINGS: Settings = {
  initialized: false,
  appName: "ARC-TRACK",
  companyName: "Arcvis",
  stationCode: "ARC-HQ-01",
  officeAddress: "Arcvis Operations HQ",
  emailDomain: "arcvis.com",
  graceMinutes: 10,
  ojtRequiredHours: 600,
  currency: "₱",
  workDaysPerWeek: 6,
  cashAdvanceWednesdayOnly: true,
  requireFaceMatch: true,
  faceStrictness: "strict",
  requireLiveness: true,
  autoEnrollFirstClock: false,
  strictHardwareCamera: true,
};

export interface CeoProfile {
  id: string;
  name: string;
  role: string;
  position: string;
  department: string;
  email: string;
  phone: string;
  employeeNo: string;
  badgeToken: string;
  startDate: string;
  shiftStart: number;
  shiftEnd: number;
  avatarPhoto?: string;
  faceDescriptor?: number[];
  faceDescriptors?: number[][];
  faceEnrolledAt?: string;
}

export function hasEnrolledBiometrics(
  p: { faceDescriptor?: number[]; faceDescriptors?: number[][] } | null | undefined,
): boolean {
  if (!p) return false;
  if (Array.isArray(p.faceDescriptors) && p.faceDescriptors.some((d) => Array.isArray(d) && d.length === 128)) {
    return true;
  }
  return Array.isArray(p.faceDescriptor) && p.faceDescriptor.length === 128;
}

/* ---------- ARC-CORE (Office & OJT) ---------- */

export type CoreRole = "executive" | "full-time" | "part-time" | "ojt";
export const CORE_ROLES: CoreRole[] = ["executive", "full-time", "part-time", "ojt"];

export const ROLE_META: Record<
  CoreRole,
  { label: string; short: string; start: number; end: number; tone: string; ink: string }
> = {
  executive: { label: "Executive Official", short: "Executive", start: 540, end: 1020, tone: "var(--role-exec)", ink: "var(--on-hero)" },
  "full-time": { label: "Full-time Employee", short: "Full-time", start: 480, end: 1020, tone: "var(--clay)", ink: "var(--on-accent)" },
  "part-time": { label: "Part-time Employee", short: "Part-time", start: 780, end: 1020, tone: "var(--gold)", ink: "var(--on-accent)" },
  ojt: { label: "OJT Trainee", short: "OJT", start: 480, end: 1020, tone: "var(--mauve)", ink: "var(--on-accent)" },
};

export interface CoreWorker {
  id: string;
  isCeo?: boolean;
  name: string;
  role: CoreRole;
  position: string;
  department: string;
  email: string;
  phone: string;
  employeeNo: string;
  badgeToken: string;
  startDate: string;
  shiftStart: number;
  shiftEnd: number;
  requiredHours?: number;
  school?: string;
  avatarPhoto?: string;
  faceDescriptor?: number[];
  faceDescriptors?: number[][];
  faceEnrolledAt?: string;
}

export type CoreAttendanceStatus = "on-time" | "late" | "absent" | "leave";

export interface CoreAttendance {
  id: string;
  workerId: string;
  date: string;
  timeIn: number | null;
  timeOut: number | null;
  status: CoreAttendanceStatus;
  facePhotoId?: string;
  facePhoto?: string;
  faceScore?: number;
  captureMode?: "live" | "fallback";
  livenessVerified?: boolean;
  sitePhotoId?: string;
  sitePhoto?: string;
  sitePhotoOutId?: string;
  sitePhotoOut?: string;
  station?: string;
  location?: string;
}

export interface CoreJournal {
  id: string;
  workerId: string;
  date: string;
  summary: string;
  tasks: string;
  blockers?: string;
}

export type CoreRequestKind = "leave" | "late" | "absence";
export type CoreRequestStatus = "pending" | "approved" | "declined";

export interface CoreRequest {
  id: string;
  workerId: string;
  kind: CoreRequestKind;
  category: string;
  from: string;
  to: string;
  reason: string;
  status: CoreRequestStatus;
  filedAt: string;
  reviewedAt?: string;
}

export const REQUEST_CATEGORIES: Record<CoreRequestKind, string[]> = {
  leave: ["Vacation", "Sick", "Emergency", "Personal", "Bereavement"],
  late: ["Traffic", "Public transport", "Medical", "Family matter", "Weather", "Other"],
  absence: ["Illness", "Family emergency", "School requirement", "Weather", "Other"],
};

export const LEAVE_CREDITS: Record<CoreRole, { label: string; total: number }[]> = {
  executive: [{ label: "Vacation", total: 20 }, { label: "Sick", total: 15 }],
  "full-time": [{ label: "Vacation", total: 15 }, { label: "Sick", total: 10 }],
  "part-time": [{ label: "Vacation", total: 5 }, { label: "Sick", total: 5 }],
  ojt: [{ label: "Excused absences", total: 5 }],
};

export function coreBadgeQrPayload(w: Pick<CoreWorker | CeoProfile, "employeeNo" | "badgeToken">): string {
  return `ARCCORE:1:${w.employeeNo}:${w.badgeToken}`;
}

export function ceoAsCoreWorker(ceo: CeoProfile): CoreWorker {
  return {
    id: ceo.id,
    isCeo: true,
    name: ceo.name,
    role: "executive",
    position: ceo.position,
    department: ceo.department,
    email: ceo.email,
    phone: ceo.phone,
    employeeNo: ceo.employeeNo,
    badgeToken: ceo.badgeToken,
    startDate: ceo.startDate,
    shiftStart: ceo.shiftStart,
    shiftEnd: ceo.shiftEnd,
    avatarPhoto: ceo.avatarPhoto,
    faceDescriptor: ceo.faceDescriptor,
    faceDescriptors: ceo.faceDescriptors,
    faceEnrolledAt: ceo.faceEnrolledAt,
  };
}

export function coreWorkedMinutes(a: Pick<CoreAttendance, "timeIn" | "timeOut">, now?: number) {
  if (a.timeIn == null) return 0;
  const out = a.timeOut ?? now ?? a.timeIn;
  let d = out - a.timeIn;
  if (d > 300) d -= 60;
  return Math.max(0, d);
}

export const coreStatusFor = (
  w: Pick<CoreWorker, "isCeo" | "shiftStart">,
  timeIn: number,
  graceMin = DEFAULT_GRACE_MIN,
): CoreAttendanceStatus => (w.isCeo || timeIn <= w.shiftStart + graceMin ? "on-time" : "late");

export interface CoreSummary {
  onTime: number;
  late: number;
  absent: number;
  leave: number;
  attended: number;
  minutes: number;
  avgIn: number | null;
  lateMinutes: number;
  punctuality: number;
  attendance: number;
}

export function summarizeCore(records: CoreAttendance[], workersById?: Map<string, CoreWorker>): CoreSummary {
  let onTime = 0;
  let late = 0;
  let absent = 0;
  let leave = 0;
  let minutes = 0;
  let inSum = 0;
  let inCount = 0;
  let lateMinutes = 0;
  const today = todayKey();
  for (const r of records) {
    if (r.status === "on-time") onTime++;
    else if (r.status === "late") late++;
    else if (r.status === "absent") absent++;
    else leave++;
    if (r.timeIn != null) {
      inSum += r.timeIn;
      inCount++;
      minutes += coreWorkedMinutes(r, r.timeOut == null && r.date === today ? nowMinutes() : undefined);
      const w = workersById?.get(r.workerId);
      if (r.status === "late" && w) lateMinutes += Math.max(0, r.timeIn - w.shiftStart);
    }
  }
  const attended = onTime + late;
  return {
    onTime,
    late,
    absent,
    leave,
    attended,
    minutes,
    lateMinutes,
    avgIn: inCount ? inSum / inCount : null,
    punctuality: attended ? (onTime / attended) * 100 : 0,
    attendance: attended + absent ? (attended / (attended + absent)) * 100 : 0,
  };
}

export type Period = "weekly" | "monthly" | "yearly";

export function rangeFor(period: Period, offset: number) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  if (period === "weekly") {
    const from = new Date(now);
    const dow = (from.getDay() + 6) % 7;
    from.setDate(from.getDate() - dow + offset * 7);
    const to = new Date(from);
    to.setDate(to.getDate() + 6);
    const label = `${from.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${to.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
    return { from, to, label };
  }
  if (period === "monthly") {
    const from = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const to = new Date(from.getFullYear(), from.getMonth() + 1, 0);
    return { from, to, label: from.toLocaleDateString("en-US", { month: "long", year: "numeric" }) };
  }
  const from = new Date(now.getFullYear() + offset, 0, 1);
  const to = new Date(from.getFullYear(), 11, 31);
  return { from, to, label: String(from.getFullYear()) };
}

export const inRange = (k: string, from: Date, to: Date) => k >= dateKey(from) && k <= dateKey(to);

/* ---------- ARC-VISION (Field & Site Personnel) ---------- */

export type VisionPersonKind = "supervisor" | "worker";
export type RateType = "weekly" | "daily";
export type VisionAttendanceStatus = "on-time" | "late";
export type ApprovalStatus = "pending" | "approved" | "declined";
export type FinanceKind = "cash-advance" | "loan";
export type NoteTag = "general" | "progress" | "safety" | "issue";

export const CASH_ADVANCE_AMOUNTS = [1000, 1500, 2000] as const;
export const LOAN_AMOUNTS = [2000, 3000, 4000, 5000] as const;
export const LOAN_INSTALLMENTS = 4;
export const REGULAR_HOURS_PER_DAY = 8;
export const WEDNESDAY = 3;
export const SATURDAY = 6;

export const WORKER_ROLES = [
  "Foreman",
  "Mason",
  "Carpenter",
  "Steelman",
  "Electrician",
  "Plumber",
  "Welder",
  "Painter",
  "Heavy Equipment Operator",
  "Laborer",
];

export interface VisionPerson {
  id: string;
  kind: VisionPersonKind;
  name: string;
  role: string;
  employeeNo: string;
  phone: string;
  shiftStart: number;
  shiftEnd: number;
  rateType: RateType;
  rate: number;
  supervisorId?: string;
  siteName?: string;
  siteAddress?: string;
  badgeToken: string;
  startDate: string;
  avatarPhoto?: string;
  faceDescriptor?: number[];
  faceDescriptors?: number[][];
  faceEnrolledAt?: string;
  hasPasscode?: boolean;
}

export interface StoredVisionPerson extends VisionPerson {
  passHash?: string;
  passSalt?: string;
}

export interface VisionAttendance {
  id: string;
  workerId: string;
  date: string;
  timeIn: number;
  timeOut: number | null;
  status: VisionAttendanceStatus;
  recordedBy: string;
  siteName?: string;
  inPhotoId?: string;
  inScore?: number;
  outPhotoId?: string;
  outScore?: number;
  captureMode?: "live" | "fallback";
  livenessVerified?: boolean;
}

export interface VisionOvertime {
  id: string;
  workerId: string;
  requestedBy: string;
  date: string;
  plannedStart: number;
  plannedEnd: number;
  reason: string;
  status: ApprovalStatus;
  filedAt: string;
  reviewedAt?: string;
  startedAt?: number;
  endedAt?: number;
  beforePhotoId?: string;
  afterPhotoId?: string;
  startFaceId?: string;
  endFaceId?: string;
  startScore?: number;
  endScore?: number;
  livenessVerified?: boolean;
}

export interface VisionFinanceRequest {
  id: string;
  workerId: string;
  requestedBy: string;
  kind: FinanceKind;
  amount: number;
  filedAt: string;
  status: ApprovalStatus;
  reviewedAt?: string;
  note?: string;
}

export interface VisionSiteNote {
  id: string;
  authorId: string;
  siteId?: string;
  workerId?: string;
  date: string;
  tag: NoteTag;
  text: string;
  createdAt: string;
}

export interface VisionSiteCheckin {
  id: string;
  supervisorId: string;
  date: string;
  time: number;
  siteName: string;
  location: string;
  sitePhotoId?: string;
  facePhotoId?: string;
  faceScore?: number;
  livenessVerified?: boolean;
}

export interface VisionPayrollRelease {
  id: string;
  weekEnd: string;
  siteId?: string;
  releasedBy?: string;
  releasedByName?: string;
  releasedAt: string;
  totalNet: number;
  workerCount: number;
}

export function visionBadgeQrPayload(p: Pick<VisionPerson, "employeeNo" | "badgeToken">): string {
  return `ARCVISION:1:${p.employeeNo}:${p.badgeToken}`;
}

export const visionStatusFor = (
  p: Pick<VisionPerson, "shiftStart">,
  timeIn: number,
  graceMinutes: number,
): VisionAttendanceStatus => (timeIn <= p.shiftStart + graceMinutes ? "on-time" : "late");

export function visionWorkedMinutes(a: Pick<VisionAttendance, "timeIn" | "timeOut">, now?: number) {
  const out = a.timeOut ?? now ?? a.timeIn;
  let d = out - a.timeIn;
  if (d > 300) d -= 60;
  return Math.max(0, d);
}

export function overtimeMinutes(o: Pick<VisionOvertime, "startedAt" | "endedAt">, now?: number) {
  if (o.startedAt == null) return 0;
  const end = o.endedAt ?? now ?? o.startedAt;
  return Math.max(0, end - o.startedAt);
}

export type OvertimePhase = "pending" | "declined" | "scheduled" | "ready" | "in-progress" | "completed" | "missed";
export function overtimePhase(o: VisionOvertime, today: string): OvertimePhase {
  if (o.status === "pending") return "pending";
  if (o.status === "declined") return "declined";
  if (o.endedAt != null) return "completed";
  if (o.startedAt != null) return "in-progress";
  if (o.date > today) return "scheduled";
  if (o.date === today) return "ready";
  return "missed";
}

export function dailyRateOf(p: Pick<VisionPerson, "rate" | "rateType">, workDaysPerWeek: number) {
  return p.rateType === "daily" ? p.rate : p.rate / Math.max(1, workDaysPerWeek);
}

export function hourlyRateOf(p: Pick<VisionPerson, "rate" | "rateType">, workDaysPerWeek: number) {
  return dailyRateOf(p, workDaysPerWeek) / REGULAR_HOURS_PER_DAY;
}

export function isCashAdvanceWindowOpen(today: string, enforceCutoff: boolean): boolean {
  if (!enforceCutoff) return true;
  return dayOfWeek(today) < WEDNESDAY;
}

export function nextCashAdvanceWindowStart(today: string): string {
  const dow = dayOfWeek(today);
  return dow < WEDNESDAY ? today : addDays(today, 7 - dow);
}

export function cashAdvanceWednesdayFor(k: string): string {
  return addDays(weekStartFor(k), WEDNESDAY);
}

export interface Deduction {
  requestId: string;
  kind: FinanceKind;
  due: string;
  amount: number;
  installment: number;
  of: number;
  principal: number;
}

export function deductionSchedule(f: VisionFinanceRequest): Deduction[] {
  if (f.status !== "approved") return [];
  const anchor = f.reviewedAt && f.reviewedAt > f.filedAt ? f.reviewedAt : f.filedAt;
  const payday = weekEndFor(anchor);
  if (f.kind === "cash-advance") {
    return [{ requestId: f.id, kind: f.kind, due: payday, amount: f.amount, installment: 1, of: 1, principal: f.amount }];
  }
  const each = Math.round((f.amount / LOAN_INSTALLMENTS) * 100) / 100;
  return Array.from({ length: LOAN_INSTALLMENTS }, (_, i) => ({
    requestId: f.id,
    kind: f.kind,
    due: addDays(payday, 7 * (i + 1)),
    amount: each,
    installment: i + 1,
    of: LOAN_INSTALLMENTS,
    principal: f.amount,
  }));
}

export function loanBalance(f: VisionFinanceRequest, asOf: string) {
  return deductionSchedule(f)
    .filter((d) => d.due > asOf)
    .reduce((s, d) => s + d.amount, 0);
}

export interface PayrollDay {
  date: string;
  timeIn: number;
  timeOut: number | null;
  status: VisionAttendanceStatus;
  regularMinutes: number;
  pay: number;
}

export interface PayrollOt {
  id: string;
  date: string;
  minutes: number;
  pay: number;
  beforePhotoId?: string;
  afterPhotoId?: string;
}

export interface PayrollLine {
  worker: VisionPerson;
  weekEnd: string;
  dailyRate: number;
  hourlyRate: number;
  days: PayrollDay[];
  daysWorked: number;
  openShifts: number;
  regularMinutes: number;
  regularPay: number;
  ot: PayrollOt[];
  otMinutes: number;
  otPay: number;
  gross: number;
  deductions: Deduction[];
  cashAdvance: number;
  loan: number;
  totalDeductions: number;
  net: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computePayroll(
  worker: VisionPerson,
  weekEnd: string,
  data: { attendance: VisionAttendance[]; overtime: VisionOvertime[]; finance: VisionFinanceRequest[] },
  settings: Pick<Settings, "workDaysPerWeek">,
): PayrollLine {
  const weekStart = addDays(weekEnd, -6);
  const inWeek = (k: string) => k >= weekStart && k <= weekEnd;
  const dailyRate = dailyRateOf(worker, settings.workDaysPerWeek);
  const hourlyRate = dailyRate / REGULAR_HOURS_PER_DAY;

  const days: PayrollDay[] = data.attendance
    .filter((a) => a.workerId === worker.id && inWeek(a.date))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((a) => {
      const regularMinutes = a.timeOut == null ? 0 : Math.min(REGULAR_HOURS_PER_DAY * 60, visionWorkedMinutes(a));
      return {
        date: a.date,
        timeIn: a.timeIn,
        timeOut: a.timeOut,
        status: a.status,
        regularMinutes,
        pay: round2((regularMinutes / 60) * hourlyRate),
      };
    });

  const ot: PayrollOt[] = data.overtime
    .filter((o) => o.workerId === worker.id && o.status === "approved" && o.endedAt != null && inWeek(o.date))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((o) => {
      const minutes = overtimeMinutes(o);
      return {
        id: o.id,
        date: o.date,
        minutes,
        pay: round2((minutes / 60) * hourlyRate),
        beforePhotoId: o.beforePhotoId,
        afterPhotoId: o.afterPhotoId,
      };
    });

  const deductions = data.finance
    .filter((f) => f.workerId === worker.id)
    .flatMap(deductionSchedule)
    .filter((d) => d.due === weekEnd);

  const regularMinutes = days.reduce((s, d) => s + d.regularMinutes, 0);
  const regularPay = round2((regularMinutes / 60) * hourlyRate);
  const otMinutes = ot.reduce((s, o) => s + o.minutes, 0);
  const otPay = round2((otMinutes / 60) * hourlyRate);
  const cashAdvance = round2(deductions.filter((d) => d.kind === "cash-advance").reduce((s, d) => s + d.amount, 0));
  const loan = round2(deductions.filter((d) => d.kind === "loan").reduce((s, d) => s + d.amount, 0));
  const gross = round2(regularPay + otPay);
  const totalDeductions = round2(cashAdvance + loan);

  return {
    worker,
    weekEnd,
    dailyRate,
    hourlyRate,
    days,
    daysWorked: days.filter((d) => d.timeOut != null).length,
    openShifts: days.filter((d) => d.timeOut == null).length,
    regularMinutes,
    regularPay,
    ot,
    otMinutes,
    otPay,
    gross,
    deductions,
    cashAdvance,
    loan,
    totalDeductions,
    net: round2(gross - totalDeductions),
  };
}

/* ---------- Shared Session, Bootstrap & Vault ---------- */

export type SessionKind = "ceo" | "core-worker" | "vision-supervisor";

export interface SessionInfo {
  kind: SessionKind;
  personId: string;
}

export interface Bootstrap {
  engine?: "postgres" | "sqlite" | "device";
  revision?: number;
  ceoAuth?: { hash: string; salt: string };
  settings: Settings;
  session: SessionInfo | null;
  ceo: CeoProfile | null;
  core: {
    workers: CoreWorker[];
    attendance: CoreAttendance[];
    journals: CoreJournal[];
    requests: CoreRequest[];
  };
  vision: {
    people: VisionPerson[];
    attendance: VisionAttendance[];
    overtime: VisionOvertime[];
    finance: VisionFinanceRequest[];
    notes: VisionSiteNote[];
    checkins: VisionSiteCheckin[];
    releases: VisionPayrollRelease[];
  };
}

export interface VaultSnapshot {
  format: "arc-track-v1";
  revision: number;
  settings: Settings;
  ceo: CeoProfile | null;
  ceoAuth: { hash: string; salt: string };
  core: {
    workers: CoreWorker[];
    attendance: CoreAttendance[];
    journals: CoreJournal[];
    requests: CoreRequest[];
  };
  vision: {
    people: StoredVisionPerson[];
    attendance: VisionAttendance[];
    overtime: VisionOvertime[];
    finance: VisionFinanceRequest[];
    notes: VisionSiteNote[];
    checkins: VisionSiteCheckin[];
    releases: VisionPayrollRelease[];
  };
  photos?: Record<string, string>;
}

/* ---------- Date, Time & Formatting Helpers ---------- */

export const pad = (n: number) => String(n).padStart(2, "0");
export const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseKey = (k: string) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const todayKey = () => dateKey(new Date());
export const addDays = (k: string, n: number) => {
  const d = parseKey(k);
  d.setDate(d.getDate() + n);
  return dateKey(d);
};
export const daysAgoKey = (n: number) => addDays(todayKey(), -n);
export const isWeekday = (d: Date) => d.getDay() !== 0 && d.getDay() !== 6;
export const dayOfWeek = (k: string) => parseKey(k).getDay();
export const nowMinutes = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
};
export const fmtTime = (m: number | null | undefined) => {
  if (m == null) return "—";
  const total = Math.floor(m);
  const h = Math.floor(total / 60) % 24;
  const ap = h >= 12 ? "PM" : "AM";
  return `${pad(h % 12 || 12)}:${pad(total % 60)} ${ap}`;
};
export const fmtHours = (mins: number) => `${Math.floor(mins / 60)}h ${pad(Math.floor(mins % 60))}m`;
export const fmtDuration = fmtHours;
export const fmtDate = (k: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) =>
  parseKey(k).toLocaleDateString("en-US", opts);
export const uid = () => Math.random().toString(36).slice(2, 10);

const MONTHS_ASCII = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
export function fmtDateAscii(k: string, withYear = false): string {
  const [y, m, d] = k.split("-").map(Number);
  const mon = MONTHS_ASCII[(m || 1) - 1] ?? "Jan";
  return withYear ? `${mon} ${d}, ${y}` : `${mon} ${d}`;
}

export const weekEndFor = (k: string) => addDays(k, SATURDAY - dayOfWeek(k));
export const weekStartFor = (k: string) => addDays(weekEndFor(k), -6);
export const weekLabel = (weekEnd: string) =>
  `${fmtDate(weekStartFor(weekEnd))} – ${fmtDate(weekEnd, { month: "short", day: "numeric", year: "numeric" })}`;
export const weekLabelAscii = (weekEnd: string) =>
  `${fmtDateAscii(weekStartFor(weekEnd))} to ${fmtDateAscii(weekEnd, true)}`;

export function fmtMoney(n: number, currency = "₱", decimals = 2) {
  const sign = n < 0 ? "−" : "";
  return `${sign}${currency}${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}
export const fmtK = (n: number) => (n % 1000 === 0 ? `${n / 1000}k` : `${(n / 1000).toFixed(1)}k`);
