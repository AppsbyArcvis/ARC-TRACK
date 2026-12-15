import { useRef, useState } from "react";
import { ArrowRight, Building2, Check, KeyRound, ScanFace, ShieldCheck, Upload } from "lucide-react";
import { FaceEnrollModal } from "./FaceEnrollModal";
import { Logo } from "./Logo";
import { InstallAppButton } from "./InstallPrompt";
import { ThemeToggle } from "./theme";
import { useStore } from "./store";
import { cx, ErrorNote, Field, inputCls, PrimaryButton, ToggleRow } from "./ui";

export function Onboarding() {
  const { settings, call, importBackupJson } = useStore();
  const [f, setF] = useState({
    appName: settings.appName || "ARC-TRACK",
    companyName: settings.companyName || "Arcvis",
    stationCode: settings.stationCode || "ARC-HQ-01",
    officeAddress: settings.officeAddress || "Arcvis Operations HQ",
    emailDomain: settings.emailDomain || "arcvis.com",
    graceMinutes: settings.graceMinutes ?? 10,
    ojtRequiredHours: settings.ojtRequiredHours ?? 600,
    currency: settings.currency || "₱",
    workDaysPerWeek: settings.workDaysPerWeek ?? 6,
    cashAdvanceWednesdayOnly: settings.cashAdvanceWednesdayOnly ?? true,
    ceoName: "",
    ceoPosition: "Chief Executive Officer",
    ceoDepartment: "Executive Office",
    ceoEmployeeNo: "ARC-0001",
    ceoEmail: "",
    ceoPhone: "",
    ceoPin: "",
    confirmPin: "",
    loadCoreSample: true,
    loadVisionSample: true,
  });

  const [ceoFace, setCeoFace] = useState<{ descriptor: number[] | null; descriptors: number[][] | null; photo: string } | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.ceoName.trim().length < 2) return setError("Enter the administrator or CEO name.");
    if (f.ceoPin.length < 4) return setError("Administrator passcode must be at least 4 characters.");
    if (f.ceoPin !== f.confirmPin) return setError("Passcodes do not match.");

    setBusy(true);
    setError("");
    try {
      await call("/api/setup", "POST", {
        ...f,
        ceoFaceDescriptor: ceoFace?.descriptor ?? undefined,
        ceoFaceDescriptors: ceoFace?.descriptors ?? undefined,
        ceoAvatarPhoto: ceoFace?.photo || undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not initialize workspace");
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <Logo size={42} />
          <div>
            <p className="text-[16px] font-bold tracking-tight">ARC-TRACK</p>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">First-Run Setup · CORE + VISION</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <InstallAppButton compact />
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 pb-16 pt-2 sm:px-6">
        <div className="mb-6 rounded-[28px] bg-hero p-6 text-on-hero shadow-sm sm:p-7">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-gold">Unified Arcvis Platform</p>
          <h1 className="mt-1.5 text-[28px] font-semibold leading-tight tracking-tight sm:text-[34px]">
            Initialize your organization once
          </h1>
          <p className="mt-2 max-w-2xl text-[14px] text-on-hero/75">
            Set up your single administrator account and shared database for both{" "}
            <strong className="text-on-hero">ARC-CORE</strong> (office &amp; OJT) and{" "}
            <strong className="text-on-hero">ARC-VISION</strong> (field sites, overtime, advances &amp; Saturday payroll).
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-full bg-on-hero/12 px-4 py-2 text-[12px] font-medium text-on-hero hover:bg-on-hero/20"
            >
              <Upload size={14} /> Restore existing backup (.json)
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                setBusy(true);
                setError("");
                try {
                  await importBackupJson(await file.text(), "replace");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Could not import backup");
                  setBusy(false);
                }
              }}
            />
          </div>
        </div>

        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            {/* Organization */}
            <section className="space-y-3.5 rounded-[24px] bg-surface p-5 ring-1 ring-line">
              <h2 className="flex items-center gap-2 text-[16px] font-semibold">
                <Building2 size={17} className="text-gold-ink" /> Organization &amp; Policies
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Platform name">
                  <input value={f.appName} onChange={(e) => set("appName", e.target.value)} className={inputCls} />
                </Field>
                <Field label="Company name">
                  <input value={f.companyName} onChange={(e) => set("companyName", e.target.value)} className={inputCls} />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Station code">
                  <input value={f.stationCode} onChange={(e) => set("stationCode", e.target.value.toUpperCase())} className={cx(inputCls, "font-mono")} />
                </Field>
                <Field label="Email domain (CORE)">
                  <input value={f.emailDomain} onChange={(e) => set("emailDomain", e.target.value)} className={inputCls} />
                </Field>
              </div>
              <Field label="Headquarters / Office address">
                <input value={f.officeAddress} onChange={(e) => set("officeAddress", e.target.value)} className={inputCls} />
              </Field>
              <div className="grid grid-cols-3 gap-2.5">
                <Field label="Grace (min)">
                  <input type="number" min={0} max={60} value={f.graceMinutes} onChange={(e) => set("graceMinutes", Number(e.target.value) || 0)} className={cx(inputCls, "font-mono")} />
                </Field>
                <Field label="OJT hours">
                  <input type="number" min={1} value={f.ojtRequiredHours} onChange={(e) => set("ojtRequiredHours", Number(e.target.value) || 600)} className={cx(inputCls, "font-mono")} />
                </Field>
                <Field label="Currency">
                  <input value={f.currency} onChange={(e) => set("currency", e.target.value || "₱")} className={cx(inputCls, "font-mono")} />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Work days / wk (VISION)">
                  <input type="number" min={1} max={7} value={f.workDaysPerWeek} onChange={(e) => set("workDaysPerWeek", Math.max(1, Math.min(7, Number(e.target.value) || 6)))} className={cx(inputCls, "font-mono")} />
                </Field>
                <div className="flex items-end pb-1">
                  <label className="flex w-full cursor-pointer items-center justify-between rounded-2xl bg-fg/[0.04] px-3 py-2.5 text-[12px] font-medium">
                    <span>Wed CA cutoff</span>
                    <input type="checkbox" checked={f.cashAdvanceWednesdayOnly} onChange={(e) => set("cashAdvanceWednesdayOnly", e.target.checked)} className="h-4 w-4 accent-[var(--gold)]" />
                  </label>
                </div>
              </div>
            </section>

            {/* Executive Account */}
            <section className="space-y-3.5 rounded-[24px] bg-surface p-5 ring-1 ring-line">
              <h2 className="flex items-center gap-2 text-[16px] font-semibold">
                <KeyRound size={17} className="text-gold-ink" /> Single Executive Sign-On
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Executive full name">
                  <input required value={f.ceoName} onChange={(e) => set("ceoName", e.target.value)} placeholder="e.g. Elena Reyes" className={inputCls} />
                </Field>
                <Field label="Executive ID">
                  <input value={f.ceoEmployeeNo} onChange={(e) => set("ceoEmployeeNo", e.target.value.toUpperCase())} className={cx(inputCls, "font-mono")} />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Title">
                  <input value={f.ceoPosition} onChange={(e) => set("ceoPosition", e.target.value)} className={inputCls} />
                </Field>
                <Field label="Phone">
                  <input value={f.ceoPhone} onChange={(e) => set("ceoPhone", e.target.value)} placeholder="+63 917 000 0000" className={inputCls} />
                </Field>
              </div>
              <Field label="Executive email (optional)">
                <input value={f.ceoEmail} onChange={(e) => set("ceoEmail", e.target.value)} placeholder={`ceo@${f.emailDomain}`} className={inputCls} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Admin passcode (min 4)">
                  <input required type="password" value={f.ceoPin} onChange={(e) => set("ceoPin", e.target.value)} placeholder="••••" className={inputCls} />
                </Field>
                <Field label="Confirm passcode">
                  <input required type="password" value={f.confirmPin} onChange={(e) => set("confirmPin", e.target.value)} placeholder="••••" className={inputCls} />
                </Field>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-2xl bg-fg/[0.04] p-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface ring-1 ring-line">
                    {ceoFace?.descriptor ? <ShieldCheck size={16} className="text-gold-ink" /> : <ScanFace size={16} />}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium">
                      {ceoFace?.descriptor ? `Executive 3D Face ID ready (${ceoFace.descriptors?.length ?? 1} samples)` : "Executive 3D Face ID (optional)"}
                    </p>
                    <p className="text-[11px] text-muted">Used if CEO clocks office shifts in CORE</p>
                  </div>
                </div>
                <button type="button" onClick={() => setEnrolling(true)} className="shrink-0 rounded-full bg-hero px-3 py-1.5 text-[12px] font-medium text-on-hero">
                  {ceoFace?.descriptor ? "Re-enroll" : "Enroll"}
                </button>
              </div>
            </section>
          </div>

          <section className="space-y-3 rounded-[24px] bg-surface p-5 ring-1 ring-line">
            <h2 className="text-[15px] font-semibold">Starter Workforces (Separate Rosters)</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <ToggleRow
                title="Load sample ARC-CORE office & OJT roster"
                subtitle="11 office employees & OJT trainees + recent shifts, journals and requests"
                checked={f.loadCoreSample}
                onChange={(v) => set("loadCoreSample", v)}
              />
              <ToggleRow
                title="Load sample ARC-VISION sites & field crew"
                subtitle="2 project sites, 2 supervisors, 12 crew workers, overtime & advances"
                checked={f.loadVisionSample}
                onChange={(v) => set("loadVisionSample", v)}
              />
            </div>
          </section>

          <ErrorNote>{error}</ErrorNote>

          <PrimaryButton type="submit" tone="gold" disabled={busy}>
            {busy ? "Creating workspace…" : "Create unified workspace"} <ArrowRight size={17} />
          </PrimaryButton>
          <p className="text-center text-[11px] text-muted">
            <Check size={11} className="mr-1 inline text-gold-ink" /> One database, one CEO passcode — full CORE and VISION separation.
          </p>
        </form>
      </main>

      {enrolling && (
        <FaceEnrollModal
          personName={f.ceoName || "Executive"}
          hasExisting={Boolean(ceoFace?.descriptor)}
          canReset
          allowPhotoUpload
          onSave={({ descriptor, descriptors, photo }) => setCeoFace({ descriptor, descriptors: descriptors ?? null, photo: photo ?? "" })}
          onClose={() => setEnrolling(false)}
        />
      )}
    </div>
  );
}
