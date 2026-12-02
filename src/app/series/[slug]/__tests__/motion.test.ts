import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Seriesidans scrollrörelse är ren CSS. De här testerna vaktar de tre
 * löftena: stilla vid prefers-reduced-motion, statisk sida där
 * scrolltidslinje saknas, och ingen animation som flyttar layouten.
 */
const css = readFileSync(path.join(__dirname, "..", "motion.module.css"), "utf8");
const page = readFileSync(path.join(__dirname, "..", "page.tsx"), "utf8");

// Kommentarer bort, så att ord i förklaringstexten inte räknas.
const code = css.replace(/\/\*[\s\S]*?\*\//g, "");

describe("seriesidans scrollrörelse", () => {
  it("lägger varje animation bakom reduced-motion och @supports", () => {
    const media = code.indexOf("@media (prefers-reduced-motion: no-preference)");
    const supports = code.indexOf("@supports (animation-timeline: view())");
    expect(media).toBeGreaterThanOrEqual(0);
    expect(supports).toBeGreaterThan(media);
    // Inga animation-egenskaper före grindarna.
    expect(code.slice(0, supports)).not.toMatch(/animation-/);
  });

  it("animerar bara transform och opacity (ingen CLS)", () => {
    const keyframes = code.match(/@keyframes[\s\S]*?\n}/g) ?? [];
    expect(keyframes.length).toBe(2);
    for (const block of keyframes) {
      const props = [...block.matchAll(/^\s*([a-z-]+)\s*:/gm)].map((m) => m[1]);
      expect(props.length).toBeGreaterThan(0);
      for (const prop of props) expect(["transform", "opacity"]).toContain(prop);
    }
  });

  it("låter passerade kvällar behålla sin nedtonade opacity", () => {
    const rise = code.match(/@keyframes rise[\s\S]*?\n}/)?.[0] ?? "";
    expect(rise).not.toMatch(/\bto\s*{/);
  });

  it("används på seriesidan utan klientkod", () => {
    expect(page).toContain('import motion from "./motion.module.css"');
    expect(page).not.toMatch(/^["']use client["']/m);
  });
});
