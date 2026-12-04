import { describe, it, expect } from "vitest";
import {
  SWISH_PAYOUT_FROM,
  decideSwishPayout,
  isMissingTable,
  swishPayoutFrom,
  swishPayoutsEnabled,
  swishSelfInvoiceEnabled,
  swishTransferGroup,
  withVatOnTop,
  type SwishPayoutInput,
} from "../swish-payout";
import { supplementTransferGroup } from "../supplement";

const partner = {
  id: "p1",
  stripe_account_id: "acct_1",
  company_verified_at: null,
  company_form: "aktiebolag",
  org_number: "5595011734",
  f_tax_verified_at: new Date(Date.now() - 86_400_000).toISOString(),
  stripe_charges_enabled: true,
  stripe_payouts_enabled: true,
};

// 3 biljetter à 130 kr, 6 % moms, 50 %, före avgiftsregeln skulle ge 18396.
// Från 2026-12-03 dras avgiften först: 39000 − 1500 = 37500 → 35377 → 17688.
const base: SwishPayoutInput = {
  listingId: "l1",
  eventDate: "2026-12-10",
  today: "2026-12-11",
  payoutDelayDays: 1,
  totals: { tickets: 3, grossOre: 39000, refundedOre: 0, platformFeeOre: 1500 },
  vatRate: 0.06,
  partnerPercent: 50,
  partner,
  existing: [],
  statementAlreadySent: false,
  from: SWISH_PAYOUT_FROM,
  live: true,
};

