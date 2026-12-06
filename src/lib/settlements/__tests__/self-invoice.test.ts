import { describe, it, expect } from "vitest";
import {
  EXEMPTION_REFERENCE,
  USHA_SELLER_PARTY,
  buildSelfInvoice,
  periodsBetween,
  selfInvoiceIssueBlocked,
  selfInvoiceMissingFields,
  settingsFromRow,
  vatBreakdown,
  type PartnerSelfInvoiceSettings,
} from "../self-invoice";
import { buildMonthlyStatement, statementCsv, type StatementPayout } from "../monthly-statement";
import { eveningsFromStatement } from "../self-invoice-store";

const settings: PartnerSelfInvoiceSettings = {
  seriesPrefix: "SF-SYRE",
  vatNumber: "SE559501173401",
  legalName: "Syre bar och event AB",
  address: "Gatan 1, 111 11 Stockholm",
  vatMode: "included",
  vatRate: 0.25,
  serviceDescription: null,
  agreementReference: "Grund för samarbete",
  agreementDate: "2026-09-01",
  objectionDays: 14,
};

describe("självfaktura", () => {
  it("saknade uppgifter stoppar fakturan", () => {
    expect(selfInvoiceMissingFields(null)).toEqual(["inställningar"]);
    expect(selfInvoiceMissingFields({ ...settings, vatNumber: null, address: "" })).toEqual(["momsregistreringsnummer", "adress"]);
    expect(selfInvoiceMissingFields(settings)).toEqual([]);
  });

  it("momsen räknas ur beloppet som standard och ändrar inte överfört belopp", () => {
    expect(vatBreakdown(12500, "included", 0.25)).toEqual({ exclVatOre: 10000, vatOre: 2500, totalOre: 12500 });
    // Ovanpå: momsen redovisas som återstående, överfört belopp är detsamma.
    expect(vatBreakdown(10000, "on_top", 0.25)).toEqual({ exclVatOre: 10000, vatOre: 2500, totalOre: 12500 });
    expect(vatBreakdown(10000, "exempt", 0.25)).toEqual({ exclVatOre: 10000, vatOre: 0, totalOre: 10000 });
  });

  it("har juristens fält: märkning, nummer, parter, kvällar, transfer-id och summor", () => {
    const inv = buildSelfInvoice({
      number: "SF-SYRE-2026-0001",
      issueDate: "2027-01-04",
      period: "2026-12",
      settings,
      partnerFallbackName: "Bacchi",
      evenings: [
        { eventDate: "2026-12-17", title: "The Lab", paidOre: 12500, transferIds: ["tr_2"] },
        { eventDate: "2026-12-10", title: "The Lab", paidOre: 25000, transferIds: ["tr_1"] },
        { eventDate: "2026-12-24", title: "Ingen Swish", paidOre: 0, transferIds: [] },
      ],
      defaultDescription: (t) => `Andel ${t}`,
    });
    expect(inv.marking).toBe("Självfakturering");
    expect(inv.buyer).toEqual(USHA_SELLER_PARTY);
    expect(inv.buyer.vatNumber).toBe("SE559401832601");
    expect(inv.seller.vatNumber).toBe("SE559501173401");
    expect(inv.lines.map((l) => l.eventDate)).toEqual(["2026-12-10", "2026-12-17"]);
    expect(inv.lines[0].transferIds).toEqual(["tr_1"]);
    expect(inv.totals).toEqual({ exclVatOre: 30000, vatOre: 7500, totalOre: 37500, paidOre: 37500, remainingOre: 0 });
    expect(inv.vatRate).toBe(0.25);
    expect(inv.exemptionReference).toBeNull();
    expect(inv.agreement).toEqual({ reference: "Grund för samarbete", date: "2026-09-01" });
  });

  it("momsfri tjänst hänvisar till 10 kap. 35 § i stället för sats", () => {
    const inv = buildSelfInvoice({
      number: "X-2026-0001", issueDate: "2027-01-04", period: "2026-12",
      settings: { ...settings, vatMode: "exempt" }, partnerFallbackName: "B",
      evenings: [{ eventDate: "2026-12-10", title: "L", paidOre: 1000, transferIds: [] }],
      defaultDescription: (t) => t,
    });
    expect(inv.vatRate).toBeNull();
    expect(inv.exemptionReference).toBe(EXEMPTION_REFERENCE);
  });

  it("moms ovanpå visar återstående utan att röra det betalda", () => {
    const inv = buildSelfInvoice({
      number: "X-2026-0002", issueDate: "2027-01-04", period: "2026-12",
      settings: { ...settings, vatMode: "on_top" }, partnerFallbackName: "B",
      evenings: [{ eventDate: "2026-12-10", title: "L", paidOre: 10000, transferIds: [] }],
      defaultDescription: (t) => t,
    });
    expect(inv.totals.paidOre).toBe(10000);
    expect(inv.totals.remainingOre).toBe(2500);
  });

  it("moms ovanpå som redan överförts redovisas utan återstående", () => {
    const inv = buildSelfInvoice({
      number: "X-2026-0003", issueDate: "2027-01-04", period: "2026-12",
      settings: { ...settings, vatMode: "on_top" }, partnerFallbackName: "B",
      evenings: [{ eventDate: "2026-12-10", title: "L", paidOre: 22110, vatOnTopOre: 4422, transferIds: ["tr_1"] }],
      defaultDescription: (t) => t,
    });
    expect(inv.totals).toEqual({ exclVatOre: 17688, vatOre: 4422, totalOre: 22110, paidOre: 22110, remainingOre: 0 });
  });

  it("raden från databasen tolkas med säkra standardvärden", () => {
    const s = settingsFromRow({ series_prefix: "SF-SYRE", vat_mode: "konstigt", vat_rate: "0.250" });
    expect(s?.vatMode).toBe("included");
    expect(s?.vatRate).toBe(0.25);
    expect(s?.objectionDays).toBe(14);
    expect(settingsFromRow(null)).toBeNull();
  });
});

