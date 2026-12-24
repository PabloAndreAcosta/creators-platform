/**
 * Exakt jämförelse av en mejladress i en databasfråga, oavsett stora och små
 * bokstäver.
 *
 * Gamla gästrader är sparade som de skrevs, så frågan måste bortse från
 * skiftläget. PostgREST har ingen sådan likhet; närmast är ilike, som också
 * tolkar vissa tecken som mönster. Understreck är vanligt i adresser, så
 * värdet måste alltid gå genom den här funktionen:
 *
 *   .ilike("guest_email", escapeLike(email))
 *
 * Testet i __tests__/match.test.ts faller om ett anrop saknar den.
 *
 * Asterisk är PostgRESTs eget tecken för "vad som helst" och går inte att
 * skriva bokstavligt. Med omvänt snedstreck framför blir det ett procenttecken,
 * så en adress med asterisk hittar ingenting, i stället för att hitta fel.
 */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_*]/g, (c) => `\\${c}`);
}
