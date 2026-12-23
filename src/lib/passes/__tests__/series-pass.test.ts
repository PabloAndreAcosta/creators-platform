import { describe, it, expect } from "vitest";
import { isPassBooking, passRemaining, passBookingFields, passSavings, passSeriesIds, redemptionSlice, nextRedemptionSlice, storedOrLegacySlice, pickOccurrence, visiblePasses, passLinkId } from "../series-pass";

describe("klippkort på serie", () => {
  it("känner igen ett klippkort och räknar kvarvarande klipp", () => {
    expect(isPassBooking({ sessions_total: 5, sessions_redeemed: 2 })).toBe(true);
    expect(isPassBooking({ sessions_total: null, sessions_redeemed: null })).toBe(false);
    expect(passRemaining({ sessions_total: 5, sessions_redeemed: 2 })).toBe(3);
    expect(passRemaining({ sessions_total: 5, sessions_redeemed: 9 })).toBe(0);
  });

  it("ger bokningen klippkortsfält bara när kassan sålde ett kort", () => {
    // Utgångsdatumet tillkom 2026-09-30 och testas i expiry.test.ts.
    expect(passBookingFields("5")).toMatchObject({ sessions_total: 5, sessions_redeemed: 0 });
    expect(passBookingFields("")).toEqual({});
    expect(passBookingFields(undefined)).toEqual({});
    expect(passBookingFields("0")).toEqual({});
  });

  it("delar kortets pris lika på tillfällena, inklusive avgift och avdrag", () => {
    expect(redemptionSlice({ amount_paid: 80000, platform_fee_amount: 8000, credit_applied_ore: 5000, sessions_total: 5 }))
      .toEqual({ amount_paid: 16000, platform_fee_amount: 1600, credit_applied_ore: 1000 });
    expect(redemptionSlice({ amount_paid: 1000, platform_fee_amount: null, sessions_total: 3 }))
      .toEqual({ amount_paid: 333, platform_fee_amount: null, credit_applied_ore: 0 });
  });

  const occ = (id: string, date: string) => ({ id, title: id, event_date: date, event_time: "17:00:00", event_location: null });

  it("hittar kvällens tillfälle i Stockholmstid och nästa kommande", () => {
    const list = [occ("a", "2026-09-14"), occ("b", "2026-09-21"), occ("c", "2026-09-07")];
    // Måndag 14 sep kl 22:00 svensk tid (20:00Z)
    const r = pickOccurrence(list, new Date("2026-09-14T20:00:00Z"));
    expect(r.today?.id).toBe("a");
    expect(r.next?.id).toBe("b");
  });

  it("räknar natten efter som samma kväll, och ingen kväll alls en tisdag", () => {
    const list = [occ("a", "2026-09-14"), occ("b", "2026-09-21")];
    // 00:30 svensk tid natten efter måndagen = 22:30Z söndag→måndag? Nej: 2026-09-14T22:30Z = 00:30 tisdag 15 sep.
    expect(pickOccurrence(list, new Date("2026-09-14T22:30:00Z")).today?.id).toBe("a");
    const tue = pickOccurrence(list, new Date("2026-09-15T18:00:00Z"));
    expect(tue.today).toBeNull();
    expect(tue.next?.id).toBe("b");
  });

  it("klipper inte på gårdagens kväll efter dörrens stängning (kl. 01 utan sluttid)", () => {
    const list = [occ("a", "2026-09-14"), occ("b", "2026-09-21")];
    // 02:00 svensk tid tisdag 15 sep = 00:00Z. Förr gällde måndagen till 04.
    expect(pickOccurrence(list, new Date("2026-09-15T00:00:00Z")).today).toBeNull();
  });

  it("följer sluttiden när kvällen går över midnatt", () => {
    const list = [{ ...occ("a", "2026-09-14"), event_time: "21:00", event_end_time: "02:00" }];
    // 02:30 svensk tid: kvällen slutade 02:00, dörren håller till 03:00.
    expect(pickOccurrence(list, new Date("2026-09-15T00:30:00Z")).today?.id).toBe("a");
    expect(pickOccurrence(list, new Date("2026-09-15T01:00:00Z")).today).toBeNull();
  });
});

describe("kort som gäller flera serier", () => {
  const MON = "97206f7c-156e-4c53-9b9a-188ba61eba0b";
  const THU = "c4a8fb90-d0ec-455f-be0d-269a00a2ea10";

  it("läser arrayen när den finns", () => {
    expect(passSeriesIds({ pass_series_ids: [MON, THU], pass_series_id: MON })).toEqual([MON, THU]);
  });

  it("faller tillbaka på den gamla kolumnen för äldre kort", () => {
    expect(passSeriesIds({ pass_series_ids: null, pass_series_id: MON })).toEqual([MON]);
    expect(passSeriesIds({ pass_series_id: MON })).toEqual([MON]);
  });

  it("ger tom lista för kort utan serie", () => {
    expect(passSeriesIds({ pass_series_ids: [], pass_series_id: null })).toEqual([]);
    expect(passSeriesIds(null)).toEqual([]);
  });

  it("dubblerar inte en serie som står i båda kolumnerna", () => {
    expect(passSeriesIds({ pass_series_ids: [MON, MON, THU], pass_series_id: MON })).toEqual([MON, THU]);
  });

  it("hittar kvällens tillfälle oavsett vilken serie det tillhör", () => {
    // Måndagen är passerad, torsdagen är i dag: kortet ska klippas på torsdagen.
    const occurrences = [
      { id: "mon", title: "Måndag", event_date: "2026-09-21", event_time: "17:00", event_location: null },
      { id: "thu", title: "Torsdag", event_date: "2026-09-24", event_time: "17:00", event_location: null },
    ];
    const { today, next } = pickOccurrence(occurrences, new Date("2026-09-24T19:00:00+02:00"));
    expect(today?.id).toBe("thu");
    expect(next).toBeNull();
  });
});

