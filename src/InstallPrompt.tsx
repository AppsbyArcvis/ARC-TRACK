import { useEffect, useState } from "react";
import { Check, Copy, Download, MoreVertical, PlusSquare, Share, Smartphone } from "lucide-react";
import { useLang } from "./i18n";
import { generateQrDataUrl } from "./qr";
import { PrimaryButton, Sheet, cx } from "./ui";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferredPromptGlobal: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPromptGlobal = e as BeforeInstallPromptEvent;
    listeners.forEach((fn) => fn());
  });
  window.addEventListener("appinstalled", () => {
    deferredPromptGlobal = null;
    listeners.forEach((fn) => fn());
  });
}

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    Boolean((window.navigator as unknown as { standalone?: boolean }).standalone)
  );
}

function detectPlatform(): "ios" | "android" | "desktop" {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) {
    return "ios";
  }
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

export function InstallAppButton({ compact = false, className }: { compact?: boolean; className?: string }) {
  const { t } = useLang();
  const [standalone, setStandalone] = useState(isStandaloneMode);
  const [, setTick] = useState(0);
  const [open, setOpen] = useState(false);
  const [qrUrl, setQrUrl] = useState("");
  const [copied, setCopied] = useState(false);

  const platform = detectPlatform();
  const currentUrl = typeof window !== "undefined" ? window.location.href : "";
  const isLocalhost = typeof window !== "undefined" && /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);

  useEffect(() => {
    const update = () => {
      setStandalone(isStandaloneMode());
      setTick((n) => n + 1);
    };
    listeners.add(update);
    return () => {
      listeners.delete(update);
    };
  }, []);

  useEffect(() => {
    if (!open || isLocalhost || !currentUrl) return;
    generateQrDataUrl(currentUrl, 360).then(setQrUrl).catch(() => {});
  }, [open, isLocalhost, currentUrl]);

  if (standalone) return null;

  const handleClick = async () => {
    if (deferredPromptGlobal) {
      await deferredPromptGlobal.prompt();
      const choice = await deferredPromptGlobal.userChoice;
      if (choice.outcome === "accepted") {
        deferredPromptGlobal = null;
        return;
      }
    }
    setOpen(true);
  };

  const handleCopy = async () => {
    await navigator.clipboard?.writeText(currentUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label={t("Install ARC-TRACK app on phone", "I-install ang ARC-TRACK sa telepono")}
        className={cx(
          "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-gold/40 bg-gold/20 font-semibold text-gold-ink transition hover:bg-gold/30",
          compact ? "h-9 w-9 sm:w-auto sm:px-3 text-[12.5px]" : "h-10 px-3.5 text-[13px]",
          className,
        )}
      >
        <Smartphone size={compact ? 15 : 14} className="shrink-0" />
        <span className={compact ? "hidden sm:inline" : undefined}>
          {compact ? t("Install", "I-install") : t("Install App", "I-install ang App")}
        </span>
      </button>

      {open && (
        <Sheet title={t("Install ARC-TRACK on Your Phone", "I-install ang ARC-TRACK sa Telepono")} onClose={() => setOpen(false)} maxWidth="sm:max-w-md">
          {platform === "ios" ? (
            <div className="space-y-3.5">
              <p className="text-[13px] leading-relaxed text-fg/75">
                {t("Install", "I-install ang")} <strong>ARC-TRACK</strong>{" "}
                {t(
                  "to your iPhone or iPad Home Screen for full-screen camera access and instant launch:",
                  "sa Home Screen ng iyong iPhone o iPad para sa full-screen camera at mabilis na pagbubukas:",
                )}
              </p>
              <ol className="space-y-2.5">
                <li className="flex items-center gap-3 rounded-2xl bg-surface p-3.5 ring-1 ring-line">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-hero text-gold">
                    <Share size={15} />
                  </span>
                  <div className="text-[13px]">
                    <p className="font-semibold">{t("1. Tap the Share button", "1. Pindutin ang Share button")}</p>
                    <p className="text-[12px] text-fg/68">{t("At the bottom center of Safari's toolbar", "Sa gitnang ibaba ng toolbar ng Safari")}</p>
                  </div>
                </li>
                <li className="flex items-center gap-3 rounded-2xl bg-surface p-3.5 ring-1 ring-line">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-hero text-gold">
                    <PlusSquare size={15} />
                  </span>
                  <div className="text-[13px]">
                    <p className="font-semibold">{t('2. Tap "Add to Home Screen"', '2. Pindutin ang "Add to Home Screen"')}</p>
                    <p className="text-[12px] text-fg/68">{t("Scroll down the share sheet options", "Mag-scroll pababa sa mga opsyon ng share sheet")}</p>
                  </div>
                </li>
                <li className="flex items-center gap-3 rounded-2xl bg-surface p-3.5 ring-1 ring-line">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gold text-on-accent">
                    <Check size={15} />
                  </span>
                  <div className="text-[13px]">
                    <p className="font-semibold">{t('3. Tap "Add" in the top corner', '3. Pindutin ang "Add" sa itaas')}</p>
                    <p className="text-[12px] text-fg/68">{t("ARC-TRACK will appear on your Home Screen", "Lilitaw ang ARC-TRACK sa iyong Home Screen")}</p>
                  </div>
                </li>
              </ol>
            </div>
          ) : platform === "android" ? (
            <div className="space-y-3.5">
              <p className="text-[13px] leading-relaxed text-fg/75">
                {t("Install", "I-install ang")} <strong>ARC-TRACK</strong>{" "}
                {t("as a standalone app on your Android phone:", "bilang hiwalay na app sa iyong Android phone:")}
              </p>
              {deferredPromptGlobal ? (
                <PrimaryButton tone="gold" onClick={handleClick}>
                  <Download size={16} /> {t("Tap to Install ARC-TRACK Now", "Pindutin para I-install Ngayon")}
                </PrimaryButton>
              ) : (
                <ol className="space-y-2.5">
                  <li className="flex items-center gap-3 rounded-2xl bg-surface p-3.5 ring-1 ring-line">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-hero text-gold">
                      <MoreVertical size={15} />
                    </span>
                    <div className="text-[13px]">
                      <p className="font-semibold">{t("1. Tap the Chrome menu (⋮)", "1. Pindutin ang menu ng Chrome (⋮)")}</p>
                      <p className="text-[12px] text-fg/68">{t("Top-right corner of Chrome", "Sa kanang itaas na sulok ng Chrome")}</p>
                    </div>
                  </li>
                  <li className="flex items-center gap-3 rounded-2xl bg-surface p-3.5 ring-1 ring-line">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gold text-on-accent">
                      <Download size={15} />
                    </span>
                    <div className="text-[13px]">
                      <p className="font-semibold">
                        {t('2. Tap "Install app" or "Add to Home screen"', '2. Pindutin ang "Install app" o "Add to Home screen"')}
                      </p>
                      <p className="text-[12px] text-fg/68">
                        {t("Confirm to add ARC-TRACK to your app drawer", "Kumpirmahin upang idagdag ang ARC-TRACK sa iyong telepono")}
                      </p>
                    </div>
                  </li>
                </ol>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {!isLocalhost && qrUrl ? (
                <>
                  <p className="text-[13px] leading-relaxed text-fg/75">
                    {t("Scan this QR code with your phone's camera to open", "I-scan ang QR code na ito gamit ang camera ng telepono upang buksan ang")}{" "}
                    <strong>ARC-TRACK</strong>{" "}
                    {t("on your phone, then tap", "sa iyong telepono, at pindutin ang")}{" "}
                    <strong>{t("Install App", "I-install ang App")}</strong> (Android) {t("or", "o")}{" "}
                    <strong>Share → Add to Home Screen</strong> (iPhone):
                  </p>
                  <div className="mx-auto grid w-52 place-items-center rounded-3xl bg-[#f7f0e6] p-3.5 ring-1 ring-line">
                    <img src={qrUrl} alt={t("Open on phone QR", "Buksan sa telepono QR")} className="h-full w-full object-contain" />
                  </div>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="flex w-full items-center justify-center gap-1.5 rounded-full bg-fg/[0.07] py-2.5 text-[12px] font-medium hover:bg-fg/12"
                  >
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? t("Link copied!", "Nakopya ang link!") : t("Copy mobile link", "Kopyahin ang link")}
                  </button>
                </>
              ) : (
                <div className="space-y-3 rounded-2xl bg-surface p-4 text-[13px] ring-1 ring-line">
                  <p className="font-semibold">{t("Opening on your physical phone", "Pagbubukas sa iyong telepono")}</p>
                  <p className="leading-relaxed text-fg/75">
                    {t(
                      "Mobile browsers require a public https:// URL to enable live camera verification and Home Screen PWA installation.",
                      "Kailangan ng mga mobile browser ng pampublikong https:// URL para gumana ang live camera verification at pag-install sa Home Screen.",
                    )}
                  </p>
                  <ul className="list-disc space-y-1.5 pl-4 text-[12px] text-fg/72">
                    <li>
                      <strong>{t("Static HTTPS Hosting:", "Static HTTPS Hosting:")}</strong>{" "}
                      {t(
                        "Publish the app to open the https:// link directly on your iPhone or Android and tap Install App.",
                        "I-publish ang app upang buksan ang https:// link sa iyong iPhone o Android at pindutin ang I-install ang App.",
                      )}
                    </li>
                    <li>
                      <strong>{t("Full-Stack Cloud Server:", "Full-Stack Cloud Server:")}</strong>{" "}
                      {t(
                        "Run pnpm build && pnpm start on Render, Railway, or Fly.io with PostgreSQL for shared multi-device syncing.",
                        "Patakbuhin ang pnpm build && pnpm start sa Render, Railway, o Fly.io gamit ang PostgreSQL para sa syncing sa maraming device.",
                      )}
                    </li>
                  </ul>
                </div>
              )}

              {deferredPromptGlobal && (
                <PrimaryButton tone="gold" onClick={handleClick}>
                  <Download size={16} /> {t("Install Desktop App", "I-install sa Computer")}
                </PrimaryButton>
              )}
            </div>
          )}
        </Sheet>
      )}
    </>
  );
}
