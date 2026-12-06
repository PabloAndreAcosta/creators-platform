/**
 * Omröstningar: publiken röstar om hur något ska bli (musikschemat en
 * klubbkväll, till exempel), och arrangören skriver efteråt "Så blev det".
 * En röst per person och omröstning; rösten går att byta medan omröstningen
 * är öppen. Rena funktioner — databasen och serveråtgärderna ligger bredvid.
 */

export type PollStatus = "draft" | "open" | "closed";

export const POLL_STATUSES: readonly PollStatus[] = ["draft", "open", "closed"];
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 10;

export interface PollTimes {
  status: PollStatus;
  closes_at: string | null;
}

/**
 * Status som den faktiskt gäller. En öppen omröstning vars sluttid passerat
 * är stängd, även om ingen hunnit trycka på Stäng.
 */
export function effectiveStatus(poll: PollTimes, now: Date = new Date()): PollStatus {
  if (poll.status === "open" && poll.closes_at && new Date(poll.closes_at).getTime() <= now.getTime()) {
    return "closed";
  }
  return poll.status;
}

export function canVote(poll: PollTimes, now: Date = new Date()): boolean {
  return effectiveStatus(poll, now) === "open";
}

/**
 * Resultatet visas först när man röstat — annars styr de första rösterna
 * resten — och alltid när omröstningen är stängd.
 */
export function showResults(status: PollStatus, hasVoted: boolean): boolean {
  return status === "closed" || hasVoted;
}

/**
 * Tillåtna steg: utkast → öppen → stängd, och stängd → öppen igen.
 * Tillbaka till utkast går inte när någon kunnat rösta: utkastet är dolt, och
 * röster i en dold omröstning är röster ingen ser. Ett utkast stängs inte
 * direkt — det har aldrig varit öppet att avgöra.
 */
export function canTransition(from: PollStatus, to: PollStatus): boolean {
  if (from === "draft") return to === "open";
  if (from === "open") return to === "closed";
  return from === "closed" && to === "open";
}

/** Alternativen går bara att lägga om i utkastläget, innan någon röstat. */
export function optionsEditable(status: PollStatus): boolean {
  return status === "draft";
}

export interface TallyOption {
  id: string;
  label: string;
  description: string | null;
  position: number;
}

export interface TalliedOption extends TallyOption {
  votes: number;
  /** Heltal; alla alternativ summerar till 100 när någon röstat. */
  percent: number;
  leading: boolean;
}

export interface Tally {
  options: TalliedOption[];
  total: number;
}

/**
 * Räkna röster per alternativ. Procenten fördelas med största rest, så att
 * staplarna alltid summerar till 100 (33/33/33 blir 34/33/33, inte 99).
 * Röster på alternativ som inte finns räknas inte. Ordningen är
 * alternativens egen (position), inte flest röster först — annars hoppar
 * knapparna runt under tummen medan man röstar.
 */
export function tallyVotes(
  options: readonly TallyOption[],
  votes: readonly { option_id: string }[]
): Tally {
  const sorted = [...options].sort((a, b) => a.position - b.position);
  const counts = new Map<string, number>(sorted.map((o) => [o.id, 0]));
  for (const v of votes) {
    if (counts.has(v.option_id)) counts.set(v.option_id, counts.get(v.option_id)! + 1);
  }
  const total = [...counts.values()].reduce((s, n) => s + n, 0);
  const max = Math.max(0, ...counts.values());

  const exact = sorted.map((o) => (total ? (counts.get(o.id)! * 100) / total : 0));
  const percent = exact.map(Math.floor);
  if (total) {
    let left = 100 - percent.reduce((s, n) => s + n, 0);
    const byRemainder = exact
      .map((x, i) => ({ i, r: x - Math.floor(x) }))
      .sort((a, b) => b.r - a.r || a.i - b.i);
    for (const { i } of byRemainder) {
      if (left <= 0) break;
      percent[i] += 1;
      left -= 1;
    }
  }

  return {
    total,
    options: sorted.map((o, i) => {
      const n = counts.get(o.id)!;
      return { ...o, votes: n, percent: percent[i], leading: total > 0 && n === max };
    }),
  };
}

/** Slug ur fritext: små bokstäver, siffror och bindestreck. å/ä/ö blir a/a/o. */
export function slugifyPoll(input: unknown): string {
  if (typeof input !== "string") return "";
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

export function isValidPollSlug(slug: string): boolean {
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length >= 3 && slug.length <= 60;
}

function cleanText(input: unknown, max: number): string {
  if (typeof input !== "string") return "";
  return input.replace(/\r\n/g, "\n").trim().slice(0, max);
}

export function cleanQuestion(input: unknown): string | null {
  const s = cleanText(input, 200).replace(/\s+/g, " ");
  return s.length >= 3 ? s : null;
}

/** Valfri längre text (beskrivning, "Så blev det"). Tom blir null. */
export function cleanLongText(input: unknown, max: number): string | null {
  const s = cleanText(input, max);
  return s ? s : null;
}

/**
 * Avgränsningen som knyter en omröstning till en serie eller en arrangör —
 * samma nyckel som DJ-önskemålen (approvalScopeKey). Tomt = fristående.
 */
export function cleanScopeKey(input: unknown): string | null {
  if (typeof input !== "string" || !input.trim()) return null;
  const s = input.trim();
  return /^(series|host):[0-9a-f-]{36}$/i.test(s) ? s.toLowerCase() : null;
}

export interface OptionInput {
  label: string;
  description: string | null;
}

/**
 * Alternativen skrivs ett per rad: "Etikett | beskrivning". Beskrivningen är
 * valfri. Tomma rader och dubbletter hoppas över.
 */
export function parseOptionsText(input: unknown): OptionInput[] {
  if (typeof input !== "string") return [];
  const seen = new Set<string>();
  const out: OptionInput[] = [];
  for (const line of input.split(/\r?\n/)) {
    const [rawLabel, ...rest] = line.split("|");
    const label = rawLabel.replace(/\s+/g, " ").trim().slice(0, 120);
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    const description = rest.join("|").replace(/\s+/g, " ").trim().slice(0, 500);
    out.push({ label, description: description || null });
    if (out.length === POLL_MAX_OPTIONS) break;
  }
  return out;
}

/** Tillbaka till textrutan, för redigering. */
export function optionsToText(options: readonly { label: string; description: string | null }[]): string {
  return options.map((o) => (o.description ? `${o.label} | ${o.description}` : o.label)).join("\n");
}

/**
 * Vart en serveråtgärd får skicka tillbaka besökaren: bara egna sökvägar.
 * "//evil.example" och "https://…" är öppna omdirigeringar och blir fallback.
 */
export function safeBackPath(input: unknown, fallback: string): string {
  if (typeof input !== "string") return fallback;
  const s = input.trim();
  if (!s.startsWith("/") || s.startsWith("//") || s.startsWith("/\\") || s.length > 200) return fallback;
  return s;
}

/** Sökvägen till omröstningens egen sida. */
export function pollPath(slug: string): string {
  return `/tyck-till/${slug}`;
}
