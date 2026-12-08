import { describe, expect, it } from "vitest";
import { OUT_BACK } from "./availability.ts";
import type { Line } from "./matchups.ts";
import { pairedByBracket, type Matchup, type Side } from "./providers.ts";
import type { Player } from "./scoring.ts";
import type { WeekRef } from "./slate.ts";
import { lastWeekOf, projectedSide, slateAhead, weeksAhead } from "./weekAhead.ts";

const player = (key: string, position: string, blend: number, more: Partial<Player> = {}): Player => ({
  key, name: key, position, team: "KC",
  game: { ev: 10, low: 4, q1: 7, q3: 13, high: 18 },
  weeks: [14, 15, 16, 17].map((w) => ({ w, opp: "v NE", of: 1, blend })),
  ...more,
});

describe("weeksAhead", () => {
  const built: WeekRef[] = [
    { season: 2026, week: 12, file: "a" }, { season: 2026, week: 13, file: "b" },
  ];

  it("lists the weeks after the newest built one, through the league's last", () => {
    expect(weeksAhead(built, 17).map((w) => [w.week, w.ahead, w.file]))
      .toEqual([[14, true, ""], [15, true, ""], [16, true, ""], [17, true, ""]]);
  });

  it("has nothing past the end of the NFL season, or with nothing built", () => {
    expect(weeksAhead(built, 25).at(-1)!.week).toBe(18);
    expect(weeksAhead(built, 13)).toEqual([]);
    expect(weeksAhead([], 17)).toEqual([]);
  });
});

describe("lastWeekOf", () => {
  it("adds a week a round to the regular season", () => {
    expect(lastWeekOf({ lastRegularWeek: 14, playoffTeams: 6 })).toBe(17);
    expect(lastWeekOf({ lastRegularWeek: 14, playoffTeams: 4 })).toBe(16);
    expect(lastWeekOf({ lastRegularWeek: 17, playoffTeams: 8 })).toBe(18);
    expect(lastWeekOf(null)).toBe(18);
  });
});

describe("slateAhead", () => {
  const ahead = (players: Player[], listed = new Map()) =>
    slateAhead({ players, season: 2026, week: 16, coming: 14, perCatch: 0.5, listed });

  it("prices a week from the board's line for it, laid out in the season game's shape", () => {
    const slate = ahead([player("a", "WR", 15)]);
    const row = slate.rows[0]!;

    expect(slate.ahead).toBe(true);
    expect(row.blend).toBe(15);
    expect([row.floor, row.q1, row.q3, row.ceiling]).toEqual([6, 10.5, 19.5, 27]);
    expect(row.lineFrom).toBe("board");
  });

  it("leaves a man on bye that week without a row", () => {
    const resting = player("b", "RB", 12, {
      weeks: [{ w: 14, opp: "v NE", of: 1, blend: 12 }, { w: 15, opp: "@ BUF", of: 1, blend: 12 }],
    });

    expect(ahead([resting]).rows).toEqual([]);
  });

  it("prices a man ruled out today at his chance of being back by then", () => {
    const listed = new Map([["c", { name: "c", status: "Out" }]]);
    const row = ahead([player("c", "WR", 10)], listed).rows[0]!;

    // ruled out for week 14, so week 16 is his second game back
    expect(row.playChance).toBeCloseTo(OUT_BACK[1]!);
    expect(row.blend).toBeCloseTo(10 * OUT_BACK[1]!, 1);
    // short of the chance a floor needs, so the bottom of the week is a zero
    expect(row.floor).toBe(0);
    expect(row.ceiling).toBe(18);
  });

  it("has nothing for a man on reserve, anywhere in his week", () => {
    const listed = new Map([["d", { name: "d", status: "IR" }]]);
    const row = ahead([player("d", "RB", 14)], listed).rows[0]!;

    expect(row.ruledOut).toBe(true);
    expect([row.blend, row.floor, row.q1, row.q3, row.ceiling]).toEqual([0, 0, 0, 0, 0]);
  });

  it("does not hold a questionable tag today against a game weeks away", () => {
    const listed = new Map([["e", { name: "e", status: "Questionable" }]]);
    const row = ahead([player("e", "TE", 9)], listed).rows[0]!;

    expect(row.blend).toBe(9);
    expect(row.playChance).toBeUndefined();
  });
});

describe("projectedSide", () => {
  const slots = ["QB", "RB", "WR", "WR", "TE", "FLEX", "K", "DEF", "BN", "BN"];
  const line = (position: string, blend: number) =>
    ({ position, blend, team: null, opponent: null } as unknown as Line);
  const lines = new Map<string, Line>([
    ["qb", line("QB", 20)], ["rb1", line("RB", 18)], ["rb2", line("RB", 12)],
    ["wr1", line("WR", 15)], ["wr2", line("WR", 11)], ["wr3", line("WR", 9)],
    ["te", line("TE", 8)], ["k", line("K", 7)], ["def", line("DEF", 6)],
    ["bye", line("WR", 0)],
  ]);
  const played = (key: string) => ({ key, points: 3 });
  const side: Side = {
    owner: "me",
    points: 40,
    // today's lineup, which starts a receiver on bye and leaves a back on the bench
    starters: [
      { ...played("qb"), slot: "QB" }, { ...played("rb1"), slot: "RB" },
      { ...played("wr1"), slot: "WR" }, { ...played("bye"), slot: "WR" },
      { ...played("te"), slot: "TE" }, { ...played("wr3"), slot: "FLEX" },
      { ...played("k"), slot: "K" }, { ...played("def"), slot: "DEF" },
    ],
    bench: [played("rb2"), played("wr2")],
  };

  it("starts the best the roster has that week, narrowest slot first", () => {
    const set = projectedSide(side, slots, (p) => lines.get(p.key) ?? null);

    expect(set.starters.map((p) => `${p.slot}:${p.key}`)).toEqual([
      "QB:qb", "RB:rb1", "WR:wr1", "WR:wr2", "TE:te", "FLEX:rb2", "K:k", "DEF:def",
    ]);
    expect(set.bench.map((p) => p.key).sort()).toEqual(["bye", "wr3"]);
  });

  it("has scored nothing yet", () => {
    const set = projectedSide(side, slots, (p) => lines.get(p.key) ?? null);

    expect(set.points).toBe(0);
    expect([...set.starters, ...set.bench].every((p) => p.points === 0)).toBe(true);
    expect(set.bench.some((p) => "slot" in p)).toBe(false);
  });
});

describe("pairedByBracket", () => {
  const sideOf = (owner: string): Side => ({ owner, points: 0, starters: [], bench: [] });
  // what Sleeper hands back for a playoff week before it is set: last
  // season's pairings, or the regular season's
  const games: Matchup[] = [
    { sides: [sideOf("ann"), sideOf("bo")] },
    { sides: [sideOf("cy"), sideOf("di")] },
    { sides: [sideOf("ed"), sideOf("fy")] },
  ];

  it("pairs the week's sides the way the bracket does, for that round only", () => {
    const paired = pairedByBracket(games, [
      { round: 0, a: "cy", b: "fy" }, { round: 0, a: "di", b: "ed" }, { round: 1, a: "ann", b: "cy" },
    ], 0);

    expect(paired.map((g) => g.sides.map((s) => s.owner))).toEqual([["cy", "fy"], ["di", "ed"]]);
  });

  it("drops a pairing naming a team the week does not have", () => {
    expect(pairedByBracket(games, [{ round: 0, a: "cy", b: "zed" }], 0)).toEqual([]);
  });
});
