/**
 * Samma tolkning som PostgRESTs ilike: * och % är vad som helst, _ är ett
 * tecken, omvänt snedstreck gör nästa tecken bokstavligt. Provat mot den
 * riktiga tjänsten 2026-12-24.
 */
export function ilikeMatches(value: unknown, pattern: string): boolean {
  if (value == null) return false;
  let re = "";
  const p = pattern.replace(/\*/g, "%");
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "\\" && i + 1 < p.length) re += p[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    else if (c === "%") re += ".*";
    else if (c === "_") re += ".";
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "is").test(String(value));
}
