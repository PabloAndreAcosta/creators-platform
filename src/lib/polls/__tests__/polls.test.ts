import { describe, expect, it } from "vitest";
import {
  canTransition,
  canVote,
  cleanQuestion,
  cleanScopeKey,
  effectiveStatus,
  isValidPollSlug,
  optionsEditable,
  optionsToText,
  parseOptionsText,
  pollPath,
  safeBackPath,
  showResults,
  slugifyPoll,
  tallyVotes,
} from "../polls";

const A = { id: "a", label: "Fast schema", description: null, position: 0 };
const B = { id: "b", label: "Slumpvis", description: null, position: 1 };
const C = { id: "c", label: "Något annat", description: null, position: 2 };

describe("tallyVotes", () => {
  it("räknar röster per alternativ och procent som summerar till 100", () => {
    const t = tallyVotes([A, B], [{ option_id: "a" }, { option_id: "a" }, { option_id: "b" }]);
    expect(t.total).toBe(3);
    expect(t.options.map((o) => [o.id, o.votes, o.percent])).toEqual([
      ["a", 2, 67],
      ["b", 1, 33],
    ]);
    expect(t.options[0].leading).toBe(true);
    expect(t.options[1].leading).toBe(false);
  });

  it("fördelar avrundningen med största rest (34/33/33, inte 33/33/33)", () => {
    const t = tallyVotes([A, B, C], [{ option_id: "a" }, { option_id: "b" }, { option_id: "c" }]);
    expect(t.options.map((o) => o.percent)).toEqual([34, 33, 33]);
    expect(t.options.reduce((s, o) => s + o.percent, 0)).toBe(100);
  });

  it("summerar till 100 även med udda fördelningar", () => {
    const votes = [
      ...Array(7).fill({ option_id: "a" }),
      ...Array(5).fill({ option_id: "b" }),
      ...Array(1).fill({ option_id: "c" }),
    ];
    const t = tallyVotes([A, B, C], votes);
    expect(t.options.reduce((s, o) => s + o.percent, 0)).toBe(100);
    expect(t.options.map((o) => o.votes)).toEqual([7, 5, 1]);
  });

  it("noll röster ger noll procent och ingen ledare", () => {
    const t = tallyVotes([A, B], []);
    expect(t.total).toBe(0);
    expect(t.options.every((o) => o.percent === 0 && !o.leading)).toBe(true);
  });

  it("räknar inte röster på alternativ som inte finns", () => {
    const t = tallyVotes([A, B], [{ option_id: "a" }, { option_id: "borttaget" }]);
    expect(t.total).toBe(1);
    expect(t.options[0].percent).toBe(100);
  });

  it("behåller alternativens ordning, inte flest röster först", () => {
    const t = tallyVotes([B, A], [{ option_id: "b" }, { option_id: "b" }, { option_id: "a" }]);
    expect(t.options.map((o) => o.id)).toEqual(["a", "b"]);
  });

  it("lika många röster: båda leder", () => {
    const t = tallyVotes([A, B], [{ option_id: "a" }, { option_id: "b" }]);
    expect(t.options.map((o) => o.leading)).toEqual([true, true]);
    expect(t.options.map((o) => o.percent)).toEqual([50, 50]);
  });
});

