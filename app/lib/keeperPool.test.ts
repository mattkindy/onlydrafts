import { describe, expect, it } from "vitest";

import { defaultRule, fitsLineup, keeperCostsFor, pickupRounds, type KeeperFacts } from "./keeperPool.ts";

const SLOTS = ["QB", "RB", "WR", "WR", "TE", "FLEX", "FLEX", "K", "DEF", "BN", "BN", "BN", "BN", "BN"];
const RULE = defaultRule({ rounds: 14, most: 3, freezeWeek: 11 });

const facts = (over: Partial<KeeperFacts> = {}): KeeperFacts => ({
  season: 2026,
  drafted: [
    { key: "ace", owner: "Ann", round: 5, kept: false },
    { key: "bo", owner: "Ann", round: 3, kept: true },
    { key: "cy", owner: "Bea", round: 2, kept: true },
    { key: "di", owner: "Bea", round: 7, kept: false },
    { key: "ed", owner: "Bea", round: 9, kept: false },
  ],
  keptLastSeason: [{ key: "cy", owner: "Bea" }],
  moves: [],
  frozen: null,
  ...over,
});

const costOf = (f: KeeperFacts, owner: string, key: string, adp: number | null = 1) =>
  keeperCostsFor({ facts: f, rosters: [{ owner, keys: [key] }], rule: RULE, adpRound: () => adp })[0]!;

describe("keeperCostsFor", () => {
  it("charges a drafted player the round he went in", () => {
    expect(costOf(facts(), "Ann", "ace")).toMatchObject({ origin: "drafted", round: 5, barred: null });
  });

  it("keeps the drafted round when he is traded", () => {
    const f = facts({ moves: [{ week: 4, at: 1, kind: "trade", adds: [{ key: "ace", owner: "Cal" }], drops: [{ key: "ace", owner: "Ann" }] }] });

    expect(costOf(f, "Cal", "ace")).toMatchObject({ origin: "drafted", round: 5 });
  });

  it("makes a player somebody else dropped a pickup, and his drafter's pick when the drafter takes him back", () => {
    const dropped = { week: 3, at: 1, kind: "pickup" as const, adds: [], drops: [{ key: "ace", owner: "Ann" }] };
    const byCal = facts({ moves: [dropped, { week: 3, at: 2, kind: "pickup", adds: [{ key: "ace", owner: "Cal" }], drops: [] }] });
    const byAnn = facts({ moves: [dropped, { week: 5, at: 2, kind: "pickup", adds: [{ key: "ace", owner: "Ann" }], drops: [] }] });

    expect(costOf(byCal, "Cal", "ace")).toMatchObject({ origin: "pickup", round: null });
    expect(costOf(byAnn, "Ann", "ace")).toMatchObject({ origin: "drafted", round: 5 });
  });

  it("charges a player kept once the earlier of his round and his ADP", () => {
    expect(costOf(facts(), "Ann", "bo", 1).round).toBe(1);
    // the ADP cannot make him cheaper
    expect(costOf(facts(), "Ann", "bo", 7).round).toBe(3);
  });

  it("sends a player kept twice in a row back to the draft", () => {
    expect(costOf(facts(), "Bea", "cy").barred).toBe("kept");
  });

  it("prices a keeper traded away at his ADP, and lets his new team keep him", () => {
    const f = facts({ moves: [{ week: 6, at: 1, kind: "trade", adds: [{ key: "cy", owner: "Cal" }], drops: [{ key: "cy", owner: "Bea" }] }] });

    expect(costOf(f, "Cal", "cy", 4)).toMatchObject({ origin: "kept", round: 4, barred: null });
  });

  it("bars a player added after the pool froze, and one dropped after it", () => {
    const frozen = { Bea: ["di"], Ann: [] };
    const f = facts({
      frozen,
      moves: [
        { week: 12, at: 1, kind: "pickup", adds: [], drops: [{ key: "di", owner: "Bea" }] },
        { week: 13, at: 1, kind: "pickup", adds: [{ key: "di", owner: "Bea" }], drops: [] },
      ],
    });

    expect(costOf(f, "Bea", "di").barred).toBe("dropped");
    expect(costOf(f, "Ann", "ace").barred).toBe("frozen");
  });

  it("ignores the freeze where the league has none", () => {
    const f = facts({ frozen: { Ann: [] } });
    const open = keeperCostsFor({ facts: f, rosters: [{ owner: "Ann", keys: ["ace"] }], rule: { ...RULE, freezeWeek: null }, adpRound: () => 1 });

    expect(open[0]!.barred).toBe(null);
  });
});

describe("pickupRounds", () => {
  it("takes a round earlier for each further pickup kept", () => {
    expect(pickupRounds(3, RULE)).toEqual([10, 9, 8]);
    expect(pickupRounds(2, { ...RULE, pickupStep: 0 })).toEqual([10, 10]);
  });
});

describe("fitsLineup", () => {
  it("keeps only what one lineup can start", () => {
    expect(fitsLineup(["QB", "QB"], SLOTS)).toBe(false);
    expect(fitsLineup(["WR", "WR", "WR"], SLOTS)).toBe(true);
    expect(fitsLineup(["RB", "RB", "RB", "RB"], SLOTS)).toBe(false);
    expect(fitsLineup(["TE", "K", "DEF"], SLOTS)).toBe(true);
  });
});
