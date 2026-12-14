/**
 * Epassi: Ushas anläggning i Epassi-appen.
 *
 * Med ett anläggnings-id kan köpboxen visa "Öppna Epassi" som går rakt till
 * The Lab i Epassi i stället för att kunden ska söka själv. Tomt = ingen
 * knapp, bara instruktionen att söka på The Lab.
 *
 * Lämnas tomt tills id:t är bekräftat i Epassis leverantörsportal. Ett fel id
 * skickar kunden till fel anläggning, och då kan köpet inte matchas.
 */
export const EPASSI_SITE_ID = "";

/** Länken till anläggningen i Epassi, eller null när id:t inte är satt. */
export function epassiSiteUrl(siteId: string = EPASSI_SITE_ID): string | null {
  const id = siteId.trim();
  if (!/^\d+$/.test(id)) return null;
  return `https://services.epassi.se/ui/merchant-search/site/${id}`;
}
