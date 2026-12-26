import {
  ROLE_META,
  WEDNESDAY,
  addDays,
  computePayroll,
  coreStatusFor,
  dayOfWeek,
  isWeekday,
  pad,
  parseKey,
  visionStatusFor,
  weekEndFor,
} from "./model.ts";
import type {
  CoreAttendance,
  CoreAttendanceStatus,
  CoreRole,
  CoreWorker,
  RateType,
  VisionAttendance,
  VisionPerson,
} from "./model.ts";
import type { EngineCrypto, EngineState } from "./engine.ts";
import type { StoredVisionPerson } from "./model.ts";

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStr(s: string) {
  let h = 7;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h);
}

/* ============================================================================================== */
/* ARC-CORE Sample Workforce (Office & OJT)                                                       */
/* ============================================================================================== */

const JOURNAL_POOL: [string, string, string][] = [
  ["Completed ARC-TRACK API pagination", "Implemented cursor pagination for /attendance\nWrote unit tests for shift grace periods\nCode review with Paolo", ""],
  ["Design QA for mobile & desktop shell", "Audited responsive breakpoints across tablet and desktop\nRefined badge card typography\nVerified dark-theme contrast tokens", ""],
  ["PostgreSQL indexing & query profiling", "Profiled monthly report aggregations\nAdded composite index on (worker_id, date)\nVerified connection pool handling", ""],
  ["Sprint planning & QR badge rollout", "Prepared printable ID badge templates\nPicked up 3 tickets for CSV report exports\nTested rear-camera QR scanning on iOS & Android", ""],
  ["Biometric face matching calibration", "Validated 5-sample 128-D face descriptor consensus\nTested varied office lighting conditions\nDemoed enrollment flow to leadership", ""],
  ["Attendance audit & bug bash", "Reproduced 4 edge cases on overnight grace window\nFixed date-boundary formatting in CSV exports\nUpdated release QA checklist", ""],
  ["Accessibility & keyboard navigation", "Added ARIA labels across modal sheets\nVerified focus rings and reduced-motion animations\nShared audit summary with Arcvis team", ""],
  ["Client milestone review", "Consolidated partner feedback from weekly sync\nPrioritized Q1 workforce analytics roadmap\nDrafted deployment notes", ""],
];

