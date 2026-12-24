"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Share } from "lucide-react";
import { isNativeApp } from "@/lib/native";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// "Lägg Usha på hemskärmen" i landningssidans prisruta. Öppnar webbläsarens egen
// installationsruta på Android/Chrome och visar stegen på iPhone och i övriga.
export function LandingInstall({ className }: { className: string }) {
  const t = useTranslations("landing.install");
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone || isNativeApp()) {
      setInstalled(true);
      return;
    }
    setIsIOS(/iphone|ipad|ipod/i.test(window.navigator.userAgent));
    const handler = (e: Event) => {
      e.preventDefault();
      setPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  if (installed) return null;

  async function handleInstall() {
    if (prompt) {
      prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === "accepted") setPrompt(null);
      return;
    }
    setShowHelp((v) => !v);
  }

  return (
    <div className="flex flex-col gap-3">
      <button type="button" onClick={handleInstall} aria-expanded={prompt ? undefined : showHelp} className={className}>
        {t("homeScreenCta")}
      </button>
      {showHelp && (
        <p role="status" className="flex items-start gap-1.5 text-sm text-[var(--usha-muted)]">
          <Share size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          {isIOS ? t("iosHelp") : t("otherHelp")}
        </p>
      )}
    </div>
  );
}
