import { useState } from "react";
import { ArrowRight, Building2, HardHat, KeyRound, QrCode, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import { CeoShell } from "./CeoShell";
import { CoreClockFlow } from "./core/CoreClockFlow";
import { WorkerApp } from "./core/WorkerApp";
import { InstallAppButton } from "./InstallPrompt";
import { LanguageProvider, LanguageSelect, useLang } from "./i18n";
import { Logo } from "./Logo";
import { Onboarding } from "./Onboarding";
import { StoreProvider, useStore } from "./store";
import { ThemeProvider, ThemeToggle } from "./theme";
import { cx, inputCls, PrimaryButton, Sheet } from "./ui";
import { SupervisorApp } from "./vision/SupervisorApp";
import { SupervisorSignIn } from "./vision/VisionClockFlow";

export function App() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <StoreProvider>
          <AppRouter />
        </StoreProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}

export default App;

function AppRouter() {
  const { loading, error, settings, session, refresh } = useStore();
  const { t } = useLang();

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center bg-bg px-4 text-center text-fg">
        <div>
          <Logo size={54} className="mx-auto animate-pulse" />
          <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.18em] text-muted">
            {t("Loading workspace…", "Nilo-load ang workspace…")}
          </p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="grid min-h-screen place-items-center bg-bg px-4 text-center text-fg">
        <div className="max-w-sm rounded-[26px] bg-surface p-6 ring-1 ring-line">
          <ShieldAlert size={28} className="mx-auto text-clay-ink" />
          <p className="mt-3 text-[16px] font-semibold">{t("Workspace Unavailable", "Hindi Magamit ang Workspace")}</p>
          <p className="mt-1 text-[13px] text-muted">{error}</p>
          <PrimaryButton tone="gold" className="mt-4" onClick={() => void refresh()}>
            {t("Retry connection", "Subukan ulit")}
          </PrimaryButton>
        </div>
      </div>
    );
  }

  if (!settings.initialized) return <Onboarding />;
  if (session?.kind === "ceo") return <CeoShell />;
  if (session?.kind === "core-worker") return <WorkerApp />;
  if (session?.kind === "vision-supervisor") return <SupervisorApp />;

  return <Welcome />;
}

