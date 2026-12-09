import { render } from "preact";
import { afterEach, describe, expect, it } from "vitest";

import type { KeeperOption, TeamKeepers } from "../lib/keeperGrades.ts";
import { defaultRule, type KeeperCost } from "../lib/keeperPool.ts";
import type { League } from "../lib/providers.ts";
import { costSays, KeeperGrades, MyKeepers } from "./KeeperGrades.tsx";

const RULE = defaultRule({ rounds: 14, most: 3, freezeWeek: 11 });
const LEAGUE = { team: "me", leagueId: "1", provider: "sleeper", size: 12, allRosters: [] } as unknown as League;

const option = (name: string, origin: KeeperCost["origin"], round: number, value: number, pays: number, was = round): KeeperOption => ({
  key: name.toLowerCase(), name, position: "WR",
  cost: { key: name.toLowerCase(), owner: "me", origin, round, was, barred: null },
  value, round, pays, gain: value - pays,
});

const ODUNZE = option("Odunze", "drafted", 7, 29, 3);
const WARREN = option("Warren", "kept", 3, 40, 35, 8);
const BOSTON = option("Boston", "pickup", 10, 8, 0);
const ME: TeamKeepers = {
  owner: "me", best: [ODUNZE, WARREN], gain: 31, pool: [ODUNZE, BOSTON, WARREN],
  barred: [{ key: "gibbs", name: "Gibbs", why: "kept the most times allowed", value: 120 }, { key: "milton", name: "Milton", why: "added after the pool froze", value: 0 }],
  grade: "B+",
};
const THEM: TeamKeepers = { owner: "them", best: [], gain: 0, pool: [], barred: [], grade: "C-" };
const NOW = { plans: [THEM, ME], loading: false, failed: false };

describe("costSays", () => {
  it("says where each cost comes from", () => {
    expect(costSays(ODUNZE)).toBe("drafted in the 7th");
    expect(costSays(WARREN)).toBe("kept in the 8th, goes in the 3rd now");
    expect(costSays(BOSTON)).toBe("picked up");
  });
});

describe("the keeper views", () => {
  const root = document.createElement("div");

  afterEach(() => render(null, root));

  it("lists your best keepers first, then the rest of the pool, and who cannot be kept", () => {
    render(<MyKeepers league={LEAGUE} now={NOW} rule={RULE} />, root);

    expect(root.querySelector(".hint")?.textContent).toBe(
      "Keep Odunze and Warren. Together they gain 31 points next season over the picks they cost, 2nd in the league (grade B+).");
    expect(Array.from(root.querySelectorAll("tbody tr")).map((tr) => tr.querySelector("td")?.textContent))
      .toEqual(["Odunze WRkeepdrafted in the 7th", "Warren WRkeepkept in the 8th, goes in the 3rd now", "Boston WRpicked up"]);
    // a player worth nothing next season is not worth saying he cannot be kept
    expect(root.textContent).toContain("Can't be kept: Gibbs (kept the most times allowed).");
    expect(root.textContent).not.toContain("Milton");
  });

  it("grades every team on its best keepers", () => {
    render(<KeeperGrades league={LEAGUE} now={NOW} rule={RULE} />, root);

    const rows = Array.from(root.querySelectorAll("tbody tr")).map((tr) => Array.from(tr.querySelectorAll("td")).map((td) => td.textContent));

    expect(rows).toEqual([
      ["1", "themnobody worth keeping", "C-", "0"],
      ["2", "meOdunze (7th), Warren (3rd)", "B+", "+31"],
    ]);
  });

  it("says it is reading, then why there is nothing", () => {
    render(<KeeperGrades league={LEAGUE} now={{ plans: null, loading: true, failed: false }} rule={RULE} />, root);
    expect(root.textContent).toContain("reading the league's draft");

    render(<KeeperGrades league={LEAGUE} now={{ plans: null, loading: false, failed: true }} rule={RULE} />, root);
    expect(root.textContent).toContain("Couldn't read the league's draft and moves");
  });
});
