import type { ReactNode } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Calendar, Ticket, User } from "lucide-react";
import UschjaLogo from "@/components/UschjaLogo";
import { GOLD_TEXT } from "@/components/landing/styles";
import { authUrlWithNext } from "@/lib/auth/next-path";
import { NATIVE_START_PATH } from "@/lib/cache/native-start";

/** Appens huvud och bottenmeny för den som inte är inloggad: /start och /start/kvallar. */
export async function AppStartShell({ children }: { children: ReactNode }) {
  const t = await getTranslations("appStart");
  const tabs = [
    { href: NATIVE_START_PATH, label: t("navEvenings"), icon: Calendar, active: true },
    { href: authUrlWithNext("/login", "/app/tickets"), label: t("navTickets"), icon: Ticket, active: false },
    { href: authUrlWithNext("/login", "/app/profile"), label: t("navProfile"), icon: User, active: false },
  ];

  return (
    <div className="flex min-h-[100dvh] flex-col pt-[env(safe-area-inset-top,0px)]">
      <header className="mx-auto flex w-full max-w-2xl items-center justify-between px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <UschjaLogo size={36} />
          <span className="text-[17px] font-bold">Usha Platform</span>
        </div>
        <Link href="/login" className="flex min-h-[44px] items-center pl-4 text-[15px] font-medium">
          {t("login")}
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-7 px-5 pb-[calc(7rem+env(safe-area-inset-bottom,0px))] pt-1">
        {children}
      </main>

      <nav
        aria-label={t("navLabel")}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--usha-border)] bg-[var(--usha-black)] pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]"
      >
        <div className="mx-auto flex max-w-2xl px-1.5 pt-1.5">
          {tabs.map(({ href, label, icon: Icon, active }) => (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-[52px] flex-1 flex-col items-center justify-center gap-1 text-xs ${
                active ? `font-medium ${GOLD_TEXT}` : "text-[var(--usha-muted)]"
              }`}
            >
              <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
              {label}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
