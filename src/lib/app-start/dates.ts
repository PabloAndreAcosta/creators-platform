const DATE_LOCALES: Record<string, string> = { sv: "sv-SE", en: "en-GB", es: "es-ES" };

/** Datum och klockslag på appens startskärm och i listan, på besökarens språk. */
export function eveningDates(locale: string) {
  const dateLocale = DATE_LOCALES[locale] ?? "en-GB";
  const day = (date: string, opts: Intl.DateTimeFormatOptions) =>
    new Date(`${date}T12:00:00Z`).toLocaleDateString(dateLocale, { timeZone: "Europe/Stockholm", ...opts });
  const capitalize = (raw: string) => raw.charAt(0).toUpperCase() + raw.slice(1);
  return {
    day,
    /** "Torsdag 7 januari" */
    full: (date: string) => capitalize(day(date, { weekday: "long", day: "numeric", month: "long" })),
    /** Klockslaget skrivs med punkt på svenska, kolon på de andra språken. */
    clock: (time: string) => (locale === "sv" ? time.replace(":", ".") : time),
    /** "Januari 2027" för "2027-01". */
    month: (yyyyMm: string) => capitalize(day(`${yyyyMm}-15`, { month: "long", year: "numeric" })),
  };
}
