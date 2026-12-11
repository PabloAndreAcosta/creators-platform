import { describe, it, expect } from "vitest";
import { isSeriesCapReached, findSeriesUsage, cappedSeriesUsageByCode, type SeriesCodeUsage } from "./series-cap";

const rows: SeriesCodeUsage[] = [
  { code: "GRATTIS HANEN", max_uses_total: 1, used_total: 0 },
  { code: "SHEIDA-K4M9", max_uses_total: 1, used_total: 1 },
  { code: "NICOLAS-A7K2", max_uses_total: null, used_total: 9 },
];

describe("isSeriesCapReached", () => {
  it("nekar inte en engångskod som inte använts i serien", () => {
    expect(isSeriesCapReached(rows[0])).toBe(false);
  });
  it("nekar en engångskod som redan använts en kväll i serien", () => {
    expect(isSeriesCapReached(rows[1])).toBe(true);
  });
  it("stående fribiljett utan serietak når aldrig taket", () => {
    expect(isSeriesCapReached(rows[2])).toBe(false);
    expect(isSeriesCapReached({ code: "X", max_uses_total: null, used_total: 10_000 })).toBe(false);
  });
  it("kod som inte är seriekod (ingen rad) påverkas inte", () => {
    expect(isSeriesCapReached(undefined)).toBe(false);
    expect(isSeriesCapReached(null)).toBe(false);
  });
  it("räknar över taket som nått (t.ex. efter manuell ändring)", () => {
    expect(isSeriesCapReached({ code: "X", max_uses_total: 2, used_total: 3 })).toBe(true);
    expect(isSeriesCapReached({ code: "X", max_uses_total: 2, used_total: 1 })).toBe(false);
  });
});

describe("findSeriesUsage", () => {
  it("normaliserar som databasen (upper + trim)", () => {
    expect(findSeriesUsage(rows, "  grattis hanen ")?.code).toBe("GRATTIS HANEN");
    expect(findSeriesUsage(rows, "sheida-k4m9")?.used_total).toBe(1);
  });
  it("ger undefined för okänd kod och tom lista", () => {
    expect(findSeriesUsage(rows, "OKÄND")).toBeUndefined();
    expect(findSeriesUsage(null, "X")).toBeUndefined();
  });
});

describe("cappedSeriesUsageByCode", () => {
  it("tar bara med koder med serietak", () => {
    expect(cappedSeriesUsageByCode(rows)).toEqual({
      "GRATTIS HANEN": { used: 0, max: 1 },
      "SHEIDA-K4M9": { used: 1, max: 1 },
    });
  });
});
