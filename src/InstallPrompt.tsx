import { useEffect, useState } from "react";
import { Check, Copy, Download, MoreVertical, PlusSquare, Share, Smartphone } from "lucide-react";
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
        aria-label="Install ARC-TRACK app on phone"
        className={cx(
          "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gold/40 bg-gold/20 font-semibold text-gold-ink transition hover:bg-gold/30",
          compact ? "h-9 w-9 sm:w-auto sm:px-3 text-[12.5px]" : "h-10 px-3.5 text-[13px]",
          className,
        )}
      >
        <Smartphone size={compact ? 15 : 14} className="shrink-0" />
        <span className={compact ? "hidden sm:inline" : undefined}>{compact ? "Install" : "Install App"}</span>
      </button>

      {open && (
        <Sheet title="Install ARC-TRACK on Your Phone" onClose={() => setOpen(false)} maxWidth="sm:max-w-md">
          {platform === "ios" ? (
            <div className="space-y-3.5">
              <p className="text-[13px] leading-relaxed text-fg/75">
                Install <strong>ARC-TRACK</strong> to your iPhone or iPad Home Screen for full-screen camera access and instant launch:
              </p>
              <ol className="space-y-2.5">
                <li className="flex items-center gap-3 rounded-2xl bg-surface p-3.5 ring-1 ring-line">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-hero text-gold">
                    <Share size={15} />
                  </span>
                  <div className="text-[13px]">
                    <p className="font-semibold">1. Tap the Share button</p>
                    <p className="text-[12px] text-fg/68">At the bottom center of Safari's toolbar</p>
                  </div>
                </li>
                <li className="flex items-center gap-3 rounded-2xl bg-surface p-3.5 ring-1 ring-line">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-hero text-gold">
                    <PlusSquare size={15} />
                  </span>
                  <div className="text-[13px]">
                    <p className="font-semibold">2. Tap "Add to Home Screen"</p>
                    <p className="text-[12px] text-fg/68">Scroll down the share sheet options</p>
                  </div>
                </li>
                <li className="flex items-center gap-3 rounded-2xl bg-surface p-3.5 ring-1 ring-line">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gold text-on-accent">
                    <Check size={15} />
                  </span>
                  <div className="text-[13px]">
                    <p className="font-semibold">3. Tap "Add" in the top corner</p>
                    <p className="text-[12px] text-fg/68">ARC-TRACK will appear on your Home Screen</p>
                  </div>
                </li>
              </ol>
            </div>
          ) : platform === "android" ? (
            <div className="space-y-3.5">
              <p className="text-[13px] leading-relaxed text-fg/75">
                Install <strong>ARC-TRACK</strong> as a standalone app on your Android phone:
              </p>
              {deferredPromptGlobal ? (
                <PrimaryButton tone="gold" onClick={handleClick}>
                  <Download size={16} /> Tap to Install ARC-TRACK Now
                </PrimaryButton>
              ) : (
                <ol className="space-y-2.5">
                  <li className="flex items-center gap-3 rounded-2xl bg-surface p-3.5 ring-1 ring-line">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-hero text-gold">
                      <MoreVertical size={15} />
                    </span>
                    <div className="text-[13px]">
                      <p className="font-semibold">1. Tap the Chrome menu (⋮)</p>
                      <p className="text-[12px] text-fg/68">Top-right corner of Chrome</p>
                    </div>
                  </li>
                  <li className="flex items-center gap-3 rounded-2xl bg-surface p-3.5 ring-1 ring-line">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gold text-on-accent">
                      <Download size={15} />
                    </span>
                    <div className="text-[13px]">
                      <p className="font-semibold">2. Tap "Install app" or "Add to Home screen"</p>
                      <p className="text-[12px] text-fg/68">Confirm to add ARC-TRACK to your app drawer</p>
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
                    Scan this QR code with your phone's camera to open <strong>ARC-TRACK</strong> on your phone, then tap{" "}
                    <strong>Install App</strong> (Android) or <strong>Share → Add to Home Screen</strong> (iPhone):
                  </p>
                  <div className="mx-auto grid w-52 place-items-center rounded-3xl bg-[#f7f0e6] p-3.5 ring-1 ring-line">
                    <img src={qrUrl} alt="Open on phone QR" className="h-full w-full object-contain" />
                  </div>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="flex w-full items-center justify-center gap-1.5 rounded-full bg-fg/[0.07] py-2.5 text-[12px] font-medium hover:bg-fg/12"
                  >
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? "Link copied!" : "Copy mobile link"}
                  </button>
                </>
              ) : (
                <div className="space-y-3 rounded-2xl bg-surface p-4 text-[13px] ring-1 ring-line">
                  <p className="font-semibold">Opening on your physical phone</p>
                  <p className="leading-relaxed text-fg/75">
                    Mobile browsers require a public <strong>https://</strong> URL to enable live camera verification and Home Screen PWA installation.
                  </p>
                  <ul className="list-disc space-y-1.5 pl-4 text-[12px] text-fg/72">
                    <li>
                      <strong>GitHub Pages / Static HTTPS:</strong> Publish the repo to open the <code>https://</code> link directly on your iPhone or Android and tap <strong>Install App</strong>.
                    </li>
                    <li>
                      <strong>Full-Stack Cloud Server:</strong> Run <code>pnpm build && pnpm start</code> on Render, Railway, or Fly.io with PostgreSQL for shared multi-device syncing.
                    </li>
                  </ul>
                </div>
              )}

              {deferredPromptGlobal && (
                <PrimaryButton tone="gold" onClick={handleClick}>
                  <Download size={16} /> Install Desktop App
                </PrimaryButton>
              )}
            </div>
          )}
        </Sheet>
      )}
    </>
  );
}
