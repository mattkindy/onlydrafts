import { describe, expect, it } from "vitest";

import { adpRoundsFrom, keeperPlans, nextSeasonCurve, nextSeasonValues } from "./keeperGrades.ts";
import { defaultRule, type KeeperCost } from "./keeperPool.ts";
import type { Player } from "./scoring.ts";

const SLOTS = ["QB", "RB", "WR", "WR", "TE", "FLEX", "FLEX", "K", "DEF", "BN"];
const RULE = defaultRule({ rounds: 14, most: 3, freezeWeek: null });

/** a player scoring `ppg` now and `of` that next season */
const player = (key: string, position: string, ppg: number, of = 1): Player => ({
  key, name: key.toUpperCase(), position, ppg, ahead: [{ of, games: 17 }],
} as Player);

// a league of 12 with nobody started at kicker or defence: 168 players
// worth 300 down to 1, each position's bar a point a game
const LEAGUE = Array.from({ length: 168 }, (_, k) =>
  player(`p${k + 1}`, "X", 1 + (300 - 1.79 * k) / 17));
const byKey = new Map(LEAGUE.map((p) => [p.key, p]));
const values = new Map(LEAGUE.map((p) => [p.key, 17 * (p.ppg! - 1)]));
const cost = (key: string, owner: string, origin: KeeperCost["origin"], round: number | null, barred: KeeperCost["barred"] = null): KeeperCost =>
  ({ key, owner, origin, round, was: round, barred });

describe("next season's values", () => {
  it("measures him against next season's last starter at his position", () => {
    // two running backs started in a league of two: the third best sets the bar
    const backs = [player("a", "RB", 20, 0.8), player("b", "RB", 15, 1), player("c", "RB", 12, 0.75), player("d", "RB", 8, 1)];
    const got = nextSeasonValues(backs, ["RB", "BN"], 2);

    expect(got.get("a")).toBeCloseTo(17 * (16 - 9), 5);
    expect(got.get("b")).toBeCloseTo(17 * (15 - 9), 5);
    expect(got.get("d")).toBe(0);
  });

  it("puts a player's round where his value ranks", () => {
    const round = adpRoundsFrom(values, 12);

    expect(round("p1")).toBe(1);
    expect(round("p13")).toBe(2);
    expect(round("nobody")).toBe(null);
  });

  it("prices a pick at what the player ranked there is worth", () => {
    const curve = nextSeasonCurve(values);

    expect(curve(1)).toBeGreaterThan(curve(60));
    expect(curve(60)).toBeCloseTo(values.get("p60")!, 0);
  });
});

describe("keeperPlans", () => {
  const curve = nextSeasonCurve(values);
  const positions = ["RB", "WR", "QB", "TE"];
  const placed = new Map(LEAGUE.map((p, k) => [p.key, { ...p, position: positions[k % 4]! }]));
  const plan = (costs: KeeperCost[], rule = RULE) =>
    keeperPlans({ costs, byKey: placed, values, rule, slots: SLOTS, curve, teams: 12, snake: true });

  it("keeps the players worth most over what they cost", () => {
    // p2 kept in the first round gains little; p20 in the 10th gains a lot
    const [ann] = plan([cost("p2", "Ann", "drafted", 1), cost("p20", "Ann", "drafted", 10), cost("p150", "Ann", "drafted", 3)]);

    expect(ann!.best.map((o) => o.key)).toEqual(["p20", "p2"]);
    expect(ann!.best[0]!.gain).toBeGreaterThan(100);
  });

  it("charges pickups the 10th, 9th and 8th", () => {
    const [ann] = plan(["p30", "p34", "p38"].map((k) => cost(k, "Ann", "pickup", null)));

    expect(ann!.best.map((o) => o.round).sort((a, b) => a - b)).toEqual([8, 9, 10]);
  });

  it("keeps no more than one lineup can start", () => {
    // p3, p7 and p11 are all quarterbacks
    const [ann] = plan(["p3", "p7", "p11"].map((k) => cost(k, "Ann", "drafted", 12)));

    expect(ann!.best).toHaveLength(1);
  });

  it("leaves out a player who cannot be kept, and says why", () => {
    const [ann] = plan([cost("p1", "Ann", "kept", 1, "kept"), cost("p40", "Ann", "drafted", 9)]);

    expect(ann!.best.map((o) => o.key)).toEqual(["p40"]);
    expect(ann!.barred).toEqual([{ key: "p1", name: "P1", why: "kept the most times allowed", value: 300 }]);
  });

  it("grades the league on what its keepers gain", () => {
    const teams = plan([
      cost("p5", "Ann", "drafted", 12), cost("p6", "Bea", "drafted", 2), cost("p7", "Cal", "drafted", 1),
    ]);

    expect(teams.map((t) => t.owner)).toEqual(["Ann", "Bea", "Cal"]);
    expect(teams[0]!.grade! < teams[2]!.grade!).toBe(true);
  });
});
