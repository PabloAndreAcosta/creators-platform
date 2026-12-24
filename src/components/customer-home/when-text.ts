import { getLocale, getTranslations } from "next-intl/server";
import { eveningDates } from "@/lib/app-start/dates";
import type { When } from "@/lib/customer-home/home";

/** "i kväll", "torsdag", "7 januari" på besökarens språk. Delas av publikens och kreatörens startsida. */
export async function whenText() {
  const t = await getTranslations("customerHome.when");
  const { day } = eveningDates(await getLocale());
  const name = (w: When) =>
    w.kind === "weekday"
      ? day(w.date, { weekday: "long" })
      : w.kind === "date"
        ? day(w.date, { day: "numeric", month: "long" })
        : null;
  return {
    /** "i kväll", "på torsdag", "den 7 januari" */
    inSentence: (w: When) => {
      const n = name(w);
      return n === null ? t(w.kind) : t(w.kind, { day: n });
    },
    /** "i kväll", "torsdag", "7 januari" */
    bare: (w: When) => name(w) ?? t(w.kind),
  };
}