function Welcome() {
  const { settings, call } = useStore();
  const { t } = useLang();
  const [coreClockOpen, setCoreClockOpen] = useState(false);
  const [supSignInOpen, setSupSignInOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [pinErr, setPinErr] = useState("");

  const signInCeo = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setPinErr("");
    try {
      await call("/api/auth/ceo-login", "POST", { pin });
      setAdminOpen(false);
    } catch (err) {
      setPinErr(err instanceof Error ? err.message : t("Invalid administrator passcode", "Maling administrator passcode"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-y-auto overflow-x-hidden bg-bg text-fg">
      <header className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 px-3.5 py-3.5 sm:flex-nowrap sm:px-6 sm:py-4">
        <div className="flex min-w-0 shrink-0 items-center gap-2 sm:gap-3">
          <Logo size={32} className="sm:h-[42px] sm:w-[42px]" />
          <div>
            <p className="whitespace-nowrap text-[15px] font-bold leading-tight tracking-tight sm:text-[16px]">{settings.appName}</p>
            <p className="whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.14em] text-muted">{settings.companyName}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <InstallAppButton compact className="sm:h-10" />
          <span className="inline-flex sm:hidden">
            <LanguageSelect compact />
          </span>
          <span className="hidden sm:inline-flex">
            <LanguageSelect />
          </span>
          <ThemeToggle className="sm:h-10 sm:w-10" />
          <button
            type="button"
            onClick={() => {
              setPin("");
              setPinErr("");
              setAdminOpen(true);
            }}
            className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-hero px-2.5 text-[12.5px] font-semibold text-on-hero shadow-sm transition hover:brightness-110 sm:h-10 sm:px-4 sm:text-[13px]"
          >
            <KeyRound size={14} className="shrink-0 text-gold sm:h-[15px] sm:w-[15px]" />
            <span className="sm:hidden">Admin</span>
            <span className="hidden sm:inline">{t("Admin Sign In", "Mag-sign In (Admin)")}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-4 pb-12 pt-4 sm:px-6">
        <div className="mb-7 max-w-2xl">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-gold-ink">
            {t("Unified Workforce Portal · Single Backend", "Pinagsamang Portal ng Tauhan · Isang Backend")}
          </p>
          <h1 className="mt-2 text-[34px] font-semibold leading-[1.08] tracking-tight sm:text-[46px]">
            {t("Choose your workspace", "Piliin ang iyong workspace")}
          </h1>
          <p className="mt-2.5 text-[15px] text-muted">
            {t("Select", "Piliin ang")} <strong className="text-fg">ARC-CORE</strong>{" "}
            {t("for office & OJT attendance, or", "para sa office at OJT attendance, o")}{" "}
            <strong className="text-fg">ARC-VISION</strong>{" "}
            {t("for field site check-ins, overtime and payroll. Executives only sign in once via", "para sa site check-in, overtime, at payroll. Isang beses lang magsa-sign in ang executive gamit ang")}{" "}
            <strong className="text-fg">{t("Admin Sign In", "Mag-sign In (Admin)")}</strong>.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {/* ARC-CORE Launch Card */}
          <div className="group flex flex-col justify-between rounded-[30px] bg-surface p-6 shadow-sm ring-1 ring-line transition hover:ring-gold/70 sm:p-7">
            <div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-hero px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-gold">
                  <Building2 size={12} /> ARC-CORE
                </span>
                <span className="font-mono text-[11px] text-muted">{t("Office · Part-time · OJT", "Opisina · Part-time · OJT")}</span>
              </div>
              <h2 className="mt-5 text-[24px] font-semibold tracking-tight">{t("Office & OJT Attendance", "Attendance sa Opisina at OJT")}</h2>
              <p className="mt-2 text-[14px] leading-relaxed text-muted">
                {t(
                  "Scan your QR ID badge and verify 3D Live Face ID to clock in, clock out, log OJT hours & daily journals, or file leave requests.",
                  "I-scan ang iyong QR ID badge at i-verify ang 3D Live Face ID para mag-time in, time out, mag-log ng OJT hours at journal, o mag-file ng leave.",
                )}
              </p>
              <div className="mt-5 flex flex-wrap gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 rounded-full bg-fg/[0.05] px-2.5 py-1 text-fg/80">
                  <QrCode size={12} className="text-gold-ink" /> {t("QR Badge Clock-In", "QR Badge Time-In")}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-fg/[0.05] px-2.5 py-1 text-fg/80">
                  <ShieldCheck size={12} className="text-gold-ink" /> {t("3D Liveness Face ID", "3D Liveness Face ID")}
                </span>
              </div>
            </div>

            <div className="mt-7 pt-2">
              <PrimaryButton tone="gold" onClick={() => setCoreClockOpen(true)}>
                {t("Open ARC-CORE Portal", "Buksan ang ARC-CORE Portal")} <ArrowRight size={17} />
              </PrimaryButton>
            </div>
          </div>

          {/* ARC-VISION Launch Card */}
          <div className="group flex flex-col justify-between rounded-[30px] bg-hero p-6 text-on-hero shadow-sm ring-1 ring-white/10 transition hover:ring-gold/70 sm:p-7">
            <div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-gold px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-on-accent">
                  <HardHat size={12} /> ARC-VISION
                </span>
                <span className="font-mono text-[11px] text-on-hero/65">
                  {t("Field Sites · OT · Payroll", "Mga Site · OT · Payroll")}
                </span>
              </div>
              <h2 className="mt-5 text-[24px] font-semibold tracking-tight">{t("Field Sites, Crew & Payroll", "Mga Site, Tauhan at Payroll")}</h2>
              <p className="mt-2 text-[14px] leading-relaxed text-on-hero/75">
                {t(
                  "Site Managers sign in with Supervisor ID, passcode, 3D Face ID and live site photo to clock crew in/out, manage overtime and file cash advances.",
                  "Mag-sign in ang Site Manager gamit ang Supervisor ID, passcode, 3D Face ID, at larawan ng site para mag-time in/out ng crew, mag-manage ng overtime, at mag-file ng cash advance.",
                )}
              </p>
              <div className="mt-5 flex flex-wrap gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 rounded-full bg-on-hero/[0.08] px-2.5 py-1 text-on-hero/85">
                  <Users size={12} className="text-gold" /> {t("Crew Attendance & OT", "Attendance at OT ng Crew")}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-on-hero/[0.08] px-2.5 py-1 text-on-hero/85">
                  <ShieldCheck size={12} className="text-gold" /> {t("Saturday Payroll & Loans", "Sabado Payroll at Loans")}
                </span>
              </div>
            </div>

            <div className="mt-7 pt-2">
              <PrimaryButton tone="gold" onClick={() => setSupSignInOpen(true)}>
                {t("Open ARC-VISION Site Manager", "Buksan ang ARC-VISION Site Manager")} <ArrowRight size={17} />
              </PrimaryButton>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-line py-4 text-center text-[11px] text-muted">
        {settings.companyName} · {t("Powered by", "Pinapatakbo ng")} {settings.appName} ({settings.stationCode}) ·{" "}
        {t("Single database across ARC-CORE & ARC-VISION", "Isang database para sa ARC-CORE at ARC-VISION")}
      </footer>

      {coreClockOpen && <CoreClockFlow initialMode="auto" onClose={() => setCoreClockOpen(false)} />}
      {supSignInOpen && <SupervisorSignIn onClose={() => setSupSignInOpen(false)} />}

      {adminOpen && (
        <Sheet title={t("Unified Executive Sign-In", "Executive Sign-In")} onClose={() => setAdminOpen(false)} maxWidth="sm:max-w-md">
          <form onSubmit={signInCeo} className="space-y-4">
            <p className="text-[13px] text-muted">
              {t("Sign in once with your administrator passcode to switch seamlessly between", "Mag-sign in nang isang beses gamit ang administrator passcode para lumipat sa pagitan ng")}{" "}
              <strong>{t("All", "Lahat")}</strong>, <strong>ARC-CORE</strong>, {t("and", "at")}{" "}
              <strong>ARC-VISION</strong>.
            </p>
            <label className="block">
              <span className="mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-fg/65">
                {t("Administrator Passcode", "Passcode ng Administrator")}
              </span>
              <input
                autoFocus
                type="password"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder={t("Enter passcode", "Ilagay ang passcode")}
                className={cx(inputCls)}
              />
            </label>
            {pinErr && (
              <p className="flex items-center gap-1.5 rounded-2xl bg-clay/15 px-3.5 py-2.5 text-[12px] font-medium text-clay-ink">
                <ShieldAlert size={14} /> {pinErr}
              </p>
            )}
            <PrimaryButton type="submit" tone="gold" disabled={busy || pin.length < 4}>
              {busy ? t("Signing in…", "Nagsa-sign in…") : t("Enter Command Center", "Pumasok sa Command Center")}
            </PrimaryButton>
          </form>
        </Sheet>
      )}
    </div>
  );
}
