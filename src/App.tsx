import { useState } from "react";
import { ArrowRight, Building2, HardHat, KeyRound, QrCode, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import { CeoShell } from "./CeoShell";
import { CoreClockFlow } from "./core/CoreClockFlow";
import { WorkerApp } from "./core/WorkerApp";
import { InstallAppButton } from "./InstallPrompt";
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
      <StoreProvider>
        <AppRouter />
      </StoreProvider>
    </ThemeProvider>
  );
}

export default App;

function AppRouter() {
  const { loading, error, settings, session, refresh } = useStore();

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center bg-bg px-4 text-center text-fg">
        <div>
          <Logo size={54} className="mx-auto animate-pulse" />
          <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.18em] text-muted">Loading workspace…</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="grid min-h-screen place-items-center bg-bg px-4 text-center text-fg">
        <div className="max-w-sm rounded-[26px] bg-surface p-6 ring-1 ring-line">
          <ShieldAlert size={28} className="mx-auto text-clay-ink" />
          <p className="mt-3 text-[16px] font-semibold">Workspace Unavailable</p>
          <p className="mt-1 text-[13px] text-muted">{error}</p>
          <PrimaryButton tone="gold" className="mt-4" onClick={() => void refresh()}>
            Retry connection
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
      setPinErr(err instanceof Error ? err.message : "Invalid administrator passcode");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-bg text-fg">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <Logo size={42} />
          <div>
            <p className="text-[16px] font-bold leading-tight tracking-tight">{settings.appName}</p>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">{settings.companyName}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <InstallAppButton compact />
          <ThemeToggle />
          <button
            type="button"
            onClick={() => {
              setPin("");
              setPinErr("");
              setAdminOpen(true);
            }}
            className="flex items-center gap-1.5 rounded-full bg-hero px-4 py-2 text-[12px] font-semibold text-on-hero shadow-sm transition hover:brightness-110"
          >
            <KeyRound size={14} className="text-gold" /> Admin Sign In
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-4 pb-12 pt-4 sm:px-6">
        <div className="mb-7 max-w-2xl">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-gold-ink">
            Unified Workforce Portal · Single Backend
          </p>
          <h1 className="mt-2 text-[34px] font-semibold leading-[1.08] tracking-tight sm:text-[46px]">
            Choose your workspace
          </h1>
          <p className="mt-2.5 text-[15px] text-muted">
            Select <strong className="text-fg">ARC-CORE</strong> for office &amp; OJT attendance, or{" "}
            <strong className="text-fg">ARC-VISION</strong> for field site check-ins, overtime and payroll. Executives only sign in once via{" "}
            <strong className="text-fg">Admin Sign In</strong>.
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
                <span className="font-mono text-[11px] text-muted">Office · Part-time · OJT</span>
              </div>
              <h2 className="mt-5 text-[24px] font-semibold tracking-tight">Office &amp; OJT Attendance</h2>
              <p className="mt-2 text-[14px] leading-relaxed text-muted">
                Scan your QR ID badge and verify 3D Live Face ID to clock in, clock out, log OJT hours &amp; daily journals, or file leave requests.
              </p>
              <div className="mt-5 flex flex-wrap gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 rounded-full bg-fg/[0.05] px-2.5 py-1 text-fg/80">
                  <QrCode size={12} className="text-gold-ink" /> QR Badge Clock-In
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-fg/[0.05] px-2.5 py-1 text-fg/80">
                  <ShieldCheck size={12} className="text-gold-ink" /> 3D Liveness Face ID
                </span>
              </div>
            </div>

            <div className="mt-7 pt-2">
              <PrimaryButton tone="gold" onClick={() => setCoreClockOpen(true)}>
                Open ARC-CORE Portal <ArrowRight size={17} />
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
                  Field Sites · OT · Payroll
                </span>
              </div>
              <h2 className="mt-5 text-[24px] font-semibold tracking-tight">Field Sites, Crew &amp; Payroll</h2>
              <p className="mt-2 text-[14px] leading-relaxed text-on-hero/75">
                Site Managers sign in with Supervisor ID, passcode, 3D Face ID and live site photo to clock crew in/out, manage overtime and file cash advances.
              </p>
              <div className="mt-5 flex flex-wrap gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 rounded-full bg-on-hero/[0.08] px-2.5 py-1 text-on-hero/85">
                  <Users size={12} className="text-gold" /> Crew Attendance &amp; OT
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-on-hero/[0.08] px-2.5 py-1 text-on-hero/85">
                  <ShieldCheck size={12} className="text-gold" /> Saturday Payroll &amp; Loans
                </span>
              </div>
            </div>

            <div className="mt-7 pt-2">
              <PrimaryButton tone="gold" onClick={() => setSupSignInOpen(true)}>
                Open ARC-VISION Site Manager <ArrowRight size={17} />
              </PrimaryButton>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-line py-4 text-center text-[11px] text-muted">
        {settings.companyName} · Powered by {settings.appName} ({settings.stationCode}) · Single database across ARC-CORE &amp; ARC-VISION
      </footer>

      {coreClockOpen && <CoreClockFlow initialMode="auto" onClose={() => setCoreClockOpen(false)} />}
      {supSignInOpen && <SupervisorSignIn onClose={() => setSupSignInOpen(false)} />}

      {adminOpen && (
        <Sheet title="Unified Executive Sign-In" onClose={() => setAdminOpen(false)} maxWidth="sm:max-w-md">
          <form onSubmit={signInCeo} className="space-y-4">
            <p className="text-[13px] text-muted">
              Sign in once with your administrator passcode to switch seamlessly between <strong>All</strong>, <strong>ARC-CORE</strong>, and{" "}
              <strong>ARC-VISION</strong>.
            </p>
            <label className="block">
              <span className="mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-fg/65">Administrator Passcode</span>
              <input
                autoFocus
                type="password"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Enter passcode"
                className={cx(inputCls)}
              />
            </label>
            {pinErr && (
              <p className="flex items-center gap-1.5 rounded-2xl bg-clay/15 px-3.5 py-2.5 text-[12px] font-medium text-clay-ink">
                <ShieldAlert size={14} /> {pinErr}
              </p>
            )}
            <PrimaryButton type="submit" tone="gold" disabled={busy || pin.length < 4}>
              {busy ? "Signing in…" : "Enter Command Center"}
            </PrimaryButton>
          </form>
        </Sheet>
      )}
    </div>
  );
}