/** Loads the 11-member ARC-CORE sample office & OJT team. Idempotent if already present. */
export async function seedCoreSample(state: EngineState, crypto: EngineCrypto, today: string, nowMin?: number) {
  if (state.coreWorkers.some((w) => w.employeeNo === "EX-0012" || w.employeeNo === "FT-0231")) return;
  const now = nowMin ?? new Date().getHours() * 60 + new Date().getMinutes();
  const domain = state.settings.emailDomain || "arcvis.com";

  const prevWeekday = (n: number) => {
    let d = today;
    let left = n;
    while (left > 0) {
      d = addDays(d, -1);
      if (isWeekday(parseKey(d))) left--;
    }
    return d;
  };

  const sampleStaff: {
    id: string;
    name: string;
    role: CoreRole;
    position: string;
    department: string;
    employeeNo: string;
    startDate: string;
    school?: string;
  }[] = [
    { id: "cw1", name: "Ramon Villanueva", role: "executive", position: "Chief Operating Officer", department: "Executive Office", employeeNo: "EX-0012", startDate: addDays(today, -1400) },
    { id: "cw2", name: "Lourdes Tan", role: "executive", position: "Chief Financial Officer", department: "Finance", employeeNo: "EX-0019", startDate: addDays(today, -980) },
    { id: "cw3", name: "Andrea Santos", role: "full-time", position: "Lead Product Designer", department: "Design", employeeNo: "FT-0231", startDate: addDays(today, -720) },
    { id: "cw4", name: "Paolo Garcia", role: "full-time", position: "Systems Engineer", department: "Engineering", employeeNo: "FT-0244", startDate: addDays(today, -540) },
    { id: "cw5", name: "Kristine Lim", role: "full-time", position: "People Operations Lead", department: "People", employeeNo: "FT-0262", startDate: addDays(today, -410) },
    { id: "cw6", name: "Jerome Bautista", role: "full-time", position: "Senior Accountant", department: "Finance", employeeNo: "FT-0270", startDate: addDays(today, -300) },
    { id: "cw7", name: "Miguel Reyes", role: "part-time", position: "Client Support Specialist", department: "Operations", employeeNo: "PT-0088", startDate: addDays(today, -260) },
    { id: "cw8", name: "Nina Flores", role: "part-time", position: "Technical Writer", department: "Product", employeeNo: "PT-0091", startDate: addDays(today, -190) },
    { id: "cw9", name: "Bea Dizon", role: "ojt", position: "Software Engineering Intern", department: "Engineering", employeeNo: "OJ-0317", startDate: prevWeekday(56), school: "Ateneo de Manila University" },
    { id: "cw10", name: "Carlo Mendoza", role: "ojt", position: "Product Design Intern", department: "Design", employeeNo: "OJ-0322", startDate: prevWeekday(31), school: "De La Salle University" },
    { id: "cw11", name: "Iris Navarro", role: "ojt", position: "People Ops Intern", department: "People", employeeNo: "OJ-0325", startDate: prevWeekday(18), school: "University of Santo Tomas" },
  ];

  const unclockedToday = new Set(["cw1", "cw3", "cw7", "cw9"]);

  const workers: CoreWorker[] = sampleStaff.map((s) => {
    const email = `${s.name.split(" ")[0].toLowerCase()}.${s.name.split(" ").slice(-1)[0].toLowerCase()}@${domain}`;
    const phone = `+63 9${pad(hashStr(s.id) % 100)} ${100 + (hashStr(s.id) % 900)} ${1000 + (hashStr(s.name) % 9000)}`;
    const shift = ROLE_META[s.role];
    return {
      ...s,
      email,
      phone,
      badgeToken: crypto.badge(),
      shiftStart: shift.start,
      shiftEnd: shift.end,
      requiredHours: s.role === "ojt" ? state.settings.ojtRequiredHours : undefined,
      school: s.school,
    };
  });
  state.coreWorkers.push(...workers);

  const attendance: CoreAttendance[] = [];
  workers.forEach((s, wi) => {
    const rnd = mulberry32(wi * 977 + 13);
    const reliability = 0.76 + rnd() * 0.2;
    for (let i = 120; i >= 0; i--) {
      const key = addDays(today, -i);
      if (key < s.startDate || !isWeekday(parseKey(key))) continue;
      const late = rnd() > reliability;
      const tin = late
        ? s.shiftStart + state.settings.graceMinutes + 2 + Math.floor(rnd() * 36)
        : s.shiftStart - 22 + Math.floor(rnd() * 30);
      const tout = s.shiftEnd - 4 + Math.floor(rnd() * 36);
      const st: CoreAttendanceStatus = coreStatusFor(s, tin, state.settings.graceMinutes);

      if (i === 0) {
        if (unclockedToday.has(s.id) || tin > now || rnd() < 0.1) continue;
        attendance.push({
          id: `ca-${s.id}-${key}`,
          workerId: s.id,
          date: key,
          timeIn: tin,
          timeOut: now > tout + 20 ? tout : null,
          status: st,
          captureMode: "live",
          station: state.settings.stationCode,
          location: state.settings.officeAddress,
        });
        continue;
      }
      const r = rnd();
      if (r < 0.025) {
        attendance.push({
          id: `ca-${s.id}-${key}`,
          workerId: s.id,
          date: key,
          timeIn: null,
          timeOut: null,
          status: "absent",
          station: state.settings.stationCode,
          location: state.settings.officeAddress,
        });
      } else if (r < 0.055) {
        attendance.push({
          id: `ca-${s.id}-${key}`,
          workerId: s.id,
          date: key,
          timeIn: null,
          timeOut: null,
          status: "leave",
          station: state.settings.stationCode,
          location: state.settings.officeAddress,
        });
      } else {
        attendance.push({
          id: `ca-${s.id}-${key}`,
          workerId: s.id,
          date: key,
          timeIn: tin,
          timeOut: tout,
          status: st,
          captureMode: "live",
          station: state.settings.stationCode,
          location: state.settings.officeAddress,
        });
      }
    }
  });
  state.coreAttendance.push(...attendance);

  ["cw9", "cw10", "cw3", "cw11"].forEach((wid, wi) => {
    for (let i = 1; i <= 7; i++) {
      const k = prevWeekday(i);
      const [summary, tasks, blockers] = JOURNAL_POOL[(i + wi * 3) % JOURNAL_POOL.length];
      state.coreJournals.push({
        id: `cj-${wid}-${i}`,
        workerId: wid,
        date: k,
        summary,
        tasks,
        blockers: blockers || undefined,
      });
    }
  });

  state.coreRequests.push(
    { id: "cr1", workerId: "cw4", kind: "leave", category: "Vacation", from: addDays(today, 6), to: addDays(today, 4), reason: "Scheduled family trip, handoff notes shared with engineering.", status: "pending", filedAt: addDays(today, -1) },
    { id: "cr2", workerId: "cw10", kind: "late", category: "Public transport", from: today, to: today, reason: "Commuter rail delay of 25 minutes during morning rush.", status: "pending", filedAt: today },
    { id: "cr3", workerId: "cw8", kind: "absence", category: "Illness", from: addDays(today, -3), to: addDays(today, -3), reason: "Flu symptoms, medical clearance submitted to People Ops.", status: "pending", filedAt: addDays(today, -3) },
    { id: "cr4", workerId: "cw9", kind: "late", category: "Traffic", from: prevWeekday(4), to: prevWeekday(4), reason: "Heavy rain and road closure along main avenue.", status: "approved", filedAt: prevWeekday(4) },
    { id: "cr5", workerId: "cw3", kind: "leave", category: "Sick", from: prevWeekday(12), to: prevWeekday(12), reason: "Severe migraine, rested and recovered.", status: "approved", filedAt: prevWeekday(12) },
    { id: "cr6", workerId: "cw7", kind: "absence", category: "Family emergency", from: prevWeekday(9), to: prevWeekday(9), reason: "Accompanied family member to hospital checkup.", status: "approved", filedAt: prevWeekday(9) },
    { id: "cr7", workerId: "cw9", kind: "absence", category: "School requirement", from: prevWeekday(20), to: prevWeekday(20), reason: "Capstone thesis defense at university.", status: "approved", filedAt: prevWeekday(22) },
  );
  // Fix reversed range in cr1 (today+4 to today+6)
  state.coreRequests.find((r) => r.id === "cr1")!.from = addDays(today, 4);
  state.coreRequests.find((r) => r.id === "cr1")!.to = addDays(today, 6);
}

