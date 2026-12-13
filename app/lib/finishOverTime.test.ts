import { describe, expect, it } from "vitest";

import {
  emptyFinish, finishOf, finishSays, gamesAhead, paysIn, roomOf, scoredBefore, seasonTotal,
  withRanges, withWeek, FANTASY_WEEKS, type FinishFile,
} from "./finishOverTime.ts";
import type { Pays, Player } from "./scoring.ts";

const PAYS: Pays = { rec: 0.5 };

/** a receiver who catches `catches` for `yards` a game, with these weeks played */
function receiver(
  key: string, yards: number, catches: number, played: [number, number][] = [],
  more: Partial<Player> = {},
): Player {
  return {
    name: key,
    key,
    position: "WR",
    projected: { recYds: yards, receptions: catches },
    sim: { games: 17 },
    bye: 9,
    weeks: played.map(([w, recYds]) => ({ w, opp: "v NE", of: 1, played: { recYds } })),
    ...more,
  } as Player;
}

describe("a player's season total", () => {
  const ace = receiver("ace", 80, 6, [[1, 100], [2, 50], [3, 0]]);

  it("banks the weeks before the one asked about", () => {
    expect(scoredBefore(ace, 3, PAYS)).toBeCloseTo(15);
    expect(scoredBefore(ace, 4, PAYS)).toBeCloseTo(15);
    expect(scoredBefore(ace, 1, PAYS)).toBe(0);
  });

  it("counts the games left to week 17, his bye left out", () => {
    // weeks 1 to 17 less the bye in week 9
    expect(gamesAhead(receiver("b", 80, 6), 1, undefined)).toBeCloseTo(16);
    expect(gamesAhead(receiver("b", 80, 6), 10, undefined)).toBeCloseTo(8);
    expect(gamesAhead(receiver("b", 80, 6), FANTASY_WEEKS + 1, undefined)).toBe(0);
  });

  it("takes a reserve listing's weeks off what is left", () => {
    const fit = gamesAhead(receiver("b", 80, 6), 10, undefined);
    const hurt = gamesAhead(receiver("b", 80, 6), 10, "IR");

    expect(hurt).toBeLessThan(fit / 2);
  });

  it("adds what is banked to points per game times the games left", () => {
    const b = receiver("b", 80, 6, [[1, 100]]);

    // 11 points per game for 16 games, then 10 banked from week 1
    expect(seasonTotal(b, 2, undefined, PAYS)).toBeCloseTo(10 + 11 * gamesAhead(b, 2, undefined));
  });
});

describe("finishOf", () => {
  it("ranks each position on its own, the most points first", () => {
    const players = [
      receiver("low", 40, 3),
      receiver("high", 90, 7),
      { ...receiver("back", 200, 0), position: "RB" } as Player,
      { ...receiver("kick", 900, 0), position: "K" } as Player,
    ];
    const ranks = finishOf(players, 1, {}, PAYS);

    expect(ranks.get("high")?.rank).toBe(1);
    expect(ranks.get("low")?.rank).toBe(2);
    expect(ranks.get("back")?.rank).toBe(1);
    expect(ranks.has("kick")).toBe(false);
  });

  it("moves a receiver up in a league that pays for catches", () => {
    const players = [receiver("catches", 60, 9), receiver("yards", 85, 3)];

    expect(finishOf(players, 1, {}, paysIn("standard")).get("yards")?.rank).toBe(1);
    expect(finishOf(players, 1, {}, paysIn("ppr")).get("catches")?.rank).toBe(1);
  });
});

