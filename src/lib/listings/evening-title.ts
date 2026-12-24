import { isCancelled } from "@/lib/entrance/door-link";

/**
 * Titlarna bär både namn och innehåll: "The Lab Torsdag – Practica (Kizomba …)".
 * På en rad i en lista räcker namnet; resten blir underrad där det finns plats.
 * En inställd kväll delas aldrig, så att INSTÄLLT inte kan tappas bort.
 */
export function splitEveningTitle(title: string): { name: string; detail: string | null } {
  const t = title.trim();
  if (isCancelled(t)) return { name: t, detail: null };
  const m = /^(.+?)\s+[–—]\s+(.+)$/.exec(t);
  return m ? { name: m[1].trim(), detail: m[2].trim() } : { name: t, detail: null };
}