describe("flaggor och startdatum", () => {
  it("är AV utan flagga, och självfakturan kräver båda flaggorna", () => {
    expect(swishPayoutsEnabled({} as NodeJS.ProcessEnv)).toBe(false);
    expect(swishPayoutsEnabled({ SWISH_PAYOUTS_ENABLED: "1" } as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(swishPayoutsEnabled({ SWISH_PAYOUTS_ENABLED: "true" } as unknown as NodeJS.ProcessEnv)).toBe(true);
    expect(swishSelfInvoiceEnabled({ SWISH_SELF_INVOICE_ENABLED: "true" } as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(
      swishSelfInvoiceEnabled({ SWISH_PAYOUTS_ENABLED: "true", SWISH_SELF_INVOICE_ENABLED: "true" } as unknown as NodeJS.ProcessEnv),
    ).toBe(true);
  });

  it("startdatumet ligger efter backloggen och kan bara flyttas framåt via env", () => {
    expect(SWISH_PAYOUT_FROM > "2026-12-03").toBe(true);
    expect(swishPayoutFrom({} as NodeJS.ProcessEnv)).toBe(SWISH_PAYOUT_FROM);
    expect(swishPayoutFrom({ SWISH_PAYOUT_FROM: "2026-11-01" } as unknown as NodeJS.ProcessEnv)).toBe(SWISH_PAYOUT_FROM);
    expect(swishPayoutFrom({ SWISH_PAYOUT_FROM: "2027-01-01" } as unknown as NodeJS.ProcessEnv)).toBe("2027-01-01");
    expect(swishPayoutFrom({ SWISH_PAYOUT_FROM: "skräp" } as unknown as NodeJS.ProcessEnv)).toBe(SWISH_PAYOUT_FROM);
  });
});

describe("decideSwishPayout", () => {
  it("betalar ny kväll med löpnummer 1 och andelen efter avgift och moms", () => {
    const d = decideSwishPayout(base);
    expect(d.kind).toBe("new");
    if (d.kind !== "new") return;
    expect(d.seq).toBe(1);
    expect(d.amountOre).toBe(17688);
    expect(d.split.platformFeeOre).toBe(1500);
  });

  it("moms ovanpå (Syre 25 %) läggs på andelen", () => {
    const d = decideSwishPayout({ ...base, vatOnTopRate: 0.25 });
    expect(d.kind).toBe("new");
    if (d.kind !== "new") return;
    expect(d.vatOnTopOre).toBe(4422);
    expect(d.amountOre).toBe(22110);
    expect(d.dueOre).toBe(22110);
    // Redan betald andel utan moms → mellanskillnaden är momsen.
    const e = decideSwishPayout({ ...base, vatOnTopRate: 0.25, existing: [{ id: "r1", seq: 1, status: "paid", amount_ore: 17688 }] });
    expect(e.kind === "new" && e.amountOre).toBe(4422);
    expect(withVatOnTop(100, 0)).toEqual({ dueOre: 100, vatOnTopOre: 0 });
    expect(withVatOnTop(100, 1.5)).toEqual({ dueOre: 100, vatOnTopOre: 0 });
  });

  it("betalar ALDRIG kvällar före startdatumet (backloggen)", () => {
    for (const eventDate of ["2026-11-12", "2026-12-03", "2026-12-04"]) {
      expect(decideSwishPayout({ ...base, eventDate, today: "2026-12-20" }).kind).toBe("skip");
    }
  });

  it("betalar inte samma dag som kvällen", () => {
    expect(decideSwishPayout({ ...base, today: "2026-12-10" }).kind).toBe("skip");
  });

  it("blockerar när månadsunderlaget redan gått ut med 'via bank'", () => {
    const d = decideSwishPayout({ ...base, statementAlreadySent: true });
    expect(d.kind).toBe("blocked");
  });

  it("blockerar partner som inte kan ta emot", () => {
    const d = decideSwishPayout({ ...base, partner: { ...partner, stripe_payouts_enabled: false } });
    expect(d.kind).toBe("blocked");
  });

  it("tar om en pending-rad med samma belopp och löpnummer, skapar ingen ny", () => {
    const row = { id: "r1", seq: 1, status: "pending", amount_ore: 17000 };
    const d = decideSwishPayout({ ...base, existing: [row] });
    expect(d.kind).toBe("retry");
    if (d.kind === "retry") expect(d.row).toBe(row);
    // failed också
    expect(decideSwishPayout({ ...base, existing: [{ ...row, status: "failed" }] }).kind).toBe("retry");
  });

  it("torrkört läge rör inte en pending-rad", () => {
    const d = decideSwishPayout({ ...base, live: false, existing: [{ id: "r1", seq: 1, status: "pending", amount_ore: 1 }] });
    expect(d.kind).toBe("skip");
  });

  it("betald kväll i balans gör ingenting; mellanskillnad får nästa löpnummer", () => {
    expect(decideSwishPayout({ ...base, existing: [{ id: "r1", seq: 1, status: "paid", amount_ore: 17688 }] }).kind).toBe("balanced");
    const d = decideSwishPayout({ ...base, existing: [{ id: "r1", seq: 1, status: "paid", amount_ore: 10000 }] });
    expect(d.kind).toBe("new");
    if (d.kind === "new") {
      expect(d.seq).toBe(2);
      expect(d.amountOre).toBe(7688);
      expect(d.alreadyPaidOre).toBe(10000);
    }
  });

  it("överbetalning rättas aldrig automatiskt", () => {
    const d = decideSwishPayout({ ...base, existing: [{ id: "r1", seq: 1, status: "paid", amount_ore: 20000 }] });
    expect(d.kind).toBe("overpaid");
    if (d.kind === "overpaid") expect(d.excessOre).toBe(2312);
  });

  it("en torrkörd rad blir skarp i stället för en ny rad", () => {
    const d = decideSwishPayout({ ...base, existing: [{ id: "r1", seq: 1, status: "dry_run", amount_ore: 100 }] });
    expect(d.kind).toBe("promote");
    if (d.kind === "promote") expect(d.amountOre).toBe(17688);
  });
});

describe("Stripe-grupp", () => {
  it("är unik per kväll, partner, typ och löpnummer och krockar inte med kortdelen", () => {
    const g = swishTransferGroup("l1", "p1", 1);
    expect(g).toBe("settlement_l1_p1_swish_1");
    expect(g).not.toBe("settlement_l1");
    expect(g).not.toBe(supplementTransferGroup("l1", 1));
    expect(swishTransferGroup("l1", "p1", 2)).not.toBe(g);
  });
});

describe("isMissingTable", () => {
  it("känner igen saknad tabell från Postgres och PostgREST", () => {
    expect(isMissingTable({ code: "42P01" })).toBe(true);
    expect(isMissingTable({ code: "PGRST205", message: "Could not find the table" })).toBe(true);
    expect(isMissingTable({ code: "23505", message: "duplicate" })).toBe(false);
    expect(isMissingTable(null)).toBe(false);
  });
});
