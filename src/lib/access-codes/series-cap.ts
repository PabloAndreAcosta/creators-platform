// Seriebrett tak för stående seriekoder (series_access_codes.max_uses_total).
// Databasen är sanningen och låser atomiskt (redeem_access_code /
// consume_access_code via series_code_cap_reached). Här bor bara de rena
// delarna som rutten och kodlistan delar: radtypen från RPC:n
// series_code_usage och besluten som läses ur den.

/** En rad från RPC:n `series_code_usage(p_listing, p_code?)`. */
export interface SeriesCodeUsage {
  code: string;
  /** null = inget serietak (max_uses gäller per kväll, som en stående fribiljett). */
  max_uses_total: number | null;
  /** used_count summerat över alla kvällar i serien. */
  used_total: number;
}

/** Är serietaket nått? Koder utan tak (null) når det aldrig. */
export function isSeriesCapReached(row: SeriesCodeUsage | null | undefined): boolean {
  if (!row || row.max_uses_total === null || row.max_uses_total === undefined) return false;
  return (row.used_total ?? 0) >= row.max_uses_total;
}

/** Slå upp seriens rad för en kod, med samma normalisering som databasen (upper(btrim())). */
export function findSeriesUsage(
  rows: SeriesCodeUsage[] | null | undefined,
  code: string,
): SeriesCodeUsage | undefined {
  const key = code.trim().toUpperCase();
  return (rows ?? []).find((r) => r.code.trim().toUpperCase() === key);
}

/** Karta kod → rad, bara för koder som har ett serietak (för kodlistan). */
export function cappedSeriesUsageByCode(
  rows: SeriesCodeUsage[] | null | undefined,
): Record<string, { used: number; max: number }> {
  const out: Record<string, { used: number; max: number }> = {};
  for (const r of rows ?? []) {
    if (r.max_uses_total === null || r.max_uses_total === undefined) continue;
    out[r.code.trim().toUpperCase()] = { used: r.used_total ?? 0, max: r.max_uses_total };
  }
  return out;
}