/* ============================================================================================== */
/* ARC-VISION Sample Sites & Crew (Field Operations)                                              */
/* ============================================================================================== */

const SUPERVISORS: {
  id: string;
  name: string;
  employeeNo: string;
  phone: string;
  siteName: string;
  siteAddress: string;
  rateType: RateType;
  rate: number;
}[] = [
  { id: "s-101", name: "Rogelio Dimaculangan", employeeNo: "SS-101", phone: "+63 917 402 1188", siteName: "Northgate Tower · Block A", siteAddress: "EDSA cor. North Ave, Quezon City", rateType: "weekly", rate: 7500 },
  { id: "s-102", name: "Marites Aquino", employeeNo: "SS-102", phone: "+63 918 233 7710", siteName: "Riverside Residences", siteAddress: "C5 Road, Bagong Ilog, Pasig City", rateType: "weekly", rate: 7200 },
];

const VISION_WORKERS: {
  id: string;
  name: string;
  role: string;
  employeeNo: string;
  rateType: RateType;
  rate: number;
  supervisorId?: string;
  phone?: string;
}[] = [
  { id: "vw-1001", name: "Danilo Reyes", role: "Foreman", employeeNo: "AV-1001", rateType: "weekly", rate: 6000, supervisorId: "s-101", phone: "+63 927 118 4402" },
  { id: "vw-1002", name: "Jomar Santos", role: "Mason", employeeNo: "AV-1002", rateType: "daily", rate: 750, supervisorId: "s-101" },
  { id: "vw-1003", name: "Ricky Bautista", role: "Carpenter", employeeNo: "AV-1003", rateType: "daily", rate: 720, supervisorId: "s-101", phone: "+63 906 552 0193" },
  { id: "vw-1004", name: "Arnel Cruz", role: "Steelman", employeeNo: "AV-1004", rateType: "daily", rate: 700, supervisorId: "s-101" },
  { id: "vw-1005", name: "Leo Mendoza", role: "Laborer", employeeNo: "AV-1005", rateType: "daily", rate: 610, supervisorId: "s-101" },
  { id: "vw-1006", name: "Ramil Garcia", role: "Welder", employeeNo: "AV-1006", rateType: "daily", rate: 800, supervisorId: "s-101" },
  { id: "vw-1007", name: "Edwin Villanueva", role: "Electrician", employeeNo: "AV-1007", rateType: "daily", rate: 850, supervisorId: "s-102", phone: "+63 915 870 3321" },
  { id: "vw-1008", name: "Noel Pascual", role: "Plumber", employeeNo: "AV-1008", rateType: "daily", rate: 780, supervisorId: "s-102" },
  { id: "vw-1009", name: "Jessa Ramos", role: "Painter", employeeNo: "AV-1009", rateType: "daily", rate: 650, supervisorId: "s-102" },
  { id: "vw-1010", name: "Bong Navarro", role: "Heavy Equipment Operator", employeeNo: "AV-1010", rateType: "weekly", rate: 5700, supervisorId: "s-102" },
  { id: "vw-1011", name: "Paolo Castillo", role: "Laborer", employeeNo: "AV-1011", rateType: "daily", rate: 610, supervisorId: "s-102" },
  { id: "vw-1012", name: "Kevin Lim", role: "Mason", employeeNo: "AV-1012", rateType: "daily", rate: 740 },
];

