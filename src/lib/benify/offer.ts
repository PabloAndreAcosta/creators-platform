/**
 * Ushas erbjudande i Benifex (f.d. Benify): "Usha – The Lab", id 47921.
 *
 * Köpet sker i Benifex-portalen med den anställdas friskvårdsbidrag. Benifex
 * mejlar ordern till oss och kortet utfärdas på /app/benify. Därför är det
 * här bara en länk ut, ingen betalning på usha.se.
 *
 * Bara klippkort som finns i Benifex får visa länken. Benifex och Epassi har
 * samma kort (de friskvårdsflaggade, is_wellness_eligible), aldrig enstaka
 * kvällar. Flaggan sätts bara av admin, och alla flaggade kort är Ushas egna.
 */
export const BENIFEX_OFFER_ID = "47921";

export const BENIFEX_OFFER_URL = `https://www.benify.com/fps/goTo/global?goToPage=*benefit***${BENIFEX_OFFER_ID}`;

/** Visa Benifex-vägen för ett klippkort? Samma villkor som Epassi. */
export function showBenifex(pass: { wellness?: boolean | null; price?: number | null } | null | undefined): boolean {
  return !!pass?.wellness && (pass.price ?? 0) > 0;
}
