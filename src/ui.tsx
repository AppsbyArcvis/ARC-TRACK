import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { ImageOff, LogOut, X } from "lucide-react";
import {
  ROLE_META,
  type ApprovalStatus,
  type CoreAttendanceStatus,
  type CoreRequestStatus,
  type CoreRole,
  type OvertimePhase,
  type VisionAttendanceStatus,
  type VisionPersonKind,
} from "./data";
import { InstallAppButton } from "./InstallPrompt";
import { LanguageToggle, useLang } from "./i18n";
import { Logo } from "./Logo";
import { usePhotoState } from "./store";
import { ThemeToggle } from "./theme";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export const initials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

const KIND_TONE: Record<VisionPersonKind | "ceo", { bg: string; ink: string; label: string }> = {
  ceo: { bg: "var(--role-exec)", ink: "var(--on-hero)", label: "Executive" },
  supervisor: { bg: "var(--gold)", ink: "var(--on-accent)", label: "Site Manager" },
  worker: { bg: "var(--clay)", ink: "var(--on-hero)", label: "Crew" },
};

export function Avatar({
  name,
  role,
  kind,
  size = 40,
  photo,
}: {
  name: string;
  role?: CoreRole;
  kind?: VisionPersonKind | "ceo";
  size?: number;
  photo?: string;
}) {
  const bg = role ? ROLE_META[role].tone : kind ? KIND_TONE[kind].bg : "var(--gold)";
  const color = role ? ROLE_META[role].ink : kind ? KIND_TONE[kind].ink : "var(--on-accent)";
  return (
    <div
      className="relative grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold"
      style={{ width: size, height: size, background: bg, color, fontSize: size * 0.36 }}
    >
      {photo ? <img src={photo} alt="" className="h-full w-full object-cover" /> : initials(name)}
    </div>
  );
}

export function RoleTag({ role, dark }: { role: CoreRole; dark?: boolean }) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
        dark ? "bg-on-hero/10 text-on-hero/80" : "bg-fg/[0.06] text-fg/82",
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: ROLE_META[role].tone }} />
      {ROLE_META[role].short}
    </span>
  );
}

export function KindTag({ kind, label, dark }: { kind: VisionPersonKind | "ceo"; label?: string; dark?: boolean }) {
  const tone = KIND_TONE[kind];
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
        dark ? "bg-on-hero/10 text-on-hero/80" : "bg-fg/[0.06] text-fg/82",
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: tone.bg }} />
      {label ?? tone.label}
    </span>
  );
}

export const STATUS_STYLE: Record<CoreAttendanceStatus, { label: string; dot: string; chip: string }> = {
  "on-time": { label: "On time", dot: "bg-gold", chip: "bg-gold/25 text-gold-ink" },
  late: { label: "Late", dot: "bg-clay", chip: "bg-clay/20 text-clay-ink" },
  absent: { label: "Absent", dot: "bg-absent", chip: "bg-absent/15 text-absent-ink" },
  leave: { label: "On leave", dot: "bg-mauve", chip: "bg-mauve/25 text-mauve-ink" },
};

export const STATUS_HEX: Record<CoreAttendanceStatus, string> = {
  "on-time": "var(--gold)",
  late: "var(--clay)",
  absent: "var(--absent)",
  leave: "var(--mauve)",
};

export const STATUS_TEXT: Record<CoreAttendanceStatus, string> = {
  "on-time": "var(--on-accent)",
  late: "var(--on-accent)",
  absent: "var(--on-hero)",
  leave: "var(--on-accent)",
};

export function StatusChip({ status }: { status: CoreAttendanceStatus | VisionAttendanceStatus }) {
  const s = STATUS_STYLE[status];
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium", s.chip)}>
      <span className={cx("h-1.5 w-1.5 rounded-full", s.dot)} />
      {s.label}
    </span>
  );
}

const APPROVAL_STYLE: Record<ApprovalStatus | CoreRequestStatus, string> = {
  pending: "bg-clay/20 text-clay-ink",
  approved: "bg-gold/25 text-gold-ink",
  declined: "bg-absent/15 text-absent-ink",
};
export function ApprovalChip({ status }: { status: ApprovalStatus | CoreRequestStatus }) {
  return <span className={cx("rounded-full px-2 py-0.5 text-[11px] font-medium capitalize", APPROVAL_STYLE[status])}>{status}</span>;
}
export const RequestChip = ApprovalChip;

