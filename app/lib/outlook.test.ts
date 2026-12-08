import { describe, expect, it } from "vitest";

import {
  atLeast, binsOf, chancesFrom, expectedOf, gamesOf, rankAhead, stepFor,
  weekQuantile, weekRowsOf, weeksAheadOf, weekShapeOf, type WeekBands,
} from "./outlook.ts";
import { playChance } from "./availability.ts";
import type { Player } from "./scoring.ts";
import type { SlateRow } from "./slate.ts";

/** a wideout averaging ten, his weeks spread the way the board ships them */
const wideout = (weeks: NonNullable<Player["weeks"]>, more: Partial<Player> = {}): Player => ({
  name: "Test Wideout", key: "test-wideout", position: "WR", team: "AAA",
  ppg: 10, games: 17,
  game: { ev: 10, mid: 10, low: 4, q1: 7, q3: 13, high: 17 },
  weeks,
  ...more,
});

const band: WeekBands = { pts: 10, low: 4, q1: 7, q3: 13, high: 17 };

/** a slate row as the page has it after the injury report is laid over */
const slateRow = (more: Partial<SlateRow>): SlateRow => ({
  playerId: "test-wideout", name: "Test Wideout", position: "WR", team: "AAA",
  opponent: "v BBB", home: true, ours: 10, sleeper: 10, blend: 10,
  floor: 4, q1: 7, q3: 13, ceiling: 17, catches: 4,
  questionable: false, ruledOut: false, gamesMissedRecent: 0, absenceShare: 0,
  ...more,
} as SlateRow);

describe("a week's shape", () => {
  it("puts every week somewhere, the ones he sits included", () => {
    const bins = binsOf(band, 0.7, 2, 24);
    const total = bins.reduce((sum, b) => sum + b.share, 0);

    expect(bins).toHaveLength(12);
    expect(total + 0.3).toBeCloseTo(1, 6);
  });

  /** the same week, as far below the middle as above it */
  const even: WeekBands = { pts: 10, low: 4, q1: 7, q3: 13, high: 16 };

  it("reads the shipped percentiles back as chances", () => {
    // the floor is the tenth, the quartiles the quartiles, the ceiling the ninetieth
    expect(atLeast(band, 1, 4)).toBeCloseTo(0.9, 6);
    expect(atLeast(band, 1, 7)).toBeCloseTo(0.75, 6);
    expect(atLeast(band, 1, 13)).toBeCloseTo(0.25, 6);
    expect(atLeast(band, 1, 17)).toBeCloseTo(0.1, 6);
    // a week as wide each way has its middle half way between the quartiles
    expect(atLeast(even, 1, 10)).toBeCloseTo(0.5, 6);
    // and a man two in three to play gets two thirds of each
    expect(atLeast(even, 2 / 3, 10)).toBeCloseTo(1 / 3, 6);
    expect(atLeast(band, 0.5, 0)).toBe(1);
  });

  it("does not take his line for his middle week", () => {
    // a week with a long top end: his average sits above his middle week,
    // and he beats it less than half the time, as 2026's players did
    const skewed: WeekBands = { pts: 11, low: 3, q1: 6, q3: 14, high: 22 };

    expect(atLeast(skewed, 1, 11)).toBeLessThan(0.5);
    expect(atLeast(skewed, 1, 11)).toBeGreaterThan(0.35);
  });

  it("rises all the way, with no bar below nothing", () => {
    const edges = Array.from({ length: 40 }, (_, i) => i);
    const below = edges.map((x) => atLeast(band, 1, x));

    expect(below.every((p, i) => i === 0 || p <= below[i - 1]!)).toBe(true);
    expect(binsOf(band, 1, 2, 24).every((b) => b.share >= 0)).toBe(true);
  });

  it("counts a week he sits as nothing in the middle week", () => {
    expect(weekQuantile(even, 1, 0.5)).toBeCloseTo(10, 4);
    expect(weekQuantile(even, 0.5, 0.5)).toBe(0);
    expect(weekQuantile(even, 0.5, 0.75)).toBeCloseTo(10, 4);
  });

  it("steps the bars by a round number, a dozen or so of them", () => {
    expect(stepFor(12)).toBe(1);
    expect(stepFor(30)).toBe(2);
    expect(stepFor(38)).toBe(2.5);
    expect(stepFor(60)).toBe(5);
  });
});

