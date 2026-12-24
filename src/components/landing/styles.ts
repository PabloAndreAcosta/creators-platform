/** Startsidans och säljsidornas gemensamma klasser. Färgerna är sajtens egna tokens. */
export const PRIMARY =
  "flex min-h-[50px] items-center justify-center rounded-xl bg-[var(--usha-gold)] px-6 text-center text-base font-semibold text-[#17120a] transition hover:opacity-90";
export const SECONDARY =
  "flex min-h-[50px] items-center justify-center rounded-xl border border-[color:color-mix(in_srgb,var(--usha-white)_35%,transparent)] px-6 text-center text-base font-semibold text-[var(--usha-white)] transition hover:border-[var(--usha-gold)]";
// Guldet är för ljust som text på vit botten (ca 2,9:1). Inblandad
// förgrundsfärg gör det mörkare i ljust läge och ljusare i mörkt.
export const GOLD_TEXT = "text-[color:color-mix(in_srgb,var(--usha-gold)_70%,var(--usha-white))]";
export const CARD = "rounded-[18px] bg-[var(--usha-card)] ring-1 ring-[var(--usha-border)]";
export const H2 = "text-xl font-semibold tracking-[-0.01em] lg:text-3xl";
/** Sidans spalt under den fasta toppmenyn. */
export const PAGE = "mx-auto flex max-w-6xl flex-col gap-10 px-5 pb-14 pt-[88px] sm:px-6 lg:gap-24 lg:pb-28 lg:pt-32";