describe("rabatten på ett klippkort", () => {
  it("räknar procent mot kvällens ordinarie biljett", () => {
    // 1 400 kr för tio kvällar à 200 kr = 140 kr/kväll, 30 procent under.
    expect(passSavings({ price: 1400, sessionCount: 10 }, 200)).toEqual({ perSession: 140, percent: 30 });
    expect(passSavings({ price: 800, sessionCount: 5 }, 200)).toEqual({ perSession: 160, percent: 20 });
    expect(passSavings({ price: 1050, sessionCount: 10 }, 150)).toEqual({ perSession: 105, percent: 30 });
  });

  it("visar ingen rabatt när kortet inte är billigare", () => {
    expect(passSavings({ price: 1000, sessionCount: 5 }, 200)).toBeNull();
    expect(passSavings({ price: 1200, sessionCount: 5 }, 200)).toBeNull();
  });

  it("påstår ingenting när jämförpriset saknas", () => {
    expect(passSavings({ price: 800, sessionCount: 5 }, 0)).toBeNull();
    expect(passSavings({ price: 800, sessionCount: 5 }, null)).toBeNull();
  });

  it("delar aldrig med noll", () => {
    expect(passSavings({ price: 800, sessionCount: 0 }, 2000)).toEqual({ perSession: 800, percent: 60 });
  });
});

describe("klippets frysta värde", () => {
  const card = { amount_paid: 60000, platform_fee_amount: 6000, credit_applied_ore: 0, sessions_total: 5 };

  it("ger samma 1/N som förr när antalet klipp är oförändrat", () => {
    expect(nextRedemptionSlice(card, [])).toEqual(redemptionSlice(card));
  });

  it("delar resten på de nya klippen när kortet räknats om", () => {
    // Sabinas kort: 600 kr, två klipp à 120 kr tagna, tre kvar blir sex.
    const taken = [redemptionSlice(card), redemptionSlice(card)];
    const converted = { ...card, sessions_total: 8 };
    expect(nextRedemptionSlice(converted, taken)).toEqual({ amount_paid: 6000, platform_fee_amount: 600, credit_applied_ore: 0 });
  });

  it("summerar exakt till kortets pris trots avrundning", () => {
    const b = { amount_paid: 1000, platform_fee_amount: null, credit_applied_ore: 0, sessions_total: 3 };
    const clips: ReturnType<typeof nextRedemptionSlice>[] = [];
    for (let i = 0; i < 3; i++) clips.push(nextRedemptionSlice(b, clips));
    expect(clips.reduce((a, c) => a + c.amount_paid, 0)).toBe(1000);
    expect(clips[0].platform_fee_amount).toBeNull();
  });

  it("läser den frysta andelen och faller tillbaka på 1/N för äldre rader", () => {
    expect(storedOrLegacySlice({ amount_paid_ore: 6000, platform_fee_ore: 600, credit_ore: null }, card))
      .toEqual({ amount_paid: 6000, platform_fee_amount: 600, credit_applied_ore: 0 });
    expect(storedOrLegacySlice({ amount_paid_ore: null, platform_fee_ore: null, credit_ore: null }, card))
      .toEqual(redemptionSlice(card));
  });
});

describe("dolda klippkort via länk", () => {
  const julpris = { id: "28f68e3b-3cbd-45d8-a33b-4ed934a1881d", is_public: false };
  const hafte = { id: "a1bf41d5-f727-403f-9710-2be94777f689", is_public: true };
  const annatDolt = { id: "11111111-2222-3333-4444-555555555555", is_public: false };

  it("visar bara publika kort utan länk", () => {
    expect(visiblePasses([julpris, hafte, annatDolt], null)).toEqual([hafte]);
  });

  it("tar med det dolda kortet som länken pekar på, inga andra dolda", () => {
    expect(visiblePasses([julpris, hafte, annatDolt], julpris.id)).toEqual([julpris, hafte]);
  });

  it("länk till ett publikt kort ändrar inget", () => {
    expect(visiblePasses([julpris, hafte], hafte.id)).toEqual([hafte]);
  });

  it("is_public null räknas som dolt", () => {
    expect(visiblePasses([{ id: "x", is_public: null }], null)).toEqual([]);
  });

  it("godtar bara uuid i ?kort=", () => {
    expect(passLinkId(julpris.id)).toBe(julpris.id);
    expect(passLinkId("x,is_public.eq.false")).toBeNull();
    expect(passLinkId("")).toBeNull();
    expect(passLinkId(undefined)).toBeNull();
    expect(passLinkId([julpris.id, "y"])).toBe(julpris.id);
  });
});
