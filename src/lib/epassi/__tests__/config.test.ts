import { describe, it, expect } from "vitest";
import { EPASSI_SITE_ID, epassiSiteUrl } from "../config";

describe("epassiSiteUrl", () => {
  it("är avslagen tills id:t är bekräftat", () => {
    expect(EPASSI_SITE_ID).toBe("");
    expect(epassiSiteUrl()).toBeNull();
  });
  it("bygger anläggningslänken av ett numeriskt id", () => {
    expect(epassiSiteUrl("123")).toBe("https://services.epassi.se/ui/merchant-search/site/123");
  });
  it("ogiltigt id ger ingen länk", () => {
    expect(epassiSiteUrl("abc")).toBeNull();
    expect(epassiSiteUrl(" ")).toBeNull();
  });
});
