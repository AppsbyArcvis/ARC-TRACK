import { useEffect, useState } from "react";
import { Check, Copy, Download, Printer, RefreshCw, ShieldCheck } from "lucide-react";
import {
  ROLE_META,
  coreBadgeQrPayload,
  fmtTime,
  hasEnrolledBiometrics,
  visionBadgeQrPayload,
  type CeoProfile,
  type CoreRole,
  type CoreWorker,
  type VisionPerson,
} from "./data";
import { translateCoreRole, translateWorkerRole, useLang } from "./i18n";
import { Logo } from "./Logo";
import { generateQrDataUrl, renderBadgeCardPng, type BadgeCardSpec } from "./qr";
import { useStore } from "./store";
import { Avatar, KindTag, PrimaryButton, RoleTag, Sheet } from "./ui";

const CORE_ROLE_HEX: Record<CoreRole, string> = {
  executive: "#6f4562",
  "full-time": "#b87153",
  "part-time": "#e0aa62",
  ojt: "#827985",
};

const VISION_KIND_HEX = { supervisor: "#e0aa62", worker: "#b87153" } as const;
const VISION_KIND_LABEL = { supervisor: "Site Supervisor", worker: "Site Personnel" } as const;

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type BadgeSubject =
  | { division: "ceo"; ceo: CeoProfile }
  | { division: "core"; worker: CoreWorker }
  | { division: "vision"; person: VisionPerson };

