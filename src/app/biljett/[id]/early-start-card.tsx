"use client";

import { useState, useTransition } from "react";
import { Loader2, Play } from "lucide-react";

export interface EarlyStartLabels {
  title: string;
  lead: string;
  open: string;
  confirm: string;
  cancel: string;
  done: string;
  failed: string;
  emailLabel: string;
  emailMismatch: string;
}

/**
 * "Börja använda kortet nu" för kort köpta via Benify eller Epassi
 * (2 kap. 15 § p. 3). Två steg, så att begäran är uttrycklig.
 */
export default function EarlyStartCard({
  bookingId,
  locale,
  labels,
  initialEmail,
  requestedAt: initial,
}: {
  bookingId: string;
  locale: string;
  labels: EarlyStartLabels;
  /** Köparens adress när den är känd; den måste stämma för att begäran ska gå igenom. */
  initialEmail: string;
  requestedAt?: string | null;
}) {
  const [step, setStep] = useState<"idle" | "confirm">("idle");
  const [requestedAt, setRequestedAt] = useState(initial ?? null);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState(initialEmail);
  const [isPending, startTransition] = useTransition();

  if (requestedAt) {
    const intl = locale === "en" ? "en-GB" : locale === "es" ? "es-ES" : "sv-SE";
    const when = new Date(requestedAt).toLocaleString(intl, {
      timeZone: "Europe/Stockholm",
      dateStyle: "long",
      timeStyle: "short",
    });
    return (
      <div className="rounded-2xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-5 text-xs text-[var(--usha-muted)]">
        {labels.done.replace("{when}", when)}
      </div>
    );
  }

  function submit() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await fetch("/api/bookings/early-start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bookingId, email, confirm: true }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.ok) {
          setError(json.error === "emailMismatch" ? labels.emailMismatch : labels.failed);
          return;
        }
        setRequestedAt(json.requestedAt);
      } catch {
        setError(labels.failed);
      }
    });
  }

  return (
    <div className="rounded-2xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-5 text-sm">
      <p className="font-medium">{labels.title}</p>
      <p className="mt-1 text-xs leading-relaxed text-[var(--usha-muted)]">{labels.lead}</p>
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
      {step === "idle" ? (
        <button
          type="button"
          onClick={() => setStep("confirm")}
          className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[var(--usha-border)] px-4 py-2 text-xs font-semibold transition hover:border-[var(--usha-gold)]/50"
        >
          <Play size={13} />
          {labels.open}
        </button>
      ) : (
        <div className="mt-4 space-y-3">
          <label className="block text-xs text-[var(--usha-muted)]">
            {labels.emailLabel}
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              className="mt-1 w-full rounded-lg border border-[var(--usha-border)] bg-[var(--usha-black)] px-3 py-2 text-sm text-[var(--usha-white)]"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={submit}
              disabled={isPending || !email.includes("@")}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[var(--usha-gold)] to-[var(--usha-accent)] px-4 py-2 text-xs font-bold text-black transition hover:opacity-90 disabled:opacity-50"
            >
              {isPending && <Loader2 size={13} className="animate-spin" />}
              {labels.confirm}
            </button>
            <button
              type="button"
              onClick={() => setStep("idle")}
              disabled={isPending}
              className="rounded-full border border-[var(--usha-border)] px-4 py-2 text-xs font-medium transition hover:border-[var(--usha-gold)]/40 disabled:opacity-50"
            >
              {labels.cancel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
