"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import QRCode from "qrcode";
import { ShieldCheck, Smartphone, QrCode } from "lucide-react";
import { AuthBrand } from "@/components/auth-brand";

type Launch = "qr" | "app";
type Phase = "running" | "failed" | "expired" | "done";

const COLLECT_MS = 2000;
const QR_MS = 1000;

function isMobileDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/**
 * Legitimering med BankID direkt mot BankID (BANKID_PROVIDER=direct).
 * Ordern startades av /api/auth/bankid/start; här visas den animerade
 * QR-koden (dator) eller knappen som öppnar BankID-appen (samma enhet), och
 * sidan frågar /collect var 2:a sekund tills BankID är klart.
 * BankID-appen skickar tillbaka hit med ?n=<nonce> när den är klar.
 */
export default function LegitimeraPage() {
  const t = useTranslations("bankidDirect");
  const searchParams = useSearchParams();
  const nonce = searchParams.get("n");

  const [launch, setLaunch] = useState<Launch | null>(null);
  const [phase, setPhase] = useState<Phase>("running");
  const [hintKey, setHintKey] = useState<string>("hintInProgress");
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [appUrl, setAppUrl] = useState<string | null>(null);
  const [redirect, setRedirect] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const collecting = useRef(false);
  const stopped = useRef(false);

  // Tillbaka från BankID-appen (nonce) eller mobil → appen; annars QR-kod.
  useEffect(() => {
    setLaunch(nonce || isMobileDevice() ? "app" : "qr");
  }, [nonce]);

  const loadOrder = useCallback(async () => {
    const res = await fetch("/api/auth/bankid/direct/order", { cache: "no-store" }).catch(() => null);
    if (!res) return;
    if (res.status === 404) {
      if (!stopped.current) {
        stopped.current = true;
        setPhase("expired");
      }
      return;
    }
    const data = (await res.json().catch(() => null)) as { qr?: string; autoStartUrl?: string } | null;
    if (!data) return;
    if (data.autoStartUrl) setAppUrl(data.autoStartUrl);
    if (data.qr) {
      const img = await QRCode.toDataURL(data.qr, { margin: 1, width: 240, errorCorrectionLevel: "L" }).catch(() => null);
      if (img) setQrImage(img);
    }
  }, []);

  // QR-koden byts varje sekund medan den visas; länken till appen hämtas en gång.
  useEffect(() => {
    if (!launch || phase !== "running") return;
    loadOrder();
    if (launch !== "qr") return;
    const id = setInterval(loadOrder, QR_MS);
    return () => clearInterval(id);
  }, [launch, phase, loadOrder]);

  const collect = useCallback(async () => {
    if (collecting.current || stopped.current || !launch) return;
    collecting.current = true;
    try {
      const res = await fetch("/api/auth/bankid/direct/collect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ launch, nonce }),
      }).catch(() => null);
      const data = res ? ((await res.json().catch(() => null)) as { status?: string; hintKey?: string; redirect?: string } | null) : null;
      if (!data || stopped.current) return;
      if (data.hintKey) setHintKey(data.hintKey);
      if (data.status === "complete" && data.redirect) {
        stopped.current = true;
        setPhase("done");
        window.location.href = data.redirect;
      } else if (data.status === "failed") {
        stopped.current = true;
        setRedirect(data.redirect ?? null);
        setPhase("failed");
      }
    } finally {
      collecting.current = false;
    }
  }, [launch, nonce]);

  useEffect(() => {
    if (!launch || phase !== "running") return;
    collect();
    const id = setInterval(collect, COLLECT_MS);
    return () => clearInterval(id);
  }, [launch, phase, collect]);

  async function cancel() {
    setBusy(true);
    stopped.current = true;
    const res = await fetch("/api/auth/bankid/direct/cancel", { method: "POST" }).catch(() => null);
    const data = res ? ((await res.json().catch(() => null)) as { redirect?: string } | null) : null;
    window.location.href = data?.redirect || "/login";
  }

  const primaryClass =
    "flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[var(--usha-gold)] to-[var(--usha-accent)] py-3 text-sm font-bold text-black transition hover:opacity-90 disabled:opacity-50";
  const secondaryClass =
    "flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--usha-border)] py-3 text-sm transition hover:border-[var(--usha-gold)] disabled:opacity-50";

  return (
    <div className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <AuthBrand />
          <h1 className="text-2xl font-bold">{t("title")}</h1>
        </div>

        {phase === "expired" ? (
          <div className="space-y-4 text-center">
            <p className="text-sm text-[var(--usha-muted)]">{t("expired")}</p>
            <a href="/login" className={primaryClass}>
              <ShieldCheck size={16} /> {t("startOver")}
            </a>
          </div>
        ) : phase === "failed" ? (
          <div className="space-y-4 text-center">
            <p role="alert" className="text-sm text-red-400">{t(hintKey)}</p>
            <a href={redirect || "/login"} className={primaryClass}>
              {t("back")}
            </a>
          </div>
        ) : (
          <div className="space-y-5 text-center">
            {launch === "qr" ? (
              <>
                <div className="mx-auto flex h-[240px] w-[240px] items-center justify-center rounded-xl bg-white p-2">
                  {qrImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={qrImage} alt={t("qrAlt")} width={224} height={224} />
                  ) : (
                    <span className="text-xs text-black/60">{t("loading")}</span>
                  )}
                </div>
                <p aria-live="polite" className="text-sm text-[var(--usha-muted)]">{t(hintKey)}</p>
                {appUrl && (
                  <a href={appUrl} onClick={() => setLaunch("app")} className={secondaryClass}>
                    <Smartphone size={16} /> {t("openOnThisDevice")}
                  </a>
                )}
              </>
            ) : (
              <>
                {!nonce && (
                  <a href={appUrl ?? undefined} aria-disabled={!appUrl} className={primaryClass}>
                    <ShieldCheck size={16} /> {t("openApp")}
                  </a>
                )}
                <p aria-live="polite" className="text-sm text-[var(--usha-muted)]">{t(hintKey)}</p>
                <button type="button" onClick={() => setLaunch("qr")} className={secondaryClass}>
                  <QrCode size={16} /> {t("useOtherDevice")}
                </button>
              </>
            )}
            <button type="button" onClick={cancel} disabled={busy || phase === "done"} className="text-sm text-[var(--usha-muted)] hover:underline">
              {t("cancel")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