describe("the weeks still to come", () => {
  const weeks = [
    { w: 12, opp: "v AAA", of: 1, played: { receptions: 4, recYds: 60 } },
    { w: 13, opp: "@ BBB", of: 1, blend: 12, catches: 5 },
    // his bye is week 14, so the board has no week for it
    { w: 15, opp: "v CCC", of: 1, blend: 9, catches: 4 },
    { w: 16, opp: "@ DDD", of: 1, blend: 11, catches: 4 },
    { w: 17, opp: "v EEE", of: 1, blend: 10, catches: 4 },
    { w: 18, opp: "@ FFF", of: 1, blend: 10, catches: 4 },
  ];

  it("takes the weeks through the league's last, and skips his bye and the weeks behind him", () => {
    const p = wideout(weeks, { bye: 14 });
    const rows = weekRowsOf(p, { rec: 0.5 }, 0.5);
    const ahead = weeksAheadOf(p, rows, 13, 17);

    expect(ahead.map((w) => w.w)).toEqual([13, 15, 16, 17]);
    expect(ahead.map((w) => w.band.pts)).toEqual([12, 9, 11, 10]);
    // a healthy man is counted on for each
    expect(ahead.every((w) => w.chance === 1)).toBe(true);
  });

  it("counts on a healthy man who has missed games before, so his weeks add up", () => {
    const p = wideout(weeks, { bye: 14, games: 12 });
    const rows = weekRowsOf(p, { rec: 0.5 }, 0.5);
    const ahead = weeksAheadOf(p, rows, 13, 17);

    expect(ahead.map((w) => w.chance)).toEqual([1, 1, 1, 1]);
    expect(expectedOf(ahead)).toBeCloseTo(12 + 9 + 11 + 10, 6);
  });

  it("counts a man on reserve as out for the weeks the list costs him", () => {
    const p = wideout(weeks, { bye: 14 });
    const rows = weekRowsOf(p, { rec: 0.5 }, 0.5);
    const ahead = weeksAheadOf(p, rows, 13, 17, "IR");

    expect(ahead.map((w) => w.chance)).toEqual([0, 0, 0, 0]);
    // and a questionable one at the report's chance this week, healthy after
    const questionable = chancesFrom(p, 13, "Questionable");

    expect(questionable(13)).toBe(playChance("Questionable"));
    expect(questionable(13)).toBeLessThan(1);
    expect(questionable(15)).toBe(1);
  });

  it("takes the chance the slate marked him down by for the slate's own week", () => {
    const p = wideout(weeks, { bye: 14 });
    const row = slateRow({
      blend: 6.6, floor: 0, q1: 0, playChance: 0.66,
      full: { ours: 10, sleeper: 10, blend: 10, floor: 4, q1: 7 },
    });
    const rows = weekRowsOf(p, { rec: 0.5 }, 0.5, { week: 13, row });
    const [now] = weeksAheadOf(p, rows, 13, 17, "Questionable");

    // what he does if he plays, at the slate's chance, not marked down twice
    expect(now!.chance).toBe(0.66);
    expect(now!.band.pts).toBe(10);
    expect(now!.band.low).toBe(4);
  });

  it("counts a man ruled out on the slate as out that week", () => {
    const p = wideout(weeks, { bye: 14 });
    const row = slateRow({
      ours: 0, sleeper: 0, blend: 0, floor: 0, q1: 0, q3: 0, ceiling: 0,
    });
    const rows = weekRowsOf(p, { rec: 0.5 }, 0.5, { week: 13, row });

    expect(weeksAheadOf(p, rows, 13, 17)[0]!.chance).toBe(0);
  });
});

describe("a defence, which the board gives no weeks", () => {
  const defence = { name: "PHI", key: "phi", position: "DEF", team: "PHI" } as Player;

  it("takes this week from the slate rather than calling it a bye", () => {
    const row = slateRow({ position: "DEF", team: "PHI", opponent: "ARI", home: false,
      blend: 10.1, floor: 4.5, q1: 6.9, q3: 13, ceiling: 16.4 });
    const rows = weekRowsOf(defence, {}, 0.5, { week: 13, row });

    expect(rows).toHaveLength(1);
    expect(rows[0]!.week).toMatchObject({ w: 13, opp: "@ ARI" });
    expect(rows[0]!.band).toEqual({ pts: 10.1, low: 4.5, q1: 6.9, q3: 13, high: 16.4 });
  });

  it("still has a bye where the slate says so", () => {
    const row = slateRow({ position: "DEF", team: "PHI", bye: true,
      ours: 0, sleeper: 0, blend: 0, floor: 0, q1: 0, q3: 0, ceiling: 0 });

    expect(weekRowsOf(defence, {}, 0.5, { week: 10, row })).toEqual([]);
  });
});

describe("what the weeks add up to", () => {
  const ahead = [13, 14, 15, 16].map((w) => ({ w, opp: "v AAA", band, chance: 1 }));

  it("adds up the lines and the games, a doubtful week at its chance", () => {
    const four = [...ahead.slice(0, 3), { ...ahead[3]!, chance: 0.5 }];

    expect(expectedOf(four)).toBeCloseTo(35, 6);
    expect(gamesOf(four)).toBeCloseTo(3.5, 6);
  });

  it("ranks him at his position among the players with anything to add", () => {
    const totals = [
      { key: "a", position: "WR", ev: 50 },
      { key: "b", position: "WR", ev: 40 },
      { key: "c", position: "RB", ev: 60 },
      { key: "d", position: "WR", ev: 0 },
    ];

    expect(rankAhead(totals, "b")).toEqual({ rank: 2, of: 2 });
    expect(rankAhead(totals, "c")).toEqual({ rank: 1, of: 1 });
    expect(rankAhead(totals, "d")).toBeNull();
  });
});

describe("a week drawn as bars", () => {
  const band: WeekBands = { pts: 18.4, low: 9, q1: 14, q3: 23, high: 29 };
  const row = { week: { w: 13, opp: "@ NYG", of: 1 }, band, got: null };

  it("adds the bars and the week he sits up to every week", () => {
    const shape = weekShapeOf({ ...row, full: band, chance: 0.8 }, "QB")!;

    expect(shape.bins.reduce((sum, b) => sum + b.share, 0) + shape.sits).toBeCloseTo(1, 6);
    expect(shape.showSits).toBe(true);
  });

  it("marks the bars in his middle half and his 80% range, and asks his position's marks", () => {
    const shape = weekShapeOf(row, "QB")!;
    const middle = shape.bins.filter((b) => b.kind === "in50");

    expect(middle.every((b) => (b.from + b.to) / 2 >= 14 && (b.from + b.to) / 2 <= 23)).toBe(true);
    expect(shape.marks.map((m) => m.at)).toEqual([15, 20, 25, 30]);
    expect(shape.marks[0]!.chance).toBeCloseTo(atLeast(band, 1, 15), 9);
  });

  it("has nothing to draw for a man ruled out", () => {
    expect(weekShapeOf({ ...row, full: band, chance: 0 }, "QB")).toBeNull();
  });
});