describe("withWeek", () => {
  const players = [receiver("ace", 90, 7), receiver("bo", 50, 4)];

  it("adds a week's column in its place, widening every line", () => {
    let file = withWeek(emptyFinish(2026), 3, players, {});

    file = withWeek(file, 1, players, {});

    expect(file.weeks).toEqual([1, 3]);
    expect(file.rooms.half["ace"]!.rank).toEqual([1, 1]);
    expect(file.rooms.half["bo"]!.rank).toEqual([2, 2]);
  });

  it("writes over a week it already has", () => {
    const first = withWeek(emptyFinish(2026), 2, players, {});
    const again = withWeek(first, 2, [receiver("ace", 10, 0), receiver("bo", 50, 4)], {});

    expect(again.weeks).toEqual([2]);
    expect(again.rooms.half["ace"]!.rank).toEqual([2]);
  });

  it("leaves a new player's earlier weeks empty", () => {
    const first = withWeek(emptyFinish(2026), 1, players, {});
    const later = withWeek(first, 2, [...players, receiver("cy", 70, 5)], {});

    expect(later.rooms.half["cy"]!.rank).toEqual([null, 2]);
    expect(later.rooms.half["cy"]!.points[0]).toBe(null);
  });

  it("keeps only players who rank near the top in some week", () => {
    const many = Array.from({ length: 120 }, (_, i) => receiver(`wr${i}`, 120 - i, 5));
    const file = withWeek(emptyFinish(2026), 1, many, {});

    expect(Object.keys(file.rooms.half)).toHaveLength(96);
    expect(file.rooms.half["wr0"]!.rank).toEqual([1]);
    expect(file.rooms.half["wr119"]).toBeUndefined();
  });
});

describe("roomOf and finishSays", () => {
  it("picks the room by what a catch pays", () => {
    expect(roomOf({ rec: 1 })).toBe("ppr");
    expect(roomOf({ rec: 0.5 })).toBe("half");
    expect(roomOf({})).toBe("standard");
    expect(roomOf(null)).toBe("standard");
  });

  it("says a finish the way people do", () => {
    expect(finishSays("WR", 14)).toBe("WR14");
  });
});

describe("withRanges", () => {
  /** how a game of his and a season of his vary, the way the board ships them */
  const spread = {
    game: { ev: 11, q1: 7, mid: 10, q3: 14, low: 4, high: 19 },
    sim: { ev: 180, q1: 150, mid: 178, q3: 210, low: 120, high: 240, games: 16 },
  } as Partial<Player>;
  const played = (yards: number) =>
    Array.from({ length: 13 }, (_, i) => [i + 1, yards] as [number, number]);
  const field = Array.from({ length: 30 }, (_, i) =>
    receiver(`r${i}`, 90 - i * 2, 6, played(90 - i * 2), spread));
  const file = withRanges(
    withWeek(withWeek(emptyFinish(2026), 1, field, {}), 14, field, {}), field);
  const line = (key: string) => file.rooms.half[key]!;

  it("puts his finish inside its own range", () => {
    for (const key of ["r0", "r5", "r20"]) {
      line(key).rank.forEach((rank, at) => {
        expect(line(key).best![at]).toBeLessThanOrEqual(rank!);
        expect(line(key).worst![at]).toBeGreaterThanOrEqual(rank!);
      });
    }

    expect(line("r0").best).toEqual([1, 1]);
  });

  it("narrows as the season has fewer games left to draw", () => {
    const width = (at: number) => line("r10").worst![at]! - line("r10").best![at]!;

    expect(width(1)).toBeLessThan(width(0));
    expect(width(0)).toBeGreaterThan(2);
  });

  it("draws the same ranges from the same board", () => {
    expect(withRanges(file, field)).toEqual(file);
  });

  it("keeps the players the file dropped above the ones they ranked over", () => {
    const two: FinishFile = {
      season: 2026,
      weeks: [10],
      rooms: {
        standard: {},
        ppr: {},
        // four men the file did not keep ranked between nobody and these two
        half: { r0: { rank: [5], points: [200] }, r1: { rank: [6], points: [150] } },
      },
    };
    const ranged = withRanges(two, field);

    expect(ranged.rooms.half["r0"]!.best![0]).toBeGreaterThanOrEqual(5);
    expect(ranged.rooms.half["r1"]!.worst![0]).toBeLessThanOrEqual(6);
  });
});
