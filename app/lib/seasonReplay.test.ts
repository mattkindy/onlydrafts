import { describe, expect, it } from "vitest";

import type { Matchup } from "./providers.ts";
import { chanceLines, replayFrom, seasonsByWeek } from "./seasonOverTime.ts";
import { askPrint, replayAsks, replayInWorker } from "./seasonReplay.ts";
import { playoffOdds, type Strength } from "./seasonStats.ts";

const game = (a: string, pa: number, b: string, pb: number): Matchup => ({
  sides: [
    { owner: a, points: pa, starters: [], bench: [] },
    { owner: b, points: pb, starters: [], bench: [] },
  ],
});

const owners = ["ann", "bo", "cy", "dee"];

// a four week season, two weeks played: ann has won both, dee lost both
const weeks = new Map<number, Matchup[]>([
  [1, [game("ann", 120, "bo", 100), game("cy", 110, "dee", 80)]],
  [2, [game("ann", 115, "cy", 105), game("bo", 100, "dee", 90)]],
  [3, [game("ann", 0, "dee", 0), game("bo", 0, "cy", 0)]],
  [4, [game("ann", 0, "bo", 0), game("cy", 0, "dee", 0)]],
]);
const played = [1, 2].map((week) => ({ week, games: weeks.get(week)! }));
const seasons = seasonsByWeek(played);
const flat = new Map<string, Strength>(owners.map((o) => [o, { mean: 100, sd: 20 }]));
// the coming week has a team short, as a bye would leave it
const weekly = [
  new Map<string, Strength>(owners.map((o) => [o, { mean: o === "bo" ? 80 : 100, sd: 20 }])),
  new Map<string, Strength>(owners.map((o) => [o, { mean: 105, sd: 20 }])),
];
const rules = { seedBy: "wins" as const, ties: ["pf" as const], divisions: false };
const asks = replayAsks({
  weeks, seasons, coming: 3, lastRegular: 4, owners, strength: flat, weekly,
  playoffTeams: 2, rules, divisionOf: new Map(),
});

describe("the season played out again from each week", () => {
  it("starts from the season's first week and from after every week played", () => {
    expect(asks.map((a) => a.after)).toEqual([0, 1, 2]);
    expect(asks.map((a) => a.weeks.length)).toEqual([4, 3, 2]);
    expect(asks[1]!.weeks[0]).toEqual([["ann", "cy"], ["bo", "dee"]]);
  });

  it("settles the results up to each week and no further", () => {
    const winsAfter = (after: number) =>
      Object.fromEntries(asks[after]!.table.map((t) => [t.owner, t.wins]));

    expect(winsAfter(0)).toEqual({ ann: 0, bo: 0, cy: 0, dee: 0 });
    expect(winsAfter(1)).toEqual({ ann: 1, bo: 0, cy: 1, dee: 0 });
    expect(winsAfter(2)).toEqual({ ann: 2, bo: 1, cy: 1, dee: 0 });
  });

  it("plays a week already played from today's best lineups, and a week to come from its own", () => {
    const [w1, w2, w3, w4] = asks[0]!.byWeek;

    expect(w1).toBe(flat);
    expect(w2).toBe(flat);
    expect(w3).toBe(weekly[0]);
    expect(w4).toBe(weekly[1]);
  });

  it("from the latest week, is the tab's own season with nothing picked", () => {
    const own = playoffOdds({
      table: asks[2]!.table, weeks: asks[2]!.weeks, strength: flat, byWeek: weekly,
      playoffTeams: 2, rules, divisionOf: new Map(), draws: 1000,
    });

    expect(replayFrom(asks[2]!)).toEqual(
      Object.fromEntries(own.odds.map((o) => [o.owner, o.playoffs])));
  });

  it("follows a team that wins every week up, and one that loses every week down", () => {
    const lines = chanceLines(asks.map((ask) => ({ after: ask.after, chances: replayFrom(ask) })));

    expect(lines.get("ann")![2]!).toBeGreaterThan(lines.get("ann")![0]!);
    expect(lines.get("dee")![2]!).toBeLessThan(lines.get("dee")![0]!);
  });

  it("plays the weeks on this thread where there are no workers", async () => {
    const said = await replayInWorker(asks);

    expect(said.map((s) => s.after)).toEqual([0, 1, 2]);
    expect(said[2]!.chances).toEqual(replayFrom(asks[2]!));
  });
});

describe("a week's fingerprint", () => {
  it("is the same for the same ask, and moves with any strength in it", () => {
    const again = replayAsks({
      weeks, seasons, coming: 3, lastRegular: 4, owners, strength: flat, weekly,
      playoffTeams: 2, rules, divisionOf: new Map(),
    });
    const hurt = new Map(flat);

    hurt.set("cy", { mean: 90, sd: 20 });

    expect(askPrint(again[1]!)).toBe(askPrint(asks[1]!));
    expect(askPrint({ ...asks[1]!, strength: hurt, byWeek: [hurt, ...weekly] }))
      .not.toBe(askPrint(asks[1]!));
    expect(askPrint({ ...asks[1]!, playoffTeams: 3 })).not.toBe(askPrint(asks[1]!));
  });
});