export const SAMPLE_SUPERVISOR_PASSCODE = "1234";

/** Loads a realistic two-site ARC-VISION sample workforce. Idempotent if already present. */
export async function seedVisionSample(state: EngineState, crypto: EngineCrypto, today: string, nowMin?: number) {
  if (state.visionPeople.some((p) => p.employeeNo === "SS-101" || p.employeeNo === "AV-1001")) return;
  const now = nowMin ?? new Date().getHours() * 60 + new Date().getMinutes();
  const startDate = addDays(today, -120);
  const ws = state.settings.workDaysPerWeek;
  const isWorkday = (k: string) =>
    ws >= 7 ? true : ws === 6 ? dayOfWeek(k) !== 0 : dayOfWeek(k) !== 0 && dayOfWeek(k) !== 6;

  const { hash, salt } = await crypto.hash(SAMPLE_SUPERVISOR_PASSCODE);
  const seededSupervisors: StoredVisionPerson[] = [];
  for (const s of SUPERVISORS) {
    const sup: StoredVisionPerson = {
      ...s,
      kind: "supervisor",
      role: "Site Manager",
      shiftStart: 390,
      shiftEnd: 1020,
      badgeToken: crypto.badge(),
      startDate,
      passHash: hash,
      passSalt: salt,
    };
    seededSupervisors.push(sup);
    state.visionPeople.push(sup);
  }
  const workers: VisionPerson[] = VISION_WORKERS.map((w) => ({
    ...w,
    kind: "worker",
    phone: w.phone ?? "",
    shiftStart: 420,
    shiftEnd: 960,
    badgeToken: crypto.badge(),
    startDate,
  }));
  state.visionPeople.push(...workers);

  const personnel: VisionPerson[] = [...seededSupervisors, ...workers];
  personnel.forEach((p, wi) => {
    if (p.kind === "worker" && !p.supervisorId) return;
    const isSup = p.kind === "supervisor";
    const rnd = mulberry32(wi * 977 + 31);
    const reliability = isSup ? 0.94 : 0.78 + rnd() * 0.18;
    for (let i = 35; i >= 0; i--) {
      const date = addDays(today, -i);
      if (!isWorkday(date)) continue;
      const late = rnd() > reliability;
      const timeIn = isSup
        ? late
          ? 390 + state.settings.graceMinutes + 2 + Math.floor(rnd() * 15)
          : 382 + Math.floor(rnd() * 16)
        : late
          ? 420 + state.settings.graceMinutes + 3 + Math.floor(rnd() * 40)
          : 395 + Math.floor(rnd() * 32);
      const timeOut = isSup ? 1015 + Math.floor(rnd() * 20) : 958 + Math.floor(rnd() * 22);
      if (i === 0) {
        if (now < timeIn || (!isSup && rnd() < 0.15)) continue;
        state.visionAttendance.push(mk(p, date, timeIn, now > timeOut + 15 ? timeOut : null));
        continue;
      }
      if (!isSup && rnd() < 0.05) continue;
      state.visionAttendance.push(mk(p, date, timeIn, timeOut));
    }
  });

  function mk(p: VisionPerson, date: string, timeIn: number, timeOut: number | null): VisionAttendance {
    const supId = p.kind === "supervisor" ? p.id : p.supervisorId!;
    return {
      id: `va-${p.id}-${date}`,
      workerId: p.id,
      date,
      timeIn,
      timeOut,
      status: visionStatusFor(p, timeIn, state.settings.graceMinutes),
      recordedBy: supId,
      siteName: SUPERVISORS.find((s) => s.id === supId)?.siteName,
      captureMode: "live",
    };
  }

  const prevWorkday = (k: string, n: number) => {
    let d = k;
    let left = n;
    while (left > 0) {
      d = addDays(d, -1);
      if (isWorkday(d)) left--;
    }
    return d;
  };
  const nextWorkday = (k: string, n: number) => {
    let d = k;
    let left = n;
    while (left > 0) {
      d = addDays(d, 1);
      if (isWorkday(d)) left--;
    }
    return d;
  };

  const completed = [
    { id: "ot-s1", workerId: "vw-1002", date: prevWorkday(today, 3), start: 960, end: 1140, reason: "Pour and finish 4th floor slab before rain" },
    { id: "ot-s2", workerId: "vw-1006", date: prevWorkday(today, 5), start: 960, end: 1080, reason: "Weld stair stringers for Block A core" },
    { id: "ot-s3", workerId: "vw-1007", date: prevWorkday(today, 8), start: 960, end: 1110, reason: "Rough-in wiring for units 3A–3D" },
    { id: "ot-s4", workerId: "vw-1003", date: prevWorkday(today, 10), start: 960, end: 1080, reason: "Formworks for column C-12 to C-15" },
  ];
  for (const o of completed) {
    const w = workers.find((x) => x.id === o.workerId)!;
    state.visionOvertime.push({
      id: o.id,
      workerId: o.workerId,
      requestedBy: w.supervisorId!,
      date: o.date,
      plannedStart: o.start,
      plannedEnd: o.end,
      reason: o.reason,
      status: "approved",
      filedAt: addDays(o.date, -2),
      reviewedAt: addDays(o.date, -1),
      startedAt: o.start + 2,
      endedAt: o.end + 4,
      startScore: 96.4,
      endScore: 95.1,
    });
  }
  if (isWorkday(today)) {
    state.visionOvertime.push({
      id: "ot-today",
      workerId: "vw-1003",
      requestedBy: "s-101",
      date: today,
      plannedStart: 960,
      plannedEnd: 1080,
      reason: "Install roof truss bracing ahead of inspection",
      status: "approved",
      filedAt: addDays(today, -1),
      reviewedAt: addDays(today, -1),
    });
  }
  state.visionOvertime.push(
    {
      id: "ot-p1",
      workerId: "vw-1004",
      requestedBy: "s-101",
      date: nextWorkday(today, 1),
      plannedStart: 960,
      plannedEnd: 1140,
      reason: "Rebar tying for 5th floor beams — concrete pour scheduled next morning",
      status: "pending",
      filedAt: today,
    },
    {
      id: "ot-p2",
      workerId: "vw-1008",
      requestedBy: "s-102",
      date: nextWorkday(today, 2),
      plannedStart: 960,
      plannedEnd: 1080,
      reason: "Pressure test water lines for Tower 2 before turnover",
      status: "pending",
      filedAt: today,
    },
  );

  const lastWed = addDays(today, -((dayOfWeek(today) - WEDNESDAY + 7) % 7));
  const monBefore = addDays(lastWed, -2);
  const tueBefore = addDays(lastWed, -1);
  state.visionFinance.push(
    { id: "fin-s1", workerId: "vw-1002", requestedBy: "s-101", kind: "cash-advance", amount: 1500, filedAt: monBefore, status: "approved", reviewedAt: lastWed },
    { id: "fin-s2", workerId: "vw-1009", requestedBy: "s-102", kind: "cash-advance", amount: 1000, filedAt: tueBefore, status: "pending" },
    { id: "fin-s3", workerId: "vw-1007", requestedBy: "s-102", kind: "cash-advance", amount: 2000, filedAt: addDays(monBefore, -7), status: "approved", reviewedAt: addDays(lastWed, -7) },
    { id: "fin-s4", workerId: "vw-1005", requestedBy: "s-101", kind: "loan", amount: 4000, filedAt: addDays(today, -15), status: "approved", reviewedAt: addDays(today, -14), note: "Child's school enrollment" },
    { id: "fin-s5", workerId: "vw-1011", requestedBy: "s-102", kind: "loan", amount: 3000, filedAt: addDays(today, -1), status: "pending", note: "Medical bills" },
  );

  for (const s of SUPERVISORS) {
    if (isWorkday(today) && now >= 390) {
      state.visionCheckins.push({
        id: `ci-${s.id}-${today}`,
        supervisorId: s.id,
        date: today,
        time: 386,
        siteName: s.siteName,
        location: s.siteAddress,
        faceScore: 97.6,
        livenessVerified: true,
      });
    }
    for (let i = 1; i <= 6; i++) {
      const date = prevWorkday(today, i);
      state.visionCheckins.push({
        id: `ci-${s.id}-${date}`,
        supervisorId: s.id,
        date,
        time: 385 + i * 2,
        siteName: s.siteName,
        location: s.siteAddress,
        faceScore: 97.2,
      });
    }
  }
  const nowIso = new Date().toISOString();
  state.visionNotes.push(
    { id: "vn-s1", authorId: "s-101", siteId: "s-101", date: prevWorkday(today, 1), tag: "progress", text: "4th floor slab poured and cured. Formworks moving up to 5th floor tomorrow.", createdAt: nowIso },
    { id: "vn-s2", authorId: "s-101", siteId: "s-101", workerId: "vw-1005", date: prevWorkday(today, 2), tag: "safety", text: "Reminded Leo to clip harness when working near the slab edge.", createdAt: nowIso },
    { id: "vn-s3", authorId: "s-102", siteId: "s-102", date: prevWorkday(today, 1), tag: "issue", text: "Cement delivery delayed until 10 AM. Crew reassigned to painting Tower 2 lobby.", createdAt: nowIso },
  );

  for (let i = 1; i <= 3; i++) {
    const weekEnd = addDays(weekEndFor(today), -7 * i);
    const lines = personnel.map((w) =>
      computePayroll(
        w,
        weekEnd,
        { attendance: state.visionAttendance, overtime: state.visionOvertime, finance: state.visionFinance },
        state.settings,
      ),
    );
    state.visionReleases.push({
      id: `pr-${weekEnd}`,
      weekEnd,
      releasedBy: "ceo",
      releasedByName: "Executive",
      releasedAt: `${weekEnd}T17:30:00.000Z`,
      totalNet: Math.round(lines.reduce((s, l) => s + l.net, 0) * 100) / 100,
      workerCount: lines.filter((l) => l.gross > 0).length,
    });
  }

  // Sample BOM & Receipts for Northgate Tower (over budget) and Riverside Residences (on track)
  const bomSeed = [
    { id: "bom-s101-1", siteId: "s-101", itemName: "Portland Cement (40kg)", category: "Masonry & Concrete", unit: "bags", estimatedQty: 200, estimatedUnitCost: 265, estimatedTotal: 53000 },
    { id: "bom-s101-2", siteId: "s-101", itemName: "Deformed Steel Bar 10mm x 6m", category: "Steel & Rebar", unit: "pcs", estimatedQty: 180, estimatedUnitCost: 195, estimatedTotal: 35100 },
    { id: "bom-s101-3", siteId: "s-101", itemName: "CHB 4\" Hollow Block", category: "Masonry & Concrete", unit: "pcs", estimatedQty: 1200, estimatedUnitCost: 18, estimatedTotal: 21600 },
    { id: "bom-s101-4", siteId: "s-101", itemName: "Marine Plywood 1/2\" x 4x8", category: "Carpentry & Formworks", unit: "sheets", estimatedQty: 45, estimatedUnitCost: 780, estimatedTotal: 35100 },
    { id: "bom-s101-5", siteId: "s-101", itemName: "Tie Wire #16", category: "Hardware & Fasteners", unit: "kg", estimatedQty: 50, estimatedUnitCost: 95, estimatedTotal: 4750 },
    { id: "bom-s102-1", siteId: "s-102", itemName: "Portland Cement (40kg)", category: "Masonry & Concrete", unit: "bags", estimatedQty: 150, estimatedUnitCost: 265, estimatedTotal: 39750 },
    { id: "bom-s102-2", siteId: "s-102", itemName: "Latex Flat White Paint (16L)", category: "Finishing & Paint", unit: "pails", estimatedQty: 18, estimatedUnitCost: 2450, estimatedTotal: 44100 },
    { id: "bom-s102-3", siteId: "s-102", itemName: "THHN Stranded Wire 3.5mm", category: "Electrical", unit: "boxes", estimatedQty: 10, estimatedUnitCost: 3850, estimatedTotal: 38500 },
    { id: "bom-s102-4", siteId: "s-102", itemName: "PVC Pipe 2\" Orange (3m)", category: "Plumbing", unit: "lengths", estimatedQty: 40, estimatedUnitCost: 240, estimatedTotal: 9600 },
  ];
  state.visionBom = state.visionBom.filter((b) => b.siteId !== "s-101" && b.siteId !== "s-102");
  state.visionBom.push(...bomSeed.map((b) => ({ ...b, createdAt: nowIso, updatedAt: nowIso })));

  state.visionReceipts = state.visionReceipts.filter((r) => r.siteId !== "s-101" && r.siteId !== "s-102");
  state.visionReceipts.push(
    {
      id: "rcpt-s101-1",
      siteId: "s-101",
      date: prevWorkday(today, 3),
      vendor: "Wilcon Depot · Quezon Ave",
      receiptNo: "SI-40912",
      items: [
        { id: "rl-1", scannedName: "PORTLAND CEMENT 40KG", quantity: 215, unitPrice: 278, lineTotal: 59770, matchedBomItemId: "bom-s101-1", matchedBomName: "Portland Cement (40kg)", matchScore: 0.99 },
        { id: "rl-2", scannedName: "10MM DEFORMED BAR 6M", quantity: 190, unitPrice: 205, lineTotal: 38950, matchedBomItemId: "bom-s101-2", matchedBomName: "Deformed Steel Bar 10mm x 6m", matchScore: 0.91 },
        { id: "rl-3", scannedName: "CHB 4 INCH HOLLOW BLOCK", quantity: 1200, unitPrice: 19, lineTotal: 22800, matchedBomItemId: "bom-s101-3", matchedBomName: "CHB 4\" Hollow Block", matchScore: 0.95 },
      ],
      totalAmount: 121520,
      recordedBy: "s-101",
      recordedByName: "Rogelio Dimaculangan",
      createdAt: nowIso,
    },
    {
      id: "rcpt-s101-2",
      siteId: "s-101",
      date: prevWorkday(today, 1),
      vendor: "CitiHardware North EDSA",
      receiptNo: "OR-88241",
      items: [
        { id: "rl-4", scannedName: "MARINE PLYWOOD 1/2 4X8", quantity: 42, unitPrice: 820, lineTotal: 34440, matchedBomItemId: "bom-s101-4", matchedBomName: "Marine Plywood 1/2\" x 4x8", matchScore: 0.94 },
        { id: "rl-5", scannedName: "TIE WIRE #16", quantity: 55, unitPrice: 98, lineTotal: 5390, matchedBomItemId: "bom-s101-5", matchedBomName: "Tie Wire #16", matchScore: 1 },
      ],
      totalAmount: 39830,
      recordedBy: "s-101",
      recordedByName: "Rogelio Dimaculangan",
      createdAt: nowIso,
    },
    {
      id: "rcpt-s102-1",
      siteId: "s-102",
      date: prevWorkday(today, 2),
      vendor: "CW Home Depot Pasig",
      receiptNo: "SI-11904",
      items: [
        { id: "rl-6", scannedName: "PORTLAND CEMENT 40KG", quantity: 100, unitPrice: 262, lineTotal: 26200, matchedBomItemId: "bom-s102-1", matchedBomName: "Portland Cement (40kg)", matchScore: 0.99 },
        { id: "rl-7", scannedName: "LATEX FLAT WHITE 16L", quantity: 10, unitPrice: 2400, lineTotal: 24000, matchedBomItemId: "bom-s102-2", matchedBomName: "Latex Flat White Paint (16L)", matchScore: 0.89 },
        { id: "rl-8", scannedName: "THHN WIRE 3.5MM BOX", quantity: 6, unitPrice: 3820, lineTotal: 22920, matchedBomItemId: "bom-s102-3", matchedBomName: "THHN Stranded Wire 3.5mm", matchScore: 0.88 },
      ],
      totalAmount: 73120,
      recordedBy: "s-102",
      recordedByName: "Marites Aquino",
      createdAt: nowIso,
    },
  );
}
