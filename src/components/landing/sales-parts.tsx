import type { ReactNode } from "react";
import { GOLD_TEXT, H2 } from "./styles";

/** Delarna som /for-kreatorer och /for-platser delar. Texterna kommer färdigöversatta från sidan. */

export function SalesHero({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <div>
      <h1 className="text-balance text-[38px] font-bold leading-[1.05] tracking-[-0.025em] sm:text-5xl lg:text-6xl">
        {title}
      </h1>
      <p className="mt-3 text-pretty text-[17px] leading-normal text-[var(--usha-muted)] lg:mt-6 lg:max-w-lg lg:text-xl">
        {lead}
      </p>
      <div className="mt-8 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap lg:mt-10">{children}</div>
    </div>
  );
}

export function NumberedRows({ title, items }: { title: string; items: { title: string; body: string }[] }) {
  return (
    <section>
      <h2 className={H2}>{title}</h2>
      <ol className="mt-3 lg:mt-8 lg:grid lg:grid-cols-3 lg:gap-6">
        {items.map((it, i) => (
          <li key={it.title} className="flex gap-4 border-t border-[var(--usha-border)] py-3.5 lg:flex-col lg:gap-4 lg:py-7">
            <span aria-hidden="true" className={`w-5 flex-none text-[22px] font-bold leading-tight lg:text-4xl ${GOLD_TEXT}`}>
              {i + 1}
            </span>
            <div>
              <h3 className="text-base font-semibold lg:text-xl">{it.title}</h3>
              <p className="mt-0.5 text-[15px] text-[var(--usha-muted)] lg:mt-1.5 lg:text-base">{it.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