const PHASE_STYLE: Record<OvertimePhase, { label: string; cls: string }> = {
  pending: { label: "Awaiting approval", cls: "bg-clay/20 text-clay-ink" },
  declined: { label: "Declined", cls: "bg-absent/15 text-absent-ink" },
  scheduled: { label: "Approved · scheduled", cls: "bg-mauve/25 text-mauve-ink" },
  ready: { label: "Ready to start", cls: "bg-gold/25 text-gold-ink" },
  "in-progress": { label: "OT in progress", cls: "bg-clay text-on-hero" },
  completed: { label: "Completed", cls: "bg-gold/25 text-gold-ink" },
  missed: { label: "Not started", cls: "bg-fg/[0.07] text-muted" },
};
export function PhaseChip({ phase }: { phase: OvertimePhase }) {
  const p = PHASE_STYLE[phase];
  return <span className={cx("whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium", p.cls)}>{p.label}</span>;
}

export function Ring({
  value,
  size = 120,
  stroke = 10,
  track = "color-mix(in oklab, var(--fg) 9%, transparent)",
  color = "var(--gold)",
  label,
  children,
}: {
  value: number;
  size?: number;
  stroke?: number;
  track?: string;
  color?: string;
  label?: string;
  children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} style={{ stroke: track }} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v / 100)}
          style={{ stroke: color, transition: "stroke-dashoffset 700ms ease" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        {children ??
          (label ? (
            <div>
              <p className="font-mono text-[19px] font-semibold leading-none tracking-tight">{Math.round(v)}%</p>
              <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.12em] text-muted">{label}</p>
            </div>
          ) : null)}
      </div>
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  dark,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; badge?: number; icon?: ComponentType<{ size?: number }> }[];
  dark?: boolean;
  className?: string;
}) {
  return (
    <div className={cx("flex rounded-full p-1", dark ? "bg-on-hero/[0.08]" : "bg-fg/[0.06]", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx(
            "flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-medium transition",
            value === o.value ? (dark ? "bg-on-hero text-hero" : "bg-hero text-on-hero shadow-sm") : dark ? "text-on-hero/75" : "text-fg/75 hover:text-fg",
          )}
        >
          {o.icon ? <o.icon size={14} /> : null}
          {o.label}
          {o.badge ? (
            <span className={cx("rounded-full px-1.5 font-mono text-[10px]", value === o.value ? "bg-gold text-on-accent" : "bg-clay text-on-hero")}>
              {o.badge}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

/** Responsive bottom sheet on mobile, centered dialog card on sm+ screens. */
export function Sheet({
  title,
  onClose,
  children,
  footer,
  maxWidth = "sm:max-w-lg",
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  maxWidth?: string;
}) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end sm:items-center sm:justify-center sm:p-4">
      <button type="button" aria-label="Close" className="anim-fade fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className={cx("anim-sheet relative z-10 flex max-h-[90dvh] w-full flex-col rounded-t-[28px] bg-bg ring-1 ring-line sm:rounded-[28px] sm:shadow-2xl", maxWidth)}>
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-fg/15 sm:hidden" />
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-3.5 sm:pt-5">
          <h3 className="text-[17px] font-semibold tracking-tight">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-fg/[0.06] hover:bg-fg/10">
            <X size={16} />
          </button>
        </div>
        <div className="no-scrollbar flex-1 overflow-y-auto px-5 pb-5 pt-1">{children}</div>
        {footer && <div className="border-t border-line px-5 pb-6 pt-3 sm:pb-5">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12px] font-medium text-fg/75">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-muted">{hint}</span>}
    </label>
  );
}

export const inputCls =
  "w-full rounded-2xl border border-line bg-surface px-3.5 py-3 text-[14px] text-fg placeholder:text-fg/45 focus:border-fg/45 transition";

export function PrimaryButton({
  children,
  onClick,
  disabled,
  tone = "hero",
  className,
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  tone?: "hero" | "gold" | "clay" | "ghost" | "absent";
  className?: string;
  type?: "button" | "submit";
}) {
  const tones = {
    hero: "bg-hero text-on-hero hover:opacity-95",
    gold: "bg-gold text-on-accent hover:brightness-105",
    clay: "bg-clay text-on-hero hover:brightness-105",
    ghost: "bg-fg/[0.06] text-fg hover:bg-fg/10",
    absent: "bg-absent/15 text-absent-ink hover:bg-absent/25",
  };
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cx(
        "flex w-full items-center justify-center gap-2 rounded-full px-5 py-3.5 text-[15px] font-semibold transition active:scale-[0.98] disabled:opacity-35",
        tones[tone],
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Card({ children, className, dark }: { children: ReactNode; className?: string; dark?: boolean }) {
  return <div className={cx("rounded-[24px] p-4", dark ? "bg-hero text-on-hero" : "bg-surface ring-1 ring-line", className)}>{children}</div>;
}

export function ToggleRow({
  title,
  subtitle,
  checked,
  onChange,
}: {
  title: string;
  subtitle: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-2xl bg-bg/65 p-3 text-left ring-1 ring-line transition hover:bg-bg"
    >
      <div>
        <p className="text-[13px] font-medium">{title}</p>
        <p className="text-[11px] text-fg/65">{subtitle}</p>
      </div>
      <span
        className={cx(
          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
          checked ? "bg-gold" : "bg-fg/20",
        )}
      >
        <span
          className={cx(
            "inline-block h-4 w-4 rounded-full bg-hero transition-transform",
            checked ? "translate-x-6" : "translate-x-1",
          )}
        />
      </span>
    </button>
  );
}

export function PageTitle({
  kicker,
  title,
  action,
  showMobileLogo = false,
}: {
  kicker: string;
  title: string;
  action?: ReactNode;
  showMobileLogo?: boolean;
}) {
  void showMobileLogo;
  return (
    <header className="mb-5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-fg/62 sm:text-[12px]">{kicker}</p>
          <h1 className="mt-0.5 text-[24px] font-semibold leading-tight tracking-tight sm:text-[30px]">{title}</h1>
        </div>
        {action && <div className="hidden shrink-0 items-center gap-2 sm:flex">{action}</div>}
      </div>
      {action && <div className="mt-3 flex flex-wrap items-center gap-2 sm:hidden">{action}</div>}
    </header>
  );
}

export function PageHeader({ kicker, title, action }: { kicker: string; title: string; action?: ReactNode }) {
  return <PageTitle kicker={kicker} title={title} action={action} showMobileLogo />;
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2.5 mt-6 flex items-center justify-between gap-2">
      <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em] text-fg/65">{children}</h2>
      {action}
    </div>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "gold" | "clay" | "mauve" | "absent";
}) {
  const dot = { gold: "bg-gold", clay: "bg-clay", mauve: "bg-mauve", absent: "bg-absent" }[tone ?? "gold"];
  return (
    <div className="rounded-[24px] bg-surface p-3.5 ring-1 ring-line sm:p-4">
      <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-fg/60">
        <span className={cx("h-2 w-2 shrink-0 rounded-full", dot)} />
        <span className="truncate">{label}</span>
      </p>
      <p className="mt-2 truncate font-mono text-[20px] font-semibold leading-none tracking-tight tabular-nums sm:text-[26px]">{value}</p>
      {sub && <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-muted sm:text-[12px]">{sub}</p>}
    </div>
  );
}

export function Empty({ children, icon: Icon }: { children: ReactNode; icon?: ComponentType<{ size?: number; className?: string }> }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[20px] border border-dashed border-line px-4 py-8 text-center text-[13px] text-muted">
      {Icon && <Icon size={22} className="text-fg/35" />}
      {children}
    </div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p className="rounded-2xl bg-clay/15 px-3.5 py-2.5 text-[12px] font-medium text-clay-ink">{children}</p>;
}

/** Lazily loaded proof photo stored by id on the server / IndexedDB (or inline data URL). */
export function ProofPhoto({ id, alt, className, label }: { id?: string; alt: string; className?: string; label?: string }) {
  const { src, loading, expired, expiresLabel } = usePhotoState(id);
  return (
    <div className={cx("relative overflow-hidden bg-fg/[0.06]", className)}>
      {src ? (
        <img src={src} alt={alt} className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 grid place-items-center px-3 text-center text-fg/45">
          <div className="flex flex-col items-center gap-1 text-[10px]">
            <ImageOff size={18} />
            {expired ? (
              <>
                <span className="font-semibold text-fg/65">Face Token Expired</span>
                <span className="text-[9px] text-muted">Auto-purged end of month</span>
              </>
            ) : loading ? (
              "Loading…"
            ) : (
              "No photo"
            )}
          </div>
        </div>
      )}
      {label && (
        <span className="absolute left-2 top-2 rounded-full bg-hero/80 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-on-hero backdrop-blur">
          {label}
        </span>
      )}
      {src && expiresLabel && (
        <span className="absolute bottom-2 right-2 rounded-full bg-black/55 px-2 py-0.5 font-mono text-[9px] font-medium text-on-hero backdrop-blur">
          Token · exp {expiresLabel}
        </span>
      )}
    </div>
  );
}

export interface NavItem<K extends string> {
  key: K;
  label: string;
  shortLabel?: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number }>;
  badge?: number;
  desktopOnly?: boolean;
}

export function ResponsiveShell<K extends string>({
  appName,
  companyName,
  user,
  navItems,
  activeKey,
  onSelect,
  showNav = true,
  onSignOut,
  workspaceSwitcher,
  sidebarFooter,
  children,
}: {
  appName: string;
  companyName: string;
  user: { name: string; subtitle: string; kind?: VisionPersonKind | "ceo"; role?: CoreRole; photo?: string };
  navItems: NavItem<K>[];
  activeKey: K;
  onSelect: (k: K) => void;
  showNav?: boolean;
  onSignOut: () => void;
  workspaceSwitcher?: ReactNode;
  sidebarFooter?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useLang();
  const mobileItems = navItems.filter((n) => !n.desktopOnly);
  return (
    <div className="flex h-[100dvh] w-full max-w-[100vw] overflow-hidden bg-bg text-fg">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-[100dvh] w-[264px] shrink-0 flex-col border-r border-line bg-surface/75 p-5 lg:flex">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <Logo size={38} />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-bold leading-tight tracking-tight">{appName}</p>
              <p className="truncate font-mono text-[10px] uppercase tracking-[0.14em] text-fg/60">{companyName}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </div>

        {workspaceSwitcher && <div className="mt-4">{workspaceSwitcher}</div>}

        {showNav ? (
          <nav className="no-scrollbar mt-5 flex-1 space-y-1 overflow-y-auto">
            {navItems.map((item) => {
              const active = item.key === activeKey;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onSelect(item.key)}
                  className={cx(
                    "flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-[14px] font-medium transition",
                    active ? "bg-hero text-on-hero shadow-sm" : "text-fg/75 hover:bg-fg/[0.06] hover:text-fg",
                  )}
                >
                  <span className="flex items-center gap-3">
                    <item.icon size={18} strokeWidth={active ? 2.2 : 1.8} />
                    {item.label}
                  </span>
                  {item.badge ? (
                    <span className={cx("rounded-full px-2 py-0.5 font-mono text-[11px]", active ? "bg-gold text-on-accent" : "bg-clay text-on-hero")}>
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        ) : (
          <div className="mt-6 rounded-2xl border border-dashed border-line p-3.5 text-[12px] text-fg/70">
            {t(
              "Complete verification to unlock all workspace tabs.",
              "Tapusin ang verification para mabuksan ang lahat ng tab ng workspace.",
            )}
          </div>
        )}

        <div className="mt-auto space-y-3 pt-4">
          {sidebarFooter}
          <div className="flex items-center gap-2.5 rounded-2xl bg-bg/80 p-2.5 ring-1 ring-line">
            <Avatar name={user.name} kind={user.kind} role={user.role} size={36} photo={user.photo} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold">{user.name}</p>
              <p className="truncate text-[11px] text-fg/65">{user.subtitle}</p>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              aria-label={t("Sign out", "Mag-sign out")}
              title={t("Sign out", "Mag-sign out")}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-fg/[0.06] text-fg/75 hover:bg-fg/12"
            >
              <LogOut size={14} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main content area */}
      <main className="relative h-[100dvh] min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain">
        <div className="sticky top-0 z-20 space-y-2 border-b border-line bg-bg/92 px-4 py-2.5 backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Logo size={26} />
              <div className="min-w-0">
                <p className="truncate text-[13px] font-bold leading-none tracking-tight">{appName}</p>
                <p className="truncate font-mono text-[9px] uppercase tracking-[0.12em] text-fg/60">{companyName}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <InstallAppButton compact />
              <LanguageToggle />
              <ThemeToggle />
              <button
                type="button"
                onClick={onSignOut}
                className="flex items-center gap-1.5 rounded-full bg-surface py-1 pl-1 pr-2.5 ring-1 ring-line"
                aria-label={t("Sign out", "Mag-sign out")}
                title={t("Sign out", "Mag-sign out")}
              >
                <Avatar name={user.name} kind={user.kind} role={user.role} size={28} photo={user.photo} />
                <LogOut size={13} className="text-fg/70" />
              </button>
            </div>
          </div>
          {workspaceSwitcher && <div className="mx-auto max-w-5xl">{workspaceSwitcher}</div>}
        </div>
        <div key={activeKey} className="anim-fade mx-auto w-full max-w-5xl px-4 pb-36 pt-4 sm:px-8 lg:pb-12 lg:pt-8">
          {children}
        </div>
      </main>

      {/* Mobile / Tablet floating bottom pill nav */}
      {showNav && (
        <nav className="anim-rise fixed inset-x-2 bottom-3 z-30 mx-auto flex max-w-lg rounded-[26px] bg-hero/95 p-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] shadow-[0_12px_40px_-12px_rgba(18,20,23,0.65)] backdrop-blur lg:hidden">
          {mobileItems.map((t) => {
            const active = activeKey === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => onSelect(t.key)}
                className={cx(
                  "relative flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-[20px] px-0.5 py-2 text-[9.5px] font-medium leading-tight tracking-tight transition",
                  active ? "bg-gold text-on-accent" : "text-on-hero/72",
                )}
              >
                <t.icon size={17} strokeWidth={active ? 2.3 : 1.8} />
                <span className="max-w-full truncate">{t.shortLabel ?? t.label}</span>
                {t.badge ? <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-clay" /> : null}
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}
