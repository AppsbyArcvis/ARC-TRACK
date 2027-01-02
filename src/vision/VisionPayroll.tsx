import { Fragment, useMemo, useState, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, Download, Eye, LayoutGrid, Sheet as SheetIcon, Wallet } from "lucide-react";
import {
  addDays,
  cleanCsvCell,
  computePayroll,
  downloadCSV,
  fmtDate,
  fmtHours,
  fmtMoney,
  fmtTime,
  toCsv,
  todayKey,
  weekEndFor,
  weekLabel,
  weekLabelAscii,
  type PayrollLine,
  type VisionPayrollRelease,
  type VisionPerson,
} from "../data";
import { translateWorkerRole, useLang } from "../i18n";
import { useStore } from "../store";
import { Avatar, Card, cx, Empty, KindTag, PageHeader, PrimaryButton, ProofPhoto, SectionTitle, Segmented, Sheet } from "../ui";

const EXCEL_COLS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T"] as const;

export function PayrollTab({
  workers,
  supervisors,
  siteFilter,
  lockedSiteName,
  headerAction,
}: {
  workers: VisionPerson[];
  supervisors?: VisionPerson[];
  siteFilter?: boolean;
  lockedSiteName?: string;
  headerAction?: ReactNode;
}) {
  const { vision, settings, session, call } = useStore();
  const { lang, t } = useLang();
  const [weekEnd, setWeekEnd] = useState(() => weekEndFor(todayKey()));
  const [site, setSite] = useState("all");
  const [view, setView] = useState<"sheet" | "cards">("sheet");
  const [detail, setDetail] = useState<PayrollLine | null>(null);
  const [busy, setBusy] = useState(false);
  const cur = settings.currency;
  const supList = supervisors ?? vision.people.filter((p) => p.kind === "supervisor");
  const supById = useMemo(() => new Map(supList.map((s) => [s.id, s])), [supList]);

  const roster = useMemo(
    () =>
      !siteFilter || site === "all"
        ? workers
        : site === "none"
          ? workers.filter((w) => !w.supervisorId && w.kind !== "supervisor")
          : workers.filter((w) => w.id === site || w.supervisorId === site),
    [workers, siteFilter, site],
  );

  const lines = useMemo(
    () =>
      roster
        .map((w) => computePayroll(w, weekEnd, vision, settings))
        .sort((a, b) => Number(b.worker.kind === "supervisor") - Number(a.worker.kind === "supervisor") || b.net - a.net || a.worker.name.localeCompare(b.worker.name)),
    [roster, weekEnd, vision, settings],
  );

  const tot = useMemo(
    () =>
      lines.reduce(
        (s, l) => ({
          days: s.days + l.daysWorked,
          regMin: s.regMin + l.regularMinutes,
          regPay: s.regPay + l.regularPay,
          otMin: s.otMin + l.otMinutes,
          otPay: s.otPay + l.otPay,
          gross: s.gross + l.gross,
          cash: s.cash + l.cashAdvance,
          loan: s.loan + l.loan,
          ded: s.ded + l.totalDeductions,
          net: s.net + l.net,
        }),
        { days: 0, regMin: 0, regPay: 0, otMin: 0, otPay: 0, gross: 0, cash: 0, loan: 0, ded: 0, net: 0 },
      ),
    [lines],
  );

  const activeSite = siteFilter ? site : session?.kind === "vision-supervisor" ? session.personId : undefined;
  const release = vision.releases.find((r) => r.weekEnd === weekEnd && (r.siteId ?? "all") === (activeSite ?? "all"));
  const canRelease = session?.kind === "ceo" && !release && lines.length > 0 && activeSite !== "none";
  const siteScopeName =
    lockedSiteName ??
    (siteFilter && site !== "all"
      ? site === "none"
        ? t("Unassigned crew", "Walang nakatalagang site")
        : supById.get(site)?.siteName ?? t("Site", "Site")
      : t("All active sites", "Lahat ng aktibong site"));

  const round2 = (n: number) => Math.round(n * 100) / 100;

  const exportCsv = () => {
    const startDate = addDays(weekEnd, -6);
    const metaRows: (string | number)[][] = [
      [`${settings.companyName} - ARC-VISION Weekly Payroll Sheet`, "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
      [`Pay Period (Sun-Sat):`, weekLabelAscii(weekEnd), `Start: ${startDate}`, `Payday: ${weekEnd}`, `Site: ${siteScopeName}`, `Work Days/Wk: ${settings.workDaysPerWeek}`, `Currency: ${cur === "₱" ? "PHP" : cur}`, `Status: ${release ? `Released ${release.releasedAt.slice(0, 10)}` : "Open / Pending Release"}`],
      [],
    ];
    const header = [
      "Employee ID",
      "Personnel",
      "Type",
      "Site / Role",
      "Rate Type",
      "Assigned Rate",
      "Daily Rate",
      "Hourly Rate",
      "Days Worked",
      "Regular Hours",
      "Regular Pay",
      "OT Hours",
      "OT Pay",
      "Gross Pay",
      "Cash Advance",
      "Loan Deduction",
      "Total Deductions",
      "Net Pay",
      "Open Shifts",
      "Release Status",
    ];
    const startRow = metaRows.length + 2;
    const workerRows: (string | number)[][] = lines.map((l, idx) => {
      const r = startRow + idx;
      const siteLabel = l.worker.kind === "supervisor" ? `${l.worker.siteName ?? "Site"} (Mgr)` : (l.worker.supervisorId ? supById.get(l.worker.supervisorId)?.siteName ?? l.worker.role : `Unassigned · ${l.worker.role}`);
      return [
        l.worker.employeeNo,
        l.worker.name,
        l.worker.kind === "supervisor" ? "Site Manager" : "Crew",
        siteLabel,
        l.worker.rateType,
        round2(l.worker.rate),
        round2(l.dailyRate),
        `=G${r}/8`,
        l.daysWorked,
        round2(l.regularMinutes / 60),
        `=ROUND(H${r}*J${r},2)`,
        round2(l.otMinutes / 60),
        `=ROUND(H${r}*L${r},2)`,
        `=ROUND(K${r}+M${r},2)`,
        round2(l.cashAdvance),
        round2(l.loan),
        `=ROUND(O${r}+P${r},2)`,
        `=ROUND(N${r}-Q${r},2)`,
        l.openShifts,
        release ? "Released" : "Pending",
      ];
    });
    const endRow = startRow + Math.max(0, workerRows.length - 1);
    const totalRow: (string | number)[] =
      workerRows.length > 0
        ? [
            "TOTAL",
            `${lines.length} personnel`,
            "",
            "",
            "",
            "",
            "",
            "",
            `=SUM(I${startRow}:I${endRow})`,
            `=SUM(J${startRow}:J${endRow})`,
            `=SUM(K${startRow}:K${endRow})`,
            `=SUM(L${startRow}:L${endRow})`,
            `=SUM(M${startRow}:M${endRow})`,
            `=SUM(N${startRow}:N${endRow})`,
            `=SUM(O${startRow}:O${endRow})`,
            `=SUM(P${startRow}:P${endRow})`,
            `=SUM(Q${startRow}:Q${endRow})`,
            `=SUM(R${startRow}:R${endRow})`,
            `=SUM(S${startRow}:S${endRow})`,
            release ? "Released" : "Pending",
          ]
        : ["TOTAL", "0 personnel"];
    const dailyHeader = ["", "", "", "Daily Breakdown", "Employee ID", "Name", "Date", "In", "Out", "Status", "Reg Hours", "Reg Pay"];
    const dailyRows: (string | number)[][] = [];
    for (const l of lines) {
      for (const d of l.days) {
        dailyRows.push(["", "", "", "SHIFT", l.worker.employeeNo, l.worker.name, d.date, fmtTime(d.timeIn), fmtTime(d.timeOut), d.status, round2(d.regularMinutes / 60), round2(d.pay)]);
      }
    }
    const cleanMeta = metaRows.map((r) => r.map(cleanCsvCell));
    const csv = toCsv([...cleanMeta, header, ...workerRows, totalRow, [], dailyHeader, ...dailyRows]);
    downloadCSV(`arc-vision-payroll-sheet-${weekEnd}.csv`, csv);
  };

  return (
    <>
      <PageHeader
        kicker={t("Sunday–Saturday · Paid every Saturday", "Linggo–Sabado · Sahod tuwing Sabado")}
        title={t("Payroll", "Pasahod")}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {headerAction}
            <button
              type="button"
              onClick={exportCsv}
              className="flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-4 text-[13px] font-semibold transition hover:bg-fg/[0.04]"
            >
              <Download size={14} /> {t("Export Sheet (.csv)", "I-export (.csv)")}
            </button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-1 items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2 sm:max-w-sm">
          <button
            type="button"
            onClick={() => setWeekEnd(addDays(weekEnd, -7))}
            aria-label={t("Previous week", "Nakaraang linggo")}
            className="grid h-8 w-8 place-items-center rounded-lg hover:bg-fg/[0.06]"
          >
            <ChevronLeft size={16} />
          </button>
          <div className="text-center">
            <p className="text-[14px] font-bold">{weekLabel(weekEnd)}</p>
            <p className="font-mono text-[11px] text-muted">{t("Payday Sat", "Sahod Sab")} {fmtDate(weekEnd, { month: "short", day: "numeric", year: "numeric" })}</p>
          </div>
          <button
            type="button"
            onClick={() => setWeekEnd(addDays(weekEnd, 7))}
            aria-label={t("Next week", "Susunod na linggo")}
            className="grid h-8 w-8 place-items-center rounded-lg hover:bg-fg/[0.06]"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {siteFilter && (
            <select
              value={site}
              onChange={(e) => setSite(e.target.value)}
              className="h-10 rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold text-fg focus:border-gold"
            >
              <option value="all">{t("All sites", "Lahat ng site")} ({workers.length})</option>
              {supList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.siteName}
                </option>
              ))}
              {workers.some((w) => !w.supervisorId && w.kind !== "supervisor") && (
                <option value="none">{t("Unassigned", "Walang site")}</option>
              )}
            </select>
          )}
          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: "sheet", label: t("Sheet", "Talahanayan"), icon: SheetIcon },
              { value: "cards", label: t("Cards", "Mga Card"), icon: LayoutGrid },
            ]}
          />
        </div>
      </div>

      <div className="mt-4 rounded-[22px] border border-white/10 bg-hero p-5 text-on-hero shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-on-hero/70">
              {release ? `${t("Released", "Naibigay")} ${fmtDate(release.releasedAt.slice(0, 10))}` : t("Net payroll due Saturday", "Kabuuang sahod sa Sabado")} · {lines.length} {t("personnel", "tauhan")}
            </p>
            <p className="mt-1.5 font-mono text-[38px] font-semibold leading-none tracking-tight">{fmtMoney(tot.net, cur)}</p>
          </div>
          {canRelease && (
            <PrimaryButton
              tone="gold"
              className="w-auto px-5 py-2.5 text-[13px]"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await call("/api/vision/payroll/release", "POST", {
                    weekEnd,
                    siteId: activeSite && activeSite !== "all" ? activeSite : undefined,
                  });
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Check size={15} /> {busy ? t("Releasing…", "Ibinibigay…") : t("Release Saturday payroll", "Ilabas ang sahod sa Sabado")}
            </PrimaryButton>
          )}
          {release && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-gold/25 px-3 py-1.5 text-[12px] font-medium text-gold">
              <Check size={13} /> {t("Released", "Naibigay na")}
            </span>
          )}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-on-hero/12 pt-3 text-[12px] sm:grid-cols-4">
          <div>
            <p className="text-on-hero/60">{t("Regular pay", "Regular na sahod")}</p>
            <p className="font-mono font-semibold">{fmtMoney(tot.regPay, cur)}</p>
          </div>
          <div>
            <p className="text-on-hero/60">Overtime ({fmtHours(tot.otMin)})</p>
            <p className="font-mono font-semibold text-gold">{fmtMoney(tot.otPay, cur)}</p>
          </div>
          <div>
            <p className="text-on-hero/60">{t("Cash advance", "Bale")}</p>
            <p className="font-mono font-semibold text-[#eaa98a]">{tot.cash ? `−${fmtMoney(tot.cash, cur)}` : "—"}</p>
          </div>
          <div>
            <p className="text-on-hero/60">{t("Loan (25%/wk)", "Pautang (25%/lgg)")}</p>
            <p className="font-mono font-semibold text-[#eaa98a]">{tot.loan ? `−${fmtMoney(tot.loan, cur)}` : "—"}</p>
          </div>
        </div>
      </div>

      {lines.length === 0 ? (
        <div className="mt-4">
          <Empty icon={Wallet}>{t("No workers in this payroll view.", "Walang tauhan sa pasahod na ito.")}</Empty>
        </div>
      ) : view === "sheet" ? (
        <div className="mt-4 overflow-hidden rounded-[22px] bg-surface shadow-sm ring-1 ring-line">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-fg/[0.03] px-4 py-2.5 text-[11px]">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-md bg-gold/20 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-gold-ink">
                {t("fx SHEET", "fx TALAHANAYAN")}
              </span>
              <span className="font-semibold text-fg">{siteScopeName}</span>
              <span className="text-muted">· {weekLabel(weekEnd)}</span>
            </div>
            <span className="font-mono text-[10px] text-muted">
              {t("Daily Rate · Reg = Hours × Rate/8 · OT = Approved · Net = Gross − (CA + Loan)", "Arawang Sahod · Reg = Oras × Sahod/8 · OT = Aprubado · Net = Kabuuan − (Bale + Loan)")}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-line bg-fg/[0.04] font-mono text-[10px] text-fg/45">
                  <th className="w-9 border-r border-line px-2 py-1 text-center font-medium">#</th>
                  {EXCEL_COLS.slice(0, 14).map((col) => (
                    <th key={col} className="border-r border-line px-2.5 py-1 text-center font-medium last:border-r-0">
                      {col}
                    </th>
                  ))}
                </tr>
                <tr className="border-b border-line bg-hero/95 font-mono text-[10px] uppercase tracking-[0.09em] text-on-hero">
                  <th className="sticky left-0 z-20 border-r border-white/10 bg-hero px-2.5 py-2.5 text-center font-semibold">{t("Row", "Linya")}</th>
                  <th className="sticky left-9 z-20 min-w-[190px] border-r border-white/10 bg-hero px-3 py-2.5 font-semibold">{t("Personnel / ID", "Tauhan / ID")}</th>
                  <th className="border-r border-white/10 px-2.5 py-2.5 font-semibold">{t("Site / Type", "Site / Uri")}</th>
                  <th className="border-r border-white/10 px-2.5 py-2.5 text-right font-semibold">{t("Daily Rate", "Arawan")}</th>
                  <th className="border-r border-white/10 px-2.5 py-2.5 text-right font-semibold">{t("Hr Rate", "Orasan")}</th>
                  <th className="border-r border-white/10 px-2.5 py-2.5 text-center font-semibold">{t("Days", "Araw")}</th>
                  <th className="border-r border-white/10 px-2.5 py-2.5 text-right font-semibold">{t("Reg Hrs", "Oras Reg")}</th>
                  <th className="border-r border-white/10 px-2.5 py-2.5 text-right font-semibold">{t("Regular Pay", "Sahod Reg")}</th>
                  <th className="border-r border-white/10 px-2.5 py-2.5 text-right font-semibold">{t("OT Hrs", "Oras OT")}</th>
                  <th className="border-r border-white/10 px-2.5 py-2.5 text-right font-semibold text-gold">{t("OT Pay", "Bayad OT")}</th>
                  <th className="border-r border-white/10 px-2.5 py-2.5 text-right font-semibold">{t("Gross", "Kabuuan")}</th>
                  <th className="border-r border-white/10 px-2.5 py-2.5 text-right font-semibold text-[#eaa98a]">{t("Cash Adv", "Bale")}</th>
                  <th className="border-r border-white/10 px-2.5 py-2.5 text-right font-semibold text-[#eaa98a]">{t("Loan", "Pautang")}</th>
                  <th className="border-r border-white/10 px-2.5 py-2.5 text-right font-semibold bg-black/20 text-gold">{t("Net Pay", "Neto")}</th>
                  <th className="px-2.5 py-2.5 text-center font-semibold">{t("Slip", "Slip")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {lines.map((l, idx) => {
                  const isSup = l.worker.kind === "supervisor";
                  const siteText = isSup
                    ? l.worker.siteName ?? t("Site", "Site")
                    : l.worker.supervisorId
                      ? supById.get(l.worker.supervisorId)?.siteName ?? t("Assigned", "Nakatalaga")
                      : t("Unassigned", "Walang site");
                  const rowBg = isSup ? "bg-gold/[0.06]" : idx % 2 === 1 ? "bg-fg/[0.018]" : "bg-surface";
                  const rowBgSticky = isSup ? "bg-surface" : idx % 2 === 1 ? "bg-bg" : "bg-surface";
                  return (
                    <tr key={l.worker.id} onClick={() => setDetail(l)} className={cx("cursor-pointer transition hover:bg-gold/[0.09]", rowBg)}>
                      <td className={cx("sticky left-0 z-10 border-r border-line px-2 py-2.5 text-center font-mono text-[11px] text-fg/50", rowBgSticky)}>{idx + 1}</td>
                      <td className={cx("sticky left-9 z-10 border-r border-line px-3 py-2.5", rowBgSticky)}>
                        <div className="flex items-center gap-2">
                          <Avatar name={l.worker.name} kind={l.worker.kind} size={26} photo={l.worker.avatarPhoto} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-semibold text-fg">{l.worker.name}</span>
                              {isSup && <KindTag kind="supervisor" />}
                            </div>
                            <p className="font-mono text-[10px] text-muted">
                              {l.worker.employeeNo} · {translateWorkerRole(l.worker.role, lang)}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="border-r border-line px-2.5 py-2.5 text-[11px] text-muted">
                        <span className="block max-w-[140px] truncate">{siteText}</span>
                        {l.openShifts > 0 && <span className="font-mono text-[10px] text-clay-ink">{l.openShifts} {t("open", "bukas")}</span>}
                      </td>
                      <td className="border-r border-line px-2.5 py-2.5 text-right font-mono tabular-nums text-fg/80">{fmtMoney(l.dailyRate, cur)}</td>
                      <td className="border-r border-line px-2.5 py-2.5 text-right font-mono tabular-nums text-muted">{fmtMoney(l.hourlyRate, cur)}</td>
                      <td className="border-r border-line px-2.5 py-2.5 text-center font-mono tabular-nums">{l.daysWorked}</td>
                      <td className="border-r border-line px-2.5 py-2.5 text-right font-mono tabular-nums">{(l.regularMinutes / 60).toFixed(2)}</td>
                      <td className="border-r border-line px-2.5 py-2.5 text-right font-mono tabular-nums">{fmtMoney(l.regularPay, cur)}</td>
                      <td className="border-r border-line px-2.5 py-2.5 text-right font-mono tabular-nums text-muted">{l.otMinutes > 0 ? (l.otMinutes / 60).toFixed(2) : "—"}</td>
                      <td className="border-r border-line px-2.5 py-2.5 text-right font-mono tabular-nums text-gold-ink">{l.otPay > 0 ? fmtMoney(l.otPay, cur) : "—"}</td>
                      <td className="border-r border-line px-2.5 py-2.5 text-right font-mono font-medium tabular-nums">{fmtMoney(l.gross, cur)}</td>
                      <td className="border-r border-line px-2.5 py-2.5 text-right font-mono tabular-nums text-absent-ink">{l.cashAdvance > 0 ? `−${fmtMoney(l.cashAdvance, cur)}` : "—"}</td>
                      <td className="border-r border-line px-2.5 py-2.5 text-right font-mono tabular-nums text-absent-ink">{l.loan > 0 ? `−${fmtMoney(l.loan, cur)}` : "—"}</td>
                      <td className="border-r border-line bg-gold/[0.08] px-2.5 py-2.5 text-right font-mono text-[13px] font-bold tabular-nums text-fg">{fmtMoney(l.net, cur)}</td>
                      <td className="px-2.5 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDetail(l);
                          }}
                          aria-label={t("View payslip", "Tingnan ang payslip")}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-fg/[0.06] text-fg/75 hover:bg-gold hover:text-on-accent"
                        >
                          <Eye size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-hero/40 bg-hero font-mono text-[12px] font-semibold text-on-hero">
                  <td className="sticky left-0 z-10 border-r border-white/10 bg-hero px-2 py-3 text-center text-[10px] text-gold">Σ</td>
                  <td className="sticky left-9 z-10 border-r border-white/10 bg-hero px-3 py-3">{t("TOTAL", "KABUUAN")} ({lines.length} {t("personnel", "tauhan")})</td>
                  <td className="border-r border-white/10 px-2.5 py-3 text-[11px] font-sans font-normal text-on-hero/70">{siteScopeName}</td>
                  <td className="border-r border-white/10 px-2.5 py-3 text-right text-on-hero/40">—</td>
                  <td className="border-r border-white/10 px-2.5 py-3 text-right text-on-hero/40">—</td>
                  <td className="border-r border-white/10 px-2.5 py-3 text-center tabular-nums">{tot.days}</td>
                  <td className="border-r border-white/10 px-2.5 py-3 text-right tabular-nums">{(tot.regMin / 60).toFixed(2)}</td>
                  <td className="border-r border-white/10 px-2.5 py-3 text-right tabular-nums">{fmtMoney(tot.regPay, cur)}</td>
                  <td className="border-r border-white/10 px-2.5 py-3 text-right tabular-nums text-gold">{(tot.otMin / 60).toFixed(2)}</td>
                  <td className="border-r border-white/10 px-2.5 py-3 text-right tabular-nums text-gold">{fmtMoney(tot.otPay, cur)}</td>
                  <td className="border-r border-white/10 px-2.5 py-3 text-right tabular-nums">{fmtMoney(tot.gross, cur)}</td>
                  <td className="border-r border-white/10 px-2.5 py-3 text-right tabular-nums text-[#eaa98a]">{tot.cash ? `−${fmtMoney(tot.cash, cur)}` : "—"}</td>
                  <td className="border-r border-white/10 px-2.5 py-3 text-right tabular-nums text-[#eaa98a]">{tot.loan ? `−${fmtMoney(tot.loan, cur)}` : "—"}</td>
                  <td className="border-r border-white/10 bg-gold/20 px-2.5 py-3 text-right text-[13px] font-bold tabular-nums text-gold">{fmtMoney(tot.net, cur)}</td>
                  <td className="px-2.5 py-3 text-center text-[10px] text-on-hero/60">{release ? t("PAID", "BAYAD") : t("OPEN", "BUKAS")}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ) : (
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {lines.map((l) => (
            <Card key={l.worker.id} className="overflow-hidden p-0">
              <button type="button" onClick={() => setDetail(l)} className="flex w-full items-center gap-3 p-4 text-left transition hover:bg-fg/[0.02]">
                <Avatar name={l.worker.name} kind={l.worker.kind} size={44} photo={l.worker.avatarPhoto} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-[14px] font-semibold">{l.worker.name}</p>
                    {l.worker.kind === "supervisor" && <KindTag kind="supervisor" />}
                  </div>
                  <p className="text-[12px] text-muted">
                    {l.daysWorked}{t("d", " araw")} · {fmtHours(l.regularMinutes)} reg
                    {l.otMinutes > 0 ? ` + ${fmtHours(l.otMinutes)} OT` : ""}
                    {l.openShifts > 0 ? ` · ${l.openShifts} ${t("open", "bukas")}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-[18px] font-semibold leading-none">{fmtMoney(l.net, cur)}</p>
                  {l.totalDeductions > 0 && (
                    <p className="mt-1 font-mono text-[10px] text-absent-ink">−{fmtMoney(l.totalDeductions, cur)} {t("ded.", "kaltas")}</p>
                  )}
                </div>
                <ChevronRight size={16} className="text-fg/35" />
              </button>
              {(l.otPay > 0 || l.cashAdvance > 0 || l.loan > 0) && (
                <div className="flex flex-wrap gap-1.5 border-t border-line bg-fg/[0.025] px-4 py-2 font-mono text-[10px]">
                  <span>Reg {fmtMoney(l.regularPay, cur)}</span>
                  {l.otPay > 0 && <span className="text-gold-ink">+ OT {fmtMoney(l.otPay, cur)}</span>}
                  {l.cashAdvance > 0 && <span className="text-absent-ink">− {t("CA", "Bale")} {fmtMoney(l.cashAdvance, cur, 0)}</span>}
                  {l.loan > 0 && <span className="text-absent-ink">− {t("Loan", "Pautang")} {fmtMoney(l.loan, cur, 0)}</span>}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {detail && <PayslipSheet line={detail} cur={cur} release={release} onClose={() => setDetail(null)} />}
    </>
  );
}

function PayslipSheet({ line, cur, release, onClose }: { line: PayrollLine; cur: string; release?: VisionPayrollRelease; onClose: () => void }) {
  const { lang, t } = useLang();
  return (
    <Sheet title={`Payslip · ${weekLabel(line.weekEnd)}`} onClose={onClose} maxWidth="sm:max-w-lg">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={line.worker.name} kind={line.worker.kind} size={48} photo={line.worker.avatarPhoto} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="truncate text-[17px] font-semibold">{line.worker.name}</p>
              {line.worker.kind === "supervisor" && <KindTag kind="supervisor" />}
            </div>
            <p className="text-[12px] text-muted">
              {translateWorkerRole(line.worker.role, lang)} · {fmtMoney(line.dailyRate, cur)}/{t("day", "araw")} ({fmtMoney(line.hourlyRate, cur)}/{t("hr", "oras")})
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="font-mono text-[22px] font-semibold leading-none">{fmtMoney(line.net, cur)}</p>
          <p className="mt-1 text-[10px] text-muted">{release ? t("Released", "Naibigay na") : t("Pending Saturday", "Sa Sabado")}</p>
        </div>
      </div>

      <div className="mt-4 divide-y divide-line rounded-2xl bg-surface ring-1 ring-line">
        {[
          [t("Regular hours", "Regular na oras"), `${fmtHours(line.regularMinutes)} · ${line.daysWorked}${t("d", " araw")}`, fmtMoney(line.regularPay, cur)],
          ["Overtime", fmtHours(line.otMinutes), fmtMoney(line.otPay, cur)],
          [t("Gross pay", "Kabuuang sahod"), "", fmtMoney(line.gross, cur)],
          [t("Cash advance", "Bale"), line.cashAdvance ? t("Deducted in full", "Buong kaltas") : "", line.cashAdvance ? `−${fmtMoney(line.cashAdvance, cur)}` : "—"],
          [t("Loan installments", "Hulog sa pautang"), line.loan ? t("25% weekly", "25% bawat linggo") : "", line.loan ? `−${fmtMoney(line.loan, cur)}` : "—"],
        ].map(([k, s, v]) => (
          <div key={k} className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
            <span>
              <span className="font-medium">{k}</span>
              {s && <span className="ml-2 text-[11px] text-muted">{s}</span>}
            </span>
            <span className="font-mono font-semibold">{v}</span>
          </div>
        ))}
        <div className="flex items-center justify-between bg-gold/15 px-3.5 py-3 text-[14px] font-semibold">
          <span>{t("Net take-home", "Netong matatanggap")}</span>
          <span className="font-mono text-[16px]">{fmtMoney(line.net, cur)}</span>
        </div>
      </div>

      <SectionTitle>{t("Daily Shifts", "Araw-araw na Shift")}</SectionTitle>
      {line.days.length === 0 ? (
        <Empty>{t("No shifts recorded this week.", "Walang naitalang shift ngayong linggo.")}</Empty>
      ) : (
        <div className="divide-y divide-line rounded-2xl bg-surface ring-1 ring-line">
          {line.days.map((d) => (
            <div key={d.date} className="flex items-center justify-between px-3.5 py-2.5 text-[12px]">
              <span className="font-semibold">{fmtDate(d.date, { weekday: "short", month: "short", day: "numeric" })}</span>
              <span className="font-mono text-muted">
                {fmtTime(d.timeIn)} – {fmtTime(d.timeOut)}
              </span>
              <span className="font-mono font-semibold">{d.timeOut == null ? t("Open shift", "Bukas na shift") : fmtMoney(d.pay, cur)}</span>
            </div>
          ))}
        </div>
      )}

      {line.ot.length > 0 && (
        <>
          <SectionTitle>{t("Approved Overtime", "Aprubadong Overtime")}</SectionTitle>
          <div className="space-y-3">
            {line.ot.map((o) => (
              <div key={o.id} className="rounded-2xl bg-surface p-3.5 ring-1 ring-line">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-semibold">
                    {fmtDate(o.date, { weekday: "short", month: "short", day: "numeric" })} · {fmtHours(o.minutes)}
                  </span>
                  <span className="font-mono font-semibold text-gold-ink">{fmtMoney(o.pay, cur)}</span>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <ProofPhoto id={o.beforePhotoId} alt="Before overtime" label={t("Before", "Bago")} className="aspect-[4/3] rounded-xl" />
                  <ProofPhoto id={o.afterPhotoId} alt="After overtime" label={t("After", "Pagkatapos")} className="aspect-[4/3] rounded-xl" />
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {line.deductions.length > 0 && (
        <Fragment>
          <SectionTitle>{t("Deductions Scheduled This Payday", "Mga Kaltas Ngayong Sahod")}</SectionTitle>
          <div className="space-y-1.5">
            {line.deductions.map((d) => (
              <div key={`${d.requestId}-${d.installment}`} className="flex items-center justify-between rounded-2xl bg-surface px-3.5 py-2.5 text-[12px] ring-1 ring-line">
                <span>
                  {d.kind === "loan"
                    ? t(`Loan installment ${d.installment} of ${d.of}`, `Hulog ${d.installment} ng ${d.of} sa pautang`)
                    : t("Cash advance", "Bale")}
                  <span className="ml-2 text-muted">{t("principal", "halaga")} {fmtMoney(d.principal, cur, 0)}</span>
                </span>
                <span className="font-mono font-semibold text-absent-ink">−{fmtMoney(d.amount, cur)}</span>
              </div>
            ))}
          </div>
        </Fragment>
      )}
    </Sheet>
  );
}
