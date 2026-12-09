import { describe, expect, it } from "vitest";

import { searchMatches } from "./teamNames.ts";

describe("a search that knows the clubs", () => {
  const raiders = { name: "LV", position: "DEF", team: "LV" };

  it("finds a defence by its nickname, its city, or a home it has left", () => {
    expect(["raiders", "Las Vegas", "oakland raiders", "lv"].map((q) => searchMatches(raiders, q)))
      .toEqual([true, true, true, true]);
    expect(searchMatches(raiders, "chiefs")).toBe(false);
  });

  it("matches a player by his name only, so a club's name does not list its whole roster", () => {
    const back = { name: "Ashton Jeanty", position: "RB", team: "LV" };

    expect(searchMatches(back, "jeanty")).toBe(true);
    expect(searchMatches(back, "raiders")).toBe(false);
  });

  it("matches everyone on an empty search", () => {
    expect(searchMatches(raiders, "  ")).toBe(true);
  });
});