describe("status", () => {
  const now = new Date("2026-12-10T12:00:00Z");

  it("öppen med passerad sluttid räknas som stängd", () => {
    expect(effectiveStatus({ status: "open", closes_at: "2026-12-10T11:59:00Z" }, now)).toBe("closed");
    expect(canVote({ status: "open", closes_at: "2026-12-10T11:59:00Z" }, now)).toBe(false);
  });

  it("öppen utan sluttid eller med framtida sluttid går att rösta i", () => {
    expect(canVote({ status: "open", closes_at: null }, now)).toBe(true);
    expect(canVote({ status: "open", closes_at: "2026-12-11T00:00:00Z" }, now)).toBe(true);
  });

  it("utkast och stängd går aldrig att rösta i", () => {
    expect(canVote({ status: "draft", closes_at: null }, now)).toBe(false);
    expect(canVote({ status: "closed", closes_at: null }, now)).toBe(false);
  });

  it("resultatet visas efter egen röst, och alltid när stängd", () => {
    expect(showResults("open", false)).toBe(false);
    expect(showResults("open", true)).toBe(true);
    expect(showResults("closed", false)).toBe(true);
  });

  it("går aldrig tillbaka till utkast", () => {
    expect(canTransition("draft", "open")).toBe(true);
    expect(canTransition("open", "closed")).toBe(true);
    expect(canTransition("closed", "open")).toBe(true);
    expect(canTransition("open", "draft")).toBe(false);
    expect(canTransition("closed", "draft")).toBe(false);
    expect(canTransition("open", "open")).toBe(false);
    expect(canTransition("draft", "closed")).toBe(false);
  });

  it("alternativen låses när omröstningen öppnats", () => {
    expect(optionsEditable("draft")).toBe(true);
    expect(optionsEditable("open")).toBe(false);
    expect(optionsEditable("closed")).toBe(false);
  });
});

describe("indata", () => {
  it("slug ur svensk text", () => {
    expect(slugifyPoll("Musikschemat på klubbkvällen!")).toBe("musikschemat-pa-klubbkvallen");
    expect(isValidPollSlug("musikschemat-pa-klubbkvallen")).toBe(true);
    expect(isValidPollSlug("ab")).toBe(false);
    expect(isValidPollSlug("Stora-Bokstaver")).toBe(false);
    expect(isValidPollSlug("dubbel--streck")).toBe(false);
  });

  it("frågan kräver minst tre tecken", () => {
    expect(cleanQuestion("  Hur   ska musiken läggas? ")).toBe("Hur ska musiken läggas?");
    expect(cleanQuestion("ja")).toBeNull();
    expect(cleanQuestion(42)).toBeNull();
  });

  it("avgränsning: bara serie- eller arrangörsnyckel", () => {
    const id = "0f5b6c1e-1111-4222-8333-444455556666";
    expect(cleanScopeKey(`series:${id}`)).toBe(`series:${id}`);
    expect(cleanScopeKey(`host:${id}`)).toBe(`host:${id}`);
    expect(cleanScopeKey("")).toBeNull();
    expect(cleanScopeKey("series:nej")).toBeNull();
    expect(cleanScopeKey(`listing:${id}`)).toBeNull();
  });

  it("alternativ: ett per rad, beskrivning efter |, dubbletter bort", () => {
    const parsed = parseOptionsText(
      "Fast schema | 17–19 Ghetto zouk, 19–20 Kizomba & semba\n\n  Slumpvis  \nfast schema\n"
    );
    expect(parsed).toEqual([
      { label: "Fast schema", description: "17–19 Ghetto zouk, 19–20 Kizomba & semba" },
      { label: "Slumpvis", description: null },
    ]);
    expect(optionsToText(parsed)).toBe("Fast schema | 17–19 Ghetto zouk, 19–20 Kizomba & semba\nSlumpvis");
  });

  it("högst tio alternativ", () => {
    const many = Array.from({ length: 15 }, (_, i) => `Alt ${i}`).join("\n");
    expect(parseOptionsText(many)).toHaveLength(10);
  });
});

describe("safeBackPath", () => {
  it("släpper bara igenom egna sökvägar", () => {
    expect(safeBackPath("/tyck-till/x", "/tyck-till")).toBe("/tyck-till/x");
    expect(safeBackPath("//evil.example", "/tyck-till")).toBe("/tyck-till");
    expect(safeBackPath("https://evil.example", "/tyck-till")).toBe("/tyck-till");
    expect(safeBackPath("/\\evil.example", "/tyck-till")).toBe("/tyck-till");
    expect(safeBackPath(undefined, "/tyck-till")).toBe("/tyck-till");
  });

  it("pollPath", () => {
    expect(pollPath("musik")).toBe("/tyck-till/musik");
  });
});
