import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Languages } from "lucide-react";
import type { LivenessAction } from "../shared/biometrics";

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
  if (h.includes("too dark") || h.includes("low light") || h.includes("dim")) {
    return "Madilim — pumunta sa mas maliwanag na lugar";
  }
  if (h.includes("glare") || h.includes("bright") || h.includes("backlight") || h.includes("overexposed")) {
    return "Masyadong maliwanag o masilaw — iwasan ang direktang ilaw sa likod";
  }
  if (h.includes("multiple faces") || h.includes("only one")) {
    return "Maraming mukha ang nakita — isang tao lang dapat sa frame";
  }
  if (h.includes("screen") || h.includes("spoof") || h.includes("flat") || h.includes("moir")) {
    return "May natukoy na screen o flat na larawan — ipakita ang tunay mong mukha";
  }
  if (h.includes("move closer") || h.includes("too far") || h.includes("step closer")) {
    return "Lumapit nang kaunti sa camera";
  }
  if (h.includes("move back") || h.includes("step back") || h.includes("too close")) {
    return "Umatras nang kaunti sa camera";
  }
  if (h.includes("center") || h.includes("inside the oval")) {
    return "Igitna ang mukha sa loob ng bilog";
  }
  if (h.includes("look straight")) {
    return "Tumingin nang diretso sa camera";
  }
  if (h.includes("hold steady")) {
    return "Huwag muna gumalaw at tumingin nang diretso…";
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
  return hint;
}
