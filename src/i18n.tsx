import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Languages } from "lucide-react";
import type { LivenessAction } from "../shared/biometrics";
import type { CoreRequestKind, CoreRole, NoteTag, SiteBudgetAlert } from "../shared/model";

export type Lang = "en" | "tl";

interface LangContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  toggle: () => void;
  t: (en: string, tl: string) => string;
}

const Ctx = createContext<LangContextValue>({
  lang: "en",
  setLang: () => {},
  toggle: () => {},
  t: (en) => en,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem("arc-track-lang");
      if (saved === "en" || saved === "tl") return saved;
    } catch {
      // ignore storage errors
    }
    return "en";
  });

  useEffect(() => {
    try {
      localStorage.setItem("arc-track-lang", lang);
    } catch {
      // ignore storage errors
    }
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = (next: Lang) => setLangState(next);
  const toggle = () => setLangState((prev) => (prev === "tl" ? "en" : "tl"));
  const t = (en: string, tl: string) => (lang === "tl" ? tl : en);

  return <Ctx.Provider value={{ lang, setLang, toggle, t }}>{children}</Ctx.Provider>;
}

export const useLang = () => useContext(Ctx);

export function LanguageToggle({
  className = "",
  dark = false,
}: {
  className?: string;
  dark?: boolean;
}) {
  const { lang, toggle } = useLang();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={lang === "tl" ? "Switch language to English" : "Ilipat ang wika sa Tagalog"}
      title={lang === "tl" ? "Switch to English" : "Ilipat sa Tagalog"}
      className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-[12.5px] font-semibold tracking-wide transition hover:brightness-105 ${
        dark
          ? "border-on-hero/20 bg-on-hero/12 text-on-hero hover:bg-on-hero/18"
          : "border-line bg-surface text-fg"
      } ${className}`}
    >
      <Languages size={14} className={dark ? "text-gold" : "text-gold-ink"} />
      <span>{lang === "tl" ? "Tagalog" : "English"}</span>
    </button>
  );
}

export function LanguageSelect({
  className = "",
  compact = false,
  dark = false,
}: {
  className?: string;
  compact?: boolean;
  dark?: boolean;
}) {
  const { lang, setLang } = useLang();
  return (
    <label
      className={`inline-flex shrink-0 items-center rounded-xl border transition focus-within:border-gold ${
        compact ? "h-9 gap-1 px-2 text-[12px]" : "h-10 gap-1.5 px-2.5 text-[13.5px]"
      } ${
        dark
          ? "border-on-hero/20 bg-on-hero/12 text-on-hero"
          : "border-line bg-surface text-fg"
      } ${className}`}
    >
      <Languages size={compact ? 14 : 15} className={`shrink-0 ${dark ? "text-gold" : "text-gold-ink"}`} />
      <select
        value={lang}
        onChange={(e) => setLang(e.target.value === "tl" ? "tl" : "en")}
        aria-label={lang === "tl" ? "Piliin ang wika" : "Select language"}
        className={`cursor-pointer bg-transparent font-semibold outline-none ${
          compact ? "pr-0.5" : "pr-1"
        } ${dark ? "text-on-hero" : "text-fg"}`}
      >
        <option value="en">{compact ? "EN" : "English"}</option>
        <option value="tl">{compact ? "TL" : "Tagalog"}</option>
      </select>
    </label>
  );
}

export function livenessPrompt(action: LivenessAction, lang: Lang): string {
  if (lang === "tl") {
    if (action === "turn-left") return "Dahan-dahang lumingon sa kaliwa";
    if (action === "turn-right") return "Dahan-dahang lumingon sa kanan";
    return "Ngumiti nang malapad";
  }
  if (action === "turn-left") return "Slowly turn head left";
  if (action === "turn-right") return "Slowly turn head right";
  return "Smile wide";
}

export function translateFaceHint(hint: string, lang: Lang): string {
  if (lang !== "tl" || !hint) return hint;
  const h = hint.toLowerCase();
  if (h.includes("waiting for live camera")) {
    return "Naghihintay ng live na camera…";
  }
  if (h.includes("too dark") || h.includes("low light") || h.includes("dim")) {
    return "Madilim — pumunta sa mas maliwanag na lugar";
  }
  if (h.includes("glare") || h.includes("bright") || h.includes("backlight") || h.includes("overexposed")) {
    return "Masyadong maliwanag o masilaw — iwasan ang direktang ilaw sa likod";
  }
  if (h.includes("multiple faces") || h.includes("only one") || h.includes("badge holder")) {
    return "Maraming mukha ang nakita — isang tao lang dapat sa frame";
  }
  if (h.includes("screen") || h.includes("spoof") || h.includes("flat") || h.includes("moir") || h.includes("reflection")) {
    return "May natukoy na screen o flat na larawan — ipakita ang tunay mong mukha";
  }
  if (h.includes("move closer") || h.includes("too far") || h.includes("step closer") || h.includes("fills the oval")) {
    return "Lumapit nang kaunti para mapuno ng mukha ang bilog";
  }
  if (h.includes("move back") || h.includes("step back") || h.includes("too close")) {
    return "Umatras nang kaunti sa camera";
  }
  if (h.includes("center") || h.includes("inside the oval")) {
    if (h.includes("visible inside")) {
      return "Panatilihing nakikita ang mukha sa loob ng bilog";
    }
    if (h.includes("same live face")) {
      return "Panatilihing nakatigil ang parehong mukha sa loob ng bilog";
    }
    return "Igitna ang mukha sa loob ng bilog";
  }
  if (h.includes("upright") || h.includes("level")) {
    return "Panatilihing tuwid at pantay ang ulo";
  }
  if (h.includes("look straight")) {
    return "Tumingin nang diretso sa camera";
  }
  if (h.includes("hold steady")) {
    return "Huwag muna gumalaw at tumingin nang diretso…";
  }
  if (h.includes("face aligned")) {
    return "Maayos ang posisyon ng mukha";
  }
  if (h.includes("invalid biometric")) {
    return "Hindi wastong biometric data";
  }
  if (h.includes("same live face")) {
    return "Panatilihing nakatigil ang parehong mukha sa loob ng bilog";
  }
  if (h.includes("waiting for live movement")) {
    return "Naghihintay ng natural na galaw…";
  }
  if (h.includes("face lost")) {
    return "Nawala ang mukha — tumingin diretso sa bilog para ulitin";
  }
  if (h.includes("no face") || h.includes("detect")) {
    return "Walang mukhang nakita — itapat sa camera";
  }
  if (h.includes("timed out")) {
    return "Nag-time out ang liveness check — pakisubukan ulit";
  }
  if (h.includes("static image")) {
    return "Parang nakatigil na larawan — gumalaw nang natural";
  }
  if (h.includes("unavailable")) {
    return "Hindi magamit ang biometric model.";
  }
  const stepMatch = /^step\s+(\d+)\/(\d+):\s*(.+)$/i.exec(hint.trim());
  if (stepMatch) {
    const [, a, b, rest] = stepMatch;
    const rl = rest.toLowerCase();
    const restTl = rl.includes("left")
      ? "Dahan-dahang lumingon sa kaliwa"
      : rl.includes("right")
        ? "Dahan-dahang lumingon sa kanan"
        : rl.includes("smile")
          ? "Ngumiti nang malapad"
          : rest;
    return `Hakbang ${a}/${b}: ${restTl}`;
  }
  const lockMatch = /^biometric lock\s+(\d+)\/(\d+)\s*\(([^)]+)\)/i.exec(hint.trim());
  if (lockMatch) {
    return `Pinagtitibay ang Face ID ${lockMatch[1]}/${lockMatch[2]} (${lockMatch[3]})…`;
  }
  const enrollMatch = /^finalizing 3d face id enrollment\s*\((\d+)\/(\d+)\)/i.exec(hint.trim());
  if (enrollMatch) {
    return `Tinatapos ang pag-enroll ng 3D Face ID (${enrollMatch[1]}/${enrollMatch[2]})…`;
  }
  const mismatchMatch = /^access denied\s*—\s*face does not match\s+(.+?)'s biometric profile\s*\(([^)]+)\)/i.exec(hint.trim());
  if (mismatchMatch) {
    return `Tinanggihan — hindi tugma ang mukha sa Face ID ni ${mismatchMatch[1]} (${mismatchMatch[2]}).`;
  }
  const shortMismatch = /^access denied\s*—\s*face mismatch\s*\(([^)]+)\)/i.exec(hint.trim());
  if (shortMismatch) {
    return `Tinanggihan — hindi tugma ang mukha (${shortMismatch[1]}).`;
  }
  return hint;
}

export function translateLiveStatus(label: string, lang: Lang): string {
  if (lang !== "tl" || !label) return label;
  if (label === "Not in yet" || label === "Not in") return "Hindi pa pumasok";
  if (label === "On leave") return "Naka-leave";
  if (label === "Absent") return "Liban";
  if (label === "On time") return "Nasa oras";
  if (label === "Late") return "Huli / Late";
  const otMatch = /^OT since (.+)$/.exec(label);
  if (otMatch) return `Naka-OT mula ${otMatch[1]}`;
  const outMatch = /^Out (.+)$/.exec(label);
  if (outMatch) return `Lumabas ${outMatch[1]}`;
  const inMatch = /^In (.+)$/.exec(label);
  if (inMatch) return `Pumasok ${inMatch[1]}`;
  return label;
}

export function translateBudgetAlert(alert: SiteBudgetAlert, lang: Lang): string {
  if (lang !== "tl") return alert.message;
  if (alert.severity === "over-budget") {
    if (alert.message.toLowerCase().includes("without an estimated budget")) {
      return `${alert.siteName}: may nakatalang gastos ngunit walang nakatakdang badyet`;
    }
    return `${alert.siteName} ay lampas na sa badyet (${alert.utilizationPct.toFixed(0)}% ang nagamit)`;
  }
  return `${alert.siteName} ay umabot na sa ${alert.utilizationPct.toFixed(0)}% ng tinatayang badyet`;
}

export function translateNoteTag(tag: NoteTag, lang: Lang): string {
  if (lang !== "tl") {
    return tag === "general" ? "General" : tag === "progress" ? "Progress" : tag === "safety" ? "Safety" : "Issue";
  }
  return tag === "general" ? "Pangkalahatan" : tag === "progress" ? "Progreso" : tag === "safety" ? "Kaligtasan" : "Isyu";
}

export function translateRequestKind(kind: CoreRequestKind, lang: Lang): string {
  if (lang !== "tl") {
    return kind === "leave" ? "Leave" : kind === "late" ? "Late" : "Absence";
  }
  return kind === "leave" ? "Leave" : kind === "late" ? "Huli / Late" : "Pagliban";
}

const REQUEST_CAT_TL: Record<string, string> = {
  Vacation: "Bakasyon",
  Sick: "May sakit",
  Emergency: "Emerhensiya",
  Personal: "Personal",
  Bereavement: "Pagluluksa",
  Traffic: "Trapiko",
  "Public transport": "Pampublikong sasakyan",
  Medical: "Medikal",
  "Family matter": "Usaping pampamilya",
  Weather: "Panahon",
  Other: "Iba pa",
  Illness: "Sakit",
  "Family emergency": "Emerhensiya sa pamilya",
  "School requirement": "Kinakailangan sa paaralan",
  "Excused absences": "Pinahihintulutang pagliban",
};

export function translateRequestCategory(cat: string, lang: Lang): string {
  if (lang !== "tl") return cat;
  return REQUEST_CAT_TL[cat] ?? cat;
}

const BOM_CAT_TL: Record<string, string> = {
  Structural: "Estruktural",
  "Masonry & Concrete": "Kantero at Konkreto",
  "Steel & Rebar": "Bakal at Rebar",
  "Carpentry & Formworks": "Karpinterya at Formworks",
  Electrical: "Elektrikal",
  Plumbing: "Tubero / Plumbing",
  "Finishing & Paint": "Pagtatapos at Pintura",
  "Hardware & Fasteners": "Hardware at Pako/Tornilyo",
  "Equipment & Rentals": "Kagamitan at Renta",
  General: "Pangkalahatan",
};

export function translateBomCategory(cat: string, lang: Lang): string {
  if (lang !== "tl") return cat;
  return BOM_CAT_TL[cat] ?? cat;
}

export function translateCoreRole(role: CoreRole, lang: Lang, short = false): string {
  if (lang !== "tl") {
    if (role === "executive") return short ? "Executive" : "Executive Official";
    if (role === "full-time") return short ? "Full-time" : "Full-time Employee";
    if (role === "part-time") return short ? "Part-time" : "Part-time Employee";
    return short ? "OJT" : "OJT Trainee";
  }
  if (role === "executive") return short ? "Ehekutibo" : "Opisyal na Ehekutibo";
  if (role === "full-time") return short ? "Full-time" : "Full-time na Empleyado";
  if (role === "part-time") return short ? "Part-time" : "Part-time na Empleyado";
  return short ? "OJT" : "OJT Trainee";
}

const WORKER_ROLE_TL: Record<string, string> = {
  Mason: "Kantero",
  Carpenter: "Karpintero",
  Electrician: "Elektrisyan",
  Plumber: "Tubero",
  Painter: "Pintor",
  "Heavy Equipment Operator": "Operator ng Mabigat na Kagamitan",
  Laborer: "Piyon / Laborer",
};

export function translateWorkerRole(role: string, lang: Lang): string {
  if (lang !== "tl") return role;
  return WORKER_ROLE_TL[role] ?? role;
}

export function translateOcrStatus(status: string, lang: Lang): string {
  if (lang !== "tl" || !status) return status;
  if (status.includes("Enhancing receipt")) return "Pinapalinaw ang larawan ng resibo…";
  if (status.includes("Loading OCR engine")) return "Nilo-load ang OCR scanner…";
  if (status.includes("Preparing OCR model")) return "Inihahanda ang OCR model…";
  if (status.includes("Reading receipt text")) return "Binabasa ang teksto ng resibo…";
  if (status.includes("Matching items")) return "Itinutugma ang mga item sa BOM…";
  return status;
}