describe("månadsunderlaget: Swish via Stripe", () => {
  const base: StatementPayout = {
    listingId: "l1", eventDate: "2026-12-10", title: "The Lab", tickets: 10,
    grossOre: 130000, refundedOre: 0, vatOre: 7358, basisOre: 122642, vatRate: 0.06, partnerPercent: 50,
    amountOre: 61321, status: "paid", paidAt: "2026-12-11T08:00:00Z", transferId: "tr_k",
    swishTickets: 3, swishGrossOre: 39000, swishDueOre: 17688,
  };
  const headers = {
    date: "Datum", evening: "Kväll", tickets: "Biljetter", gross: "Brutto", vat: "Moms", basis: "Underlag",
    share: "Andel", paid: "Utbetalt", paidDate: "Dag", transfers: "Överföring", total: "Summa", earlier: "Tidigare",
    swishGross: "Swish", swishShare: "Via bank", swishStripe: "Via Stripe",
  };

  it("utan Stripe-rader står hela andelen via bank, som förut", () => {
    const s = buildMonthlyStatement("2026-12", [base], []);
    expect(s.rows[0].swishBankOre).toBe(17688);
    expect(s.totals.swishPaidOre).toBe(0);
    expect(statementCsv(s, headers).split("\r\n")[0]).not.toContain("Via Stripe");
  });

  it("betald via Stripe lämnar inget via bank och transfer-id följer med", () => {
    const s = buildMonthlyStatement("2026-12", [{ ...base, swishPaidOre: 17688, swishTransferIds: ["tr_s"] }], []);
    expect(s.rows[0].swishBankOre).toBe(0);
    expect(s.totals.swishPaidOre).toBe(17688);
    const csv = statementCsv(s, headers).split("\r\n");
    expect(csv[0]).toContain("Via Stripe");
    expect(csv[1]).toContain("tr_k + tr_s");
    expect(csv[1].endsWith("0,00;176,88")).toBe(true);
  });

  it("en uppskjuten Stripe-rad räknas inte som via bank (ingen dubbelbetalning)", () => {
    const s = buildMonthlyStatement("2026-12", [{ ...base, swishPendingOre: 17688 }], []);
    expect(s.rows[0].swishBankOre).toBe(0);
    expect(s.totals.swishPendingOre).toBe(17688);
  });
});