export function BadgeModal({
  subject,
  canReissue = false,
  onClose,
}: {
  subject: BadgeSubject;
  canReissue?: boolean;
  onClose: () => void;
}) {
  const { settings, ceo, coreWorkersById, visionPeopleById, call } = useStore();
  const { lang, t } = useLang();
  const [qrUrl, setQrUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmReissue, setConfirmReissue] = useState(false);

  // Read live store records so reissued badge tokens update immediately
  let spec: BadgeCardSpec;
  let avatarRole: CoreRole | undefined;
  let avatarKind: VisionPerson["kind"] | "ceo" | undefined;
  let enrolled = false;
  let reissueEndpoint = "";
  let displaySubtitle = "";

  if (subject.division === "ceo") {
    const live = ceo ?? subject.ceo;
    avatarKind = "ceo";
    enrolled = hasEnrolledBiometrics(live);
    reissueEndpoint = "/api/ceo/reissue-badge";
    displaySubtitle = `${live.position} · ${live.department}`;
    spec = {
      divisionLabel: "ARC-CORE · EXECUTIVE ID",
      headerBadge: `STATION ${settings.stationCode} · SCAN TO VERIFY`,
      name: live.name,
      subtitle: displaySubtitle,
      pillTitle: "CHIEF EXECUTIVE",
      shiftStart: live.shiftStart,
      shiftEnd: live.shiftEnd,
      employeeNo: live.employeeNo,
      badgeToken: live.badgeToken,
      qrPayload: coreBadgeQrPayload(live),
      footerText: settings.officeAddress,
      accentHex: "#e0aa62",
      avatarPhoto: live.avatarPhoto,
    };
  } else if (subject.division === "core") {
    const live = coreWorkersById.get(subject.worker.id) ?? subject.worker;
    avatarRole = live.role;
    enrolled = hasEnrolledBiometrics(live);
    reissueEndpoint = live.isCeo ? "/api/ceo/reissue-badge" : `/api/core/workers/${encodeURIComponent(live.id)}/reissue-badge`;
    displaySubtitle = `${live.position} · ${live.department}`;
    spec = {
      divisionLabel: "ARC-CORE · OFFICE ID",
      headerBadge: `STATION ${settings.stationCode} · SCAN TO VERIFY`,
      name: live.name,
      subtitle: displaySubtitle,
      pillTitle: live.isCeo ? "CHIEF EXECUTIVE" : ROLE_META[live.role].label.toUpperCase(),
      shiftStart: live.shiftStart,
      shiftEnd: live.shiftEnd,
      employeeNo: live.employeeNo,
      badgeToken: live.badgeToken,
      qrPayload: coreBadgeQrPayload(live),
      footerText: settings.officeAddress,
      accentHex: live.isCeo ? "#e0aa62" : CORE_ROLE_HEX[live.role],
      avatarPhoto: live.avatarPhoto,
    };
  } else {
    const live = visionPeopleById.get(subject.person.id) ?? subject.person;
    const siteName = live.kind === "supervisor" ? live.siteName : live.supervisorId ? visionPeopleById.get(live.supervisorId)?.siteName : undefined;
    avatarKind = live.kind;
    enrolled = hasEnrolledBiometrics(live);
    reissueEndpoint = `/api/vision/people/${encodeURIComponent(live.id)}/reissue-badge`;
    displaySubtitle = `${translateWorkerRole(live.role, lang)}${siteName ? ` · ${siteName}` : ""}`;
    spec = {
      divisionLabel: "ARC-VISION · SITE ID",
      headerBadge: "SCAN AT SITE TO VERIFY",
      name: live.name,
      subtitle: `${live.role}${siteName ? ` · ${siteName}` : ""}`,
      pillTitle: VISION_KIND_LABEL[live.kind].toUpperCase(),
      shiftStart: live.shiftStart,
      shiftEnd: live.shiftEnd,
      employeeNo: live.employeeNo,
      badgeToken: live.badgeToken,
      qrPayload: visionBadgeQrPayload(live),
      footerText: settings.companyName.toUpperCase(),
      accentHex: VISION_KIND_HEX[live.kind],
      avatarPhoto: live.avatarPhoto,
    };
  }

  useEffect(() => {
    let alive = true;
    generateQrDataUrl(spec.qrPayload, 520).then((url) => alive && setQrUrl(url));
    return () => {
      alive = false;
    };
  }, [spec.qrPayload]);

  const handleDownload = async () => {
    setBusy(true);
    try {
      const png = await renderBadgeCardPng(spec, settings);
      const a = document.createElement("a");
      a.href = png;
      a.download = `${settings.appName}-ID-${spec.employeeNo}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      setBusy(false);
    }
  };

  const handlePrint = async () => {
    setBusy(true);
    try {
      const png = await renderBadgeCardPng(spec, settings);
      const win = window.open("", "_blank", "width=520,height=780");
      if (!win) return;
      win.document.write(`<!doctype html>
<html>
<head>
  <title>${escapeHtml(settings.appName)} Badge · ${escapeHtml(spec.name)}</title>
  <style>
    @page { size: auto; margin: 12mm; }
    body { margin: 0; display: grid; place-items: center; min-height: 100vh; background: #f7f0e6; font-family: system-ui, sans-serif; }
    img { width: 54mm; height: auto; border-radius: 4mm; box-shadow: 0 8px 24px rgba(0,0,0,0.18); }
    @media print { body { background: white; } img { box-shadow: none; } }
  </style>
</head>
<body>
  <img src="${png}" alt="ID Badge" onload="setTimeout(() => { window.print(); }, 150);" />
</body>
</html>`);
      win.document.close();
    } finally {
      setBusy(false);
    }
  };

  const handleReissue = async () => {
    setBusy(true);
    try {
      await call(reissueEndpoint, "POST", {});
      setConfirmReissue(false);
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    await navigator.clipboard?.writeText(spec.qrPayload).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const divisionDisplay =
    subject.division === "ceo"
      ? t("ARC-CORE · EXECUTIVE ID", "ARC-CORE · ID NG EHEKUTIBO")
      : subject.division === "core"
        ? t("ARC-CORE · OFFICE ID", "ARC-CORE · ID SA OPISINA")
        : t("ARC-VISION · SITE ID", "ARC-VISION · ID SA SITE");

  return (
    <Sheet
      title={subject.division === "vision" ? t("Official Site ID Badge", "Opisyal na Site ID Badge") : t("Official QR ID Badge", "Opisyal na QR ID Badge")}
      onClose={onClose}
      maxWidth="sm:max-w-md"
    >
      <div className="mx-auto max-w-[330px] overflow-hidden rounded-[28px] bg-hero p-4 text-on-hero shadow-xl">
        <div className="mx-auto mb-3 h-1.5 w-14 rounded-full bg-black/35" />
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2.5">
            <Logo size={36} className="[--logo-outline:#0a0806] [--logo-line:#f6ebdc]" />
            <div>
              <p className="text-[14px] font-bold leading-none tracking-tight">{settings.appName}</p>
              <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.16em] text-on-hero/65">
                {divisionDisplay}
              </p>
            </div>
          </div>
          <span className="rounded-full bg-gold/20 px-2 py-0.5 font-mono text-[10px] text-gold">
            {subject.division === "vision" ? spec.employeeNo : settings.stationCode}
          </span>
        </div>

        <div className="mt-3.5 rounded-[22px] bg-[#f7f0e6] p-4 text-center text-[#1c1017]">
          <div className="flex justify-center">
            <Avatar name={spec.name} role={avatarRole} kind={avatarKind} size={64} photo={spec.avatarPhoto} />
          </div>
          <h4 className="mt-2.5 truncate text-[18px] font-bold tracking-tight">{spec.name}</h4>
          <p className="truncate text-[12px] text-[#6a5d64]">{displaySubtitle}</p>
          <div className="mt-2 flex items-center justify-center gap-2">
            {subject.division === "core" && !subject.worker.isCeo && avatarRole ? (
              <RoleTag role={avatarRole} />
            ) : subject.division === "vision" && avatarKind ? (
              <KindTag
                kind={avatarKind}
                label={
                  avatarKind === "supervisor"
                    ? t("Site Manager", "Site Manager")
                    : t("Site Personnel", "Tauhan sa Site")
                }
              />
            ) : (
              <span className="rounded-full bg-[#2e1a28] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#f6ebdc]">
                {translateCoreRole("executive", lang, true)}
              </span>
            )}
            <span className="font-mono text-[10px] text-[#6a5d64]">
              {fmtTime(spec.shiftStart)}–{fmtTime(spec.shiftEnd)}
            </span>
          </div>

          <div className="mx-auto mt-3.5 grid aspect-square w-[196px] place-items-center rounded-2xl border border-[#cdbdaa] bg-[#f7f0e6] p-2">
            {qrUrl ? (
              <img src={qrUrl} alt={t(`QR badge for ${spec.name}`, `QR badge ni ${spec.name}`)} className="h-full w-full object-contain" />
            ) : (
              <span className="font-mono text-[11px] text-[#6a5d64]">{t("Generating QR…", "Ginagawa ang QR…")}</span>
            )}
          </div>

          <p className="mt-3 font-mono text-[16px] font-bold tracking-wider">{spec.employeeNo}</p>
          <p className="mt-0.5 flex items-center justify-center gap-1 font-mono text-[10px] text-[#6a5d64]">
            <ShieldCheck size={11} className="text-[#7a4c0f]" />
            TOKEN {spec.badgeToken.slice(0, 6)} · {enrolled ? t("FACE ENROLLED", "NAKA-ENROLL ANG FACE") : t("AWAITING FACE", "WALANG FACE ID")}
          </p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <PrimaryButton tone="gold" disabled={busy || !qrUrl} onClick={handleDownload}>
          <Download size={16} /> {t("Download PNG", "I-download (PNG)")}
        </PrimaryButton>
        <PrimaryButton tone="hero" disabled={busy || !qrUrl} onClick={handlePrint}>
          <Printer size={16} /> {t("Print Card", "I-print ang Card")}
        </PrimaryButton>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleCopy}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-fg/[0.06] py-2.5 text-[12px] font-medium text-fg/80 hover:bg-fg/10"
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? t("Badge payload copied", "Nakopya ang QR code") : t("Copy QR payload", "Kopyahin ang QR code")}
        </button>

        {canReissue && !confirmReissue && (
          <button
            type="button"
            onClick={() => setConfirmReissue(true)}
            className="flex items-center justify-center gap-1.5 rounded-full bg-clay/15 px-4 py-2.5 text-[12px] font-medium text-clay-ink hover:bg-clay/25"
          >
            <RefreshCw size={13} /> {t("Reissue QR", "Palitan ang QR")}
          </button>
        )}
      </div>

      {confirmReissue && (
        <div className="mt-3 rounded-2xl bg-clay/15 p-3.5 text-[12px]">
          <p className="font-semibold text-clay-ink">{t("Revoke current QR badge?", "Bawiin ang kasalukuyang QR badge?")}</p>
          <p className="mt-0.5 text-fg/75">
            {t(
              `Any previously printed or saved QR card for ${spec.name} will immediately stop working.`,
              `Hindi na gagana agad ang lahat ng lumang QR card ni ${spec.name}.`,
            )}
          </p>
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              onClick={() => setConfirmReissue(false)}
              className="flex-1 rounded-full bg-surface py-2 font-medium ring-1 ring-line"
            >
              {t("Cancel", "Kanselahin")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleReissue}
              className="flex-1 rounded-full bg-clay py-2 font-semibold text-on-hero"
            >
              {t("Reissue now", "Palitan ngayon")}
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
