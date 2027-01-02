import { useMemo, useState } from "react";
import { Download, Trophy } from "lucide-react";
import {
  addDays, addMonths, buildRange, coreStatusFor, coreWorkedMinutes, dayOfWeek, downloadCSV, fmtDate, fmtHours,
  fmtTime, isWeekdayKey, monthDays, monthName, monthsInYear, nowMinutes, startOfMonth, startOfWeek,
  statusLabel, todayKey, coreToCSV, type CoreAttendance, type CoreWorker,
} from "../data";
import { translateLiveStatus, useLang } from "../i18n";
import { useStore } from "../store";
import { Avatar, Card, cx, Empty, PageTitle, Ring, SectionTitle, Segmented, STATUS_HEX, STATUS_TEXT } from "../ui";

type Period = "weekly" | "monthly" | "yearly";

export function CoreReports({ worker, showAllOverview }: { worker?: CoreWorker; showAllOverview?: boolean }) {
  const { core, settings } = useStore();
  const { lang, t } = useLang();
  const attendance = core.attendance;
  const workers = core.workers;
  const today = todayKey();
  const [period, setPeriod] = useState<Period>("weekly");
  const [anchor, setAnchor] = useState(today);
  const [selectedId, setSelectedId] = useState(worker?.id ?? "all");
  const scopeWorker = worker ?? (selectedId === "all" ? undefined : workers.find((w) => w.id === selectedId));

  const range = useMemo(() => {
    if (period === "weekly") {
      const s = startOfWeek(anchor);
      return buildRange(s, addDays(s, 6));
    }
    if (period === "monthly") return monthDays(anchor);
    const y = anchor.slice(0, 4);
    return buildRange(`${y}-01-01`, `${y}-12-31`);
  }, [period, anchor]);

  const weekdays = useMemo(() => range.filter((d) => isWeekdayKey(d) && d <= today), [range, today]);

  const records = useMemo(() => {
    const start = range[0];
    const end = range[range.length - 1];
    return attendance.filter((a) => a.date >= start && a.date <= end && (!scopeWorker || a.workerId === scopeWorker.id));
  }, [attendance, range, scopeWorker]);

  const counts = useMemo(() => {
    let onTime = 0, late = 0, absent = 0, leave = 0, minutes = 0;
    const targetWorkers = scopeWorker ? [scopeWorker] : workers;
    const byKey = new Map<string, CoreAttendance>();
    for (const r of records) {
      byKey.set(`${r.workerId}:${r.date}`, r);
      minutes += coreWorkedMinutes(r, r.date === today && r.timeOut == null ? nowMinutes() : undefined);
    }
    for (const d of weekdays) {
      for (const w of targetWorkers) {
        const r = byKey.get(`${w.id}:${d}`);
        if (!r) absent += 1;
        else if (r.status === "on-time") onTime += 1;
        else if (r.status === "late") late += 1;
        else if (r.status === "leave") leave += 1;
        else absent += 1;
      }
    }
    const denom = onTime + late + absent;
    const pct = denom ? Math.round((onTime / denom) * 100) : 100;
    return { onTime, late, absent, leave, minutes, pct };
  }, [records, weekdays, scopeWorker, workers, today]);

  const shift = (dir: -1 | 1) => {
    if (period === "weekly") setAnchor((a) => addDays(a, dir * 7));
    else if (period === "monthly") setAnchor((a) => addMonths(a, dir));
    else setAnchor((a) => `${Number(a.slice(0, 4)) + dir}-${a.slice(5)}`);
  };

  const titleLabel =
    period === "weekly"
      ? `${fmtDate(range[0], { month: "short", day: "numeric" })} – ${fmtDate(range[range.length - 1], { month: "short", day: "numeric" })}`
      : period === "monthly"
        ? monthName(anchor)
        : anchor.slice(0, 4);

  const exportCsv = () => {
    const csv = coreToCSV(records, new Map(workers.map((w) => [w.id, w])));
    downloadCSV(`arc-core-${scopeWorker ? scopeWorker.employeeNo.toLowerCase() : "org"}-${period}-${anchor}.csv`, csv);
  };

  const leaderboard = useMemo(() => {
    if (scopeWorker) return [];
    const byKey = new Map(records.map((r) => [`${r.workerId}:${r.date}`, r]));
    return workers
      .map((w) => {
        let on = 0, late = 0, abs = 0, mins = 0;
        for (const d of weekdays) {
          const r = byKey.get(`${w.id}:${d}`);
          if (!r) abs += 1;
          else if (r.status === "on-time") { on += 1; mins += coreWorkedMinutes(r); }
          else if (r.status === "late") { late += 1; mins += coreWorkedMinutes(r); }
          else if (r.status === "absent") abs += 1;
        }
        const tot = on + late + abs;
        return { w, on, late, abs, mins, pct: tot ? Math.round((on / tot) * 100) : 100 };
      })
      .sort((a, b) => b.pct - a.pct || b.on - a.on || a.late - b.late);
  }, [scopeWorker, workers, records, weekdays]);

  const weekdayLabels = lang === "tl" ? ["Lin", "Lun", "Mar", "Miy", "Huw", "Biy", "Sab"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  return (
    <>
      <PageTitle
        kicker={t("ARC-CORE · Office & OJT", "ARC-CORE · Opisina at OJT")}
        title={worker ? t("Attendance Reports", "Mga Ulat sa Attendance") : t("Organization Reports", "Mga Ulat ng Organisasyon")}
        showMobileLogo
        action={
          <button
            type="button"
            onClick={exportCsv}
            className="flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-4 text-[13px] font-semibold transition hover:bg-fg/[0.04]"
          >
            <Download size={14} /> {t("Export CSV", "I-export (CSV)")}
          </button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <Segmented
          value={period}
          onChange={setPeriod}
          options={[
            { value: "weekly", label: t("Weekly", "Lingguhan") },
            { value: "monthly", label: t("Monthly", "Buwanan") },
            { value: "yearly", label: t("Yearly", "Taunan") },
          ]}
        />
        {!worker && (
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="h-10 rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold text-fg focus:border-gold"
          >
            <option value="all">{t("All office workers", "Lahat ng empleyado")} ({workers.length})</option>
            {workers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.employeeNo})
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between rounded-2xl border border-line bg-surface px-3.5 py-2.5">
        <button type="button" onClick={() => shift(-1)} className="rounded-xl px-3 py-1.5 text-[13.5px] font-semibold hover:bg-fg/[0.06]">
          ‹ {t("Prev", "Nakaraan")}
        </button>
        <p className="font-mono text-[13.5px] font-semibold">{titleLabel}</p>
        <button type="button" onClick={() => shift(1)} className="rounded-xl px-3 py-1.5 text-[13.5px] font-semibold hover:bg-fg/[0.06]">
          {t("Next", "Susunod")} ›
        </button>
      </div>

      <Card className="mt-4">
        <div className="flex flex-wrap items-center gap-5">
          <Ring value={counts.pct} size={102} stroke={10} label={t("punctual", "nasa oras")} />
          <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <p className="text-[11px] font-medium text-muted">{t("On time", "Nasa oras")}</p>
              <p className={cx("mt-0.5 font-mono text-[22px] font-semibold", STATUS_TEXT["on-time"])}>{counts.onTime}</p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-muted">{t("Late", "Huli / Late")}</p>
              <p className={cx("mt-0.5 font-mono text-[22px] font-semibold", STATUS_TEXT.late)}>{counts.late}</p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-muted">{t("Absent", "Liban")}</p>
              <p className={cx("mt-0.5 font-mono text-[22px] font-semibold", STATUS_TEXT.absent)}>{counts.absent}</p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-muted">{t("Hours logged", "Naitalang oras")}</p>
              <p className="mt-0.5 font-mono text-[22px] font-semibold">{fmtHours(counts.minutes)}</p>
            </div>
          </div>
        </div>
      </Card>

      {period === "weekly" && (
        <>
          <SectionTitle>{t("Weekly Breakdown", "Lingguhang Buod")}</SectionTitle>
          <Card>
            <div className="grid grid-cols-7 gap-2">
              {range.map((d) => {
                const dayRecs = records.filter((r) => r.date === d);
                const weekend = !isWeekdayKey(d);
                const future = d > today;
                const on = dayRecs.filter((r) => r.status === "on-time").length;
                const late = dayRecs.filter((r) => r.status === "late").length;
                const single = scopeWorker ? dayRecs[0] : undefined;
                return (
                  <div key={d} className={cx("flex flex-col items-center rounded-2xl py-2.5 text-center", d === today ? "bg-gold/15 ring-1 ring-gold" : "bg-fg/[0.03]")}>
                    <span className="font-mono text-[10px] uppercase text-muted">{weekdayLabels[dayOfWeek(d)]}</span>
                    <span className="mt-0.5 font-mono text-[13px] font-semibold">{Number(d.slice(8))}</span>
                    <span
                      className="mt-2 h-3 w-3 rounded-full"
                      style={{
                        backgroundColor:
                          weekend || future
                            ? "rgba(130,121,133,0.22)"
                            : single
                              ? STATUS_HEX[single.status]
                              : on > 0 && late === 0
                                ? STATUS_HEX["on-time"]
                                : late > 0
                                  ? STATUS_HEX.late
                                  : dayRecs.length === 0
                                    ? STATUS_HEX.absent
                                    : STATUS_HEX.leave,
                      }}
                    />
                    <span className="mt-1.5 font-mono text-[10px] text-muted">
                      {single?.timeIn != null ? fmtTime(single.timeIn) : !weekend && !future && !scopeWorker ? `${on + late}` : "—"}
                    </span>
                  </div>
                );
              })}
            </div>
          </Card>
        </>
      )}

      {period === "monthly" && (
        <>
          <SectionTitle>{monthName(anchor)} {t("Calendar", "Kalendaryo")}</SectionTitle>
          <Card>
            <div className="grid grid-cols-7 gap-1.5 text-center font-mono text-[10px] text-muted">
              {weekdayLabels.map((d) => (
                <div key={d} className="py-1">{d}</div>
              ))}
              {Array.from({ length: dayOfWeek(startOfMonth(anchor)) }).map((_, i) => (
                <div key={`pad-${i}`} />
              ))}
              {range.map((d) => {
                const dayRecs = records.filter((r) => r.date === d);
                const future = d > today;
                const weekend = !isWeekdayKey(d);
                const single = scopeWorker ? dayRecs[0] : undefined;
                const dotColor =
                  future || weekend
                    ? undefined
                    : single
                      ? STATUS_HEX[single.status]
                      : dayRecs.some((r) => r.status === "late")
                        ? STATUS_HEX.late
                        : dayRecs.some((r) => r.status === "on-time")
                          ? STATUS_HEX["on-time"]
                          : STATUS_HEX.absent;
                return (
                  <div
                    key={d}
                    className={cx("flex flex-col items-center justify-center rounded-xl py-2", d === today ? "bg-gold/18 ring-1 ring-gold" : "bg-fg/[0.025]")}
                  >
                    <span className="font-mono text-[11px]">{Number(d.slice(8))}</span>
                    <span className="mt-1 h-2 w-2 rounded-full" style={{ backgroundColor: dotColor ?? "transparent" }} />
                  </div>
                );
              })}
            </div>
          </Card>
        </>
      )}

      {period === "yearly" && (
        <>
          <SectionTitle>{anchor.slice(0, 4)} {t("Monthly Punctuality", "Buwanang Kaagapan")}</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {monthsInYear(Number(anchor.slice(0, 4))).map((m) => {
              const md = monthDays(m).filter((d) => isWeekdayKey(d) && d <= today);
              const mRecs = records.filter((r) => r.date.startsWith(m));
              const on = mRecs.filter((r) => r.status === "on-time").length;
              const late = mRecs.filter((r) => r.status === "late").length;
              const totalSlots = md.length * (scopeWorker ? 1 : Math.max(workers.length, 1));
              const pct = totalSlots ? Math.min(100, Math.round((on / totalSlots) * 100)) : 100;
              return (
                <Card key={m} className="p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-[14px] font-semibold">{monthName(m)}</p>
                    <span className="font-mono text-[13px] font-semibold text-gold-ink">{md.length ? `${pct}%` : "—"}</span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-fg/[0.08]">
                    <div className="h-full rounded-full bg-gold" style={{ width: `${md.length ? pct : 0}%` }} />
                  </div>
                  <p className="mt-2 text-[11px] text-muted">
                    {on} {t("on time", "nasa oras")} · {late} {t("late", "huli")}
                  </p>
                </Card>
              );
            })}
          </div>
        </>
      )}

      {!scopeWorker && showAllOverview !== false && (
        <>
          <SectionTitle>{t("Punctuality Ranking", "Ranggo sa Pagiging Nasa Oras")}</SectionTitle>
          {leaderboard.length === 0 ? (
            <Empty icon={Trophy}>{t("No office workers added yet.", "Wala pang naidagdag na empleyado.")}</Empty>
          ) : (
            <div className="space-y-2">
              {leaderboard.map(({ w, on, late, abs, mins, pct }, i) => (
                <Card key={w.id} className="flex items-center gap-3 p-3.5">
                  <span className="w-5 font-mono text-[12px] font-semibold text-muted">#{i + 1}</span>
                  <Avatar name={w.name} role={w.role} size={38} photo={w.avatarPhoto} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-semibold">{w.name}</p>
                    <p className="text-[12px] text-muted">
                      {on} {t("on time", "nasa oras")} · {late} {t("late", "huli")} · {abs} {t("absent", "liban")} · {fmtHours(mins)}
                    </p>
                  </div>
                  <span className={cx("font-mono text-[15px] font-semibold", pct >= 90 ? "text-gold-ink" : pct >= 70 ? "text-clay-ink" : "text-absent-ink")}>
                    {pct}%
                  </span>
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      {scopeWorker && (
        <>
          <SectionTitle>{t("Recent Entries", "Kamakailang Tala")}</SectionTitle>
          {records.length === 0 ? (
            <Empty>{t("No records in this period.", "Walang tala sa panahong ito.")}</Empty>
          ) : (
            <div className="space-y-2">
              {[...records]
                .sort((a, b) => b.date.localeCompare(a.date))
                .slice(0, 20)
                .map((r) => (
                  <Card key={r.id} className="flex items-center justify-between p-3.5">
                    <div>
                      <p className="text-[14px] font-semibold">{fmtDate(r.date, { weekday: "short", month: "short", day: "numeric" })}</p>
                      <p className="font-mono text-[12px] text-muted">
                        {r.timeIn != null ? fmtTime(r.timeIn) : "—"} – {r.timeOut != null ? fmtTime(r.timeOut) : "—"} ·{" "}
                        {translateLiveStatus(
                          coreStatusFor(scopeWorker, r.timeIn ?? scopeWorker.shiftStart, settings.graceMinutes) === "late" && r.status === "late"
                            ? statusLabel(r.status)
                            : statusLabel(r.status),
                          lang,
                        )}
                      </p>
                    </div>
                    <span className="font-mono text-[13px] font-semibold">{fmtHours(coreWorkedMinutes(r, r.date === today && r.timeOut == null ? nowMinutes() : undefined))}</span>
                  </Card>
                ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
