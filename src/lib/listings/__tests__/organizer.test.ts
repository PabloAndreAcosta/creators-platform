import { describe, it, expect } from "vitest";
import { organizerDisplayName } from "../organizer";

describe("organizerDisplayName", () => {
  it("visar organizer_name när ägarprofilen är dold (embeddet null)", () => {
    expect(organizerDisplayName({ organizer_name: "The Lab", profiles: null }, "Arrangör")).toBe(
      "The Lab",
    );
  });

  it("organizer_name går före ägarens namn", () => {
    expect(
      organizerDisplayName(
        { organizer_name: "Brazilian Zouk Stockholm", profiles: { full_name: "Anna" } },
        "Arrangör",
      ),
    ).toBe("Brazilian Zouk Stockholm");
  });

  it("faller tillbaka på ägarens namn när organizer_name saknas", () => {
    expect(organizerDisplayName({ organizer_name: null, profiles: { full_name: "Anna" } }, "Arrangör")).toBe(
      "Anna",
    );
    expect(organizerDisplayName({ organizer_name: "  ", profiles: { full_name: "Anna" } }, "Arrangör")).toBe(
      "Anna",
    );
  });

  it("reserv när båda saknas", () => {
    expect(organizerDisplayName({ organizer_name: null, profiles: null }, "Arrangör")).toBe("Arrangör");
    expect(organizerDisplayName({}, "Arrangör")).toBe("Arrangör");
  });
});