describe("tidigare månader (kortandel sep–nov 2026)", () => {
  it("periodsBetween ger en månad i taget, över årsskiftet", () => {
    expect(periodsBetween("2026-09", "2026-11")).toEqual(["2026-09", "2026-10", "2026-11"]);
    expect(periodsBetween("2026-12", "2027-01")).toEqual(["2026-12", "2027-01"]);
  });

  it("kräver avtalsdatum och att fakturan utfärdas efter det", () => {
    expect(selfInvoiceIssueBlocked({ ...settings, agreementDate: null }, "2026-12-05")).toMatch(/avtalsdatum/);
    expect(selfInvoiceIssueBlocked({ ...settings, agreementDate: "2026-12-10" }, "2026-12-05")).toMatch(/gäller från/);
    expect(selfInvoiceIssueBlocked({ ...settings, agreementDate: "2026-12-01" }, "2026-12-05")).toBeNull();
    expect(selfInvoiceIssueBlocked({ ...settings, address: null }, "2026-12-05")).toMatch(/adress/);
  });

  it("gamla månader: betalt = överfört, momsen räknas ur, inga belopp ändras", () => {
    const evenings = [
      { kind: "card" as const, eventDate: "2026-10-01", title: "The Lab", paidOre: 73600, transferIds: ["tr_a", "tr_k1"] },
      { kind: "card" as const, eventDate: "2026-10-08", title: "The Lab", paidOre: 0, transferIds: [] },
    ];
    const inv = buildSelfInvoice({
      number: "SF-SYRE-2026-0001", issueDate: "2026-12-05", period: "2026-10",
      settings: { ...settings, vatMode: "on_top" }, partnerFallbackName: "B", evenings,
      vatModeOverride: "included",
      defaultDescription: (t, k) => `${k} ${t}`,
    });
    expect(inv.vatMode).toBe("included");
    expect(inv.lines).toHaveLength(1);
    expect(inv.lines[0].transferIds).toEqual(["tr_a", "tr_k1"]);
    expect(inv.lines[0].description).toBe("card The Lab");
    expect(inv.totals).toEqual({ exclVatOre: 58880, vatOre: 14720, totalOre: 73600, paidOre: 73600, remainingOre: 0 });
    // Alternativet för Ludvig: momsen ovanpå skulle lämna 25 % kvar att betala.
    const alt = buildSelfInvoice({
      number: "alt", issueDate: "2026-12-05", period: "2026-10",
      settings, partnerFallbackName: "B", evenings, vatModeOverride: "on_top",
      defaultDescription: (t) => t,
    });
    expect(alt.totals).toEqual({ exclVatOre: 73600, vatOre: 18400, totalOre: 92000, paidOre: 73600, remainingOre: 18400 });
  });

  it("månadsunderlaget ger en kortrad och en Swish-rad per kväll", () => {
    const s = buildMonthlyStatement("2026-12", [{
      listingId: "l1", eventDate: "2026-12-10", title: "The Lab", tickets: 1, grossOre: 13000, refundedOre: 0,
      vatOre: 736, basisOre: 12264, vatRate: 0.06, partnerPercent: 50, amountOre: 6132, status: "paid",
      paidAt: "2026-12-11T08:00:00Z", transferId: "tr_k", swishDueOre: 100, swishPaidOre: 125, swishVatOnTopOre: 25, swishTransferIds: ["tr_s"],
    }], []);
    const ev = eveningsFromStatement(s);
    expect(ev.map((e) => [e.kind, e.paidOre])).toEqual([["card", 6132], ["swish", 125]]);
    expect(ev[1].vatOnTopOre).toBe(25);
  });
});
