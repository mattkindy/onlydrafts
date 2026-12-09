import { describe, expect, it } from "vitest";

import type { Matchup, Side } from "./providers.ts";
import {
  movedSince, PARTS, placesOf, powerByWeek, rankPower, RECENT_FROM, sharesOf, weightsAt,
  type Figures, type Part,
} from "./powerRank.ts";

const game = (a: string, pa: number, b: string, pb: number): Matchup => ({
  sides: [
    { owner: a, points: pa, starters: [], bench: [] },
    { owner: b, points: pb, starters: [], bench: [] },
  ],
});

// four teams over three weeks of a four-week regular season: ann scores
// most, bo and dee tie on 95 in the second week, and week 4 is to come
const played = [
  { week: 1, games: [game("ann", 120, "bo", 100), game("cy", 90, "dee", 80)] },
  { week: 2, games: [game("ann", 110, "cy", 115), game("bo", 95, "dee", 95)] },
  { week: 3, games: [game("ann", 130, "dee", 70), game("bo", 105, "cy", 100)] },
];
const pairs: Record<number, [string, string][]> = {
  1: [["ann", "bo"], ["cy", "dee"]],
  2: [["ann", "cy"], ["bo", "dee"]],
  3: [["ann", "dee"], ["bo", "cy"]],
  4: [["ann", "bo"], ["cy", "dee"]],
};
const ranked = (weeks = played, lastRegular = 4) => powerByWeek({
  played: weeks, slots: null, positionOf: () => undefined, lastRegular,
  pairsOf: (week) => pairs[week] ?? [],
});

describe("how much each measure counts", () => {
  const SEASON = 14;
  const all = Array.from({ length: SEASON }, (_, i) => weightsAt(i + 1, SEASON));

  it("leans on scoring early, when the record counts little", () => {
    const first = sharesOf(all[0]!);

    expect(first.record).toBeLessThan(0.1);
    expect(first.scored + first.possible + first.allPlay).toBeGreaterThan(0.65);
  });

  it("counts the record for more every week, and most of all by the end", () => {
    for (let i = 1; i < SEASON; i++) {
      expect(all[i]!.record).toBeGreaterThan(all[i - 1]!.record);
    }

    const last = all[SEASON - 1]!;

    expect(PARTS.every((part) => part === "record" || last[part] < last.record)).toBe(true);
  });

  it("adds the last three weeks' scoring once there are four weeks", () => {
    expect(all.slice(0, RECENT_FROM - 1).map((w) => w.recent)).toEqual([0, 0, 0]);
    expect(all.slice(RECENT_FROM - 1).every((w) => w.recent > 0)).toBe(true);
  });

  it("lets the schedule left fade to nothing as the weeks run out", () => {
    for (let i = 1; i < SEASON; i++) {
      expect(all[i]!.schedule).toBeLessThan(all[i - 1]!.schedule);
    }

    expect(weightsAt(SEASON, SEASON).schedule).toBe(0);
    expect(weightsAt(SEASON + 2, SEASON).schedule).toBe(0);
  });

  it("never counts a measure against a team, and its shares make a whole", () => {
    for (const w of all) {
      expect(PARTS.every((part) => w[part] >= 0)).toBe(true);
      expect(PARTS.reduce((sum, part) => sum + sharesOf(w)[part], 0)).toBeCloseTo(1);
    }
  });
});

describe("a measure's places", () => {
  it("puts the most first, or the least where less is better", () => {
    expect(placesOf([10, 30, 20]).map((p) => p.shown)).toEqual([3, 1, 2]);
    expect(placesOf([10, 30, 20], true).map((p) => p.shown)).toEqual([1, 3, 2]);
  });

  it("shares the places teams level span, and shows them both on the better", () => {
    const places = placesOf([5, 5, 3]);

    expect(places.map((p) => p.place)).toEqual([1.5, 1.5, 3]);
    expect(places.map((p) => p.shown)).toEqual([1, 1, 3]);
    expect(places.map((p) => p.tied)).toEqual([true, true, false]);
  });

  it("counts figures a rounding apart as level", () => {
    expect(placesOf([0.1 + 0.2, 0.3]).map((p) => p.place)).toEqual([1.5, 1.5]);
  });

  it("puts a team with no figure in the middle, neither helped nor hurt", () => {
    const places = placesOf([10, null, 20, 30]);

    expect(places[1]).toEqual({ value: null, place: 2.5, shown: null, tied: false });
    expect(places.map((p) => p.shown)).toEqual([3, null, 2, 1]);
  });
});

describe("blending the measures", () => {
  const flat = (owner: string, by: Partial<Figures>, rest: number) => ({
    owner,
    figures: { ...Object.fromEntries(PARTS.map((part) => [part, rest])), ...by } as Figures,
  });

  it("ranks the team ahead on what counts most first", () => {
    // ann leads the record alone; bo leads everything else
    const teams = [flat("ann", { record: 10, steady: 2, schedule: 2 }, 1),
      flat("bo", { record: 1, steady: 1, schedule: 1 }, 2)];
    const rows = rankPower(teams, weightsAt(14, 14));

    expect(rows.map((r) => r.owner)).toEqual(["bo", "ann"]);
    expect(rows.map((r) => r.rank)).toEqual([1, 2]);
  });

  it("weighs a record more late in the season than early", () => {
    const teams = [flat("lucky", { record: 10, steady: 30, schedule: 120 }, 1),
      flat("good", { record: 1, steady: 10, schedule: 100 }, 2)];
    const gap = (week: number) => {
      const rows = rankPower(teams, weightsAt(week, 14));
      const of = (owner: string) => rows.find((r) => r.owner === owner)!.score;

      return of("lucky") - of("good");
    };

    expect(gap(14)).toBeLessThan(gap(2));
  });

  it("splits teams level on the blend by points for", () => {
    const teams = [
      flat("ann", { record: 2, scored: 900 }, 1),
      flat("bo", { record: 1, scored: 1000 }, 1),
    ];
    // only the record and points for count, and each leads one of them
    const even = Object.fromEntries(PARTS.map((part) => [part, 0])) as Record<Part, number>;
    const rows = rankPower(teams, { ...even, record: 1, scored: 1 });

    expect(rows[0]!.score).toBeCloseTo(rows[1]!.score);
    expect(rows.map((r) => r.owner)).toEqual(["bo", "ann"]);
  });
});

describe("power rankings week by week", () => {
  const weeks = ranked();
  const after = (week: number, owner: string) =>
    weeks.find((w) => w.week === week)!.rows.find((r) => r.owner === owner)!;

  it("ranks every team after every week played, each its own place", () => {
    expect(weeks.map((w) => w.week)).toEqual([1, 2, 3]);

    for (const w of weeks) {
      expect(w.rows.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
    }
  });

  it("reads each measure off the weeks so far", () => {
    const ann = after(3, "ann").parts;
    const bo = after(3, "bo").parts;

    // ann won two of three; bo won one, tied one and lost one
    expect(ann.record.value).toBe(2);
    expect(bo.record.value).toBe(1.5);
    // ann beat all three others in weeks 1 and 3 and two in week 2; bo's tie counts half
    expect(ann.allPlay.value).toBe(8);
    expect(bo.allPlay.value).toBe(4.5);
    expect(ann.scored.value).toBe(360);
    // the last three weeks average, and how far the weeks spread round it
    expect(ann.recent.value).toBe(120);
    expect(ann.steady.value).toBeCloseTo(Math.sqrt(200 / 3));
    expect(bo.steady.value).toBeCloseTo(Math.sqrt(50 / 3));
    // with no bench to read, every lineup was its best
    expect(ann.coach.value).toBe(1);
    expect(ann.possible.value).toBe(360);
  });

  it("ranks the steadier scorer and the easier schedule first", () => {
    // bo's weeks spread least; cy's last opponent, dee, scores least per game
    expect(after(3, "bo").parts.steady.shown).toBe(1);
    expect(after(3, "cy").parts.schedule.value).toBeCloseTo(245 / 3);
    expect(after(3, "cy").parts.schedule.shown).toBe(1);
    expect(after(3, "bo").parts.schedule.shown).toBe(4);
  });

  it("averages every opponent left at its points per game so far", () => {
    // after week 1: ann has cy (90), dee (80) and bo (100) still to play
    expect(after(1, "ann").parts.schedule.value).toBeCloseTo(90);
    expect(after(1, "dee").parts.schedule.value).toBeCloseTo((100 + 120 + 90) / 3);
  });

  it("has no schedule left once the regular season is played", () => {
    const done = ranked([...played, { week: 4, games: [game("ann", 100, "bo", 90), game("cy", 80, "dee", 85)] }]);

    expect(done[3]!.rows.every((r) => r.parts.schedule.value === null)).toBe(true);
  });

  it("ties two teams with the same record, and puts the best of the season first", () => {
    expect(after(3, "ann").parts.record).toMatchObject({ shown: 1, tied: true, place: 1.5 });
    expect(after(3, "cy").parts.record).toMatchObject({ shown: 1, tied: true });
    expect(weeks[2]!.rows.map((r) => r.owner)).toEqual(["ann", "cy", "bo", "dee"]);
  });

  it("blends the places by the week's weights", () => {
    // week 3 of 4: record 2.375, all-play and points for 2.125, points
    // possible 1.625, consistency and coach 0.5, schedule 0.25, out of 9.5
    expect(after(3, "ann").score).toBeCloseTo((1.5 * 2.375 + 2.125 + 2.125 + 1.625 + 2 * 0.5 + 2.5 * 0.5 + 2 * 0.25) / 9.5);
  });

  it("says how far a team moved since the week before", () => {
    const moves = weeks[2]!.rows.map((r) => [r.owner, movedSince(weeks[1], r)]);
    const before = new Map(weeks[1]!.rows.map((r) => [r.owner, r.rank]));

    for (const [owner, move] of moves) {
      expect(move).toBe(before.get(owner as string)! - after(3, owner as string).rank);
    }

    expect(movedSince(undefined, after(1, "ann"))).toBeNull();
  });
});

describe("how well a team set its lineups", () => {
  const side = (owner: string, starters: [string, string, number][], bench: [string, number][] = []): Side => ({
    owner,
    points: starters.reduce((sum, [, , pts]) => sum + pts, 0),
    starters: starters.map(([key, slot, points]) => ({ key, slot, points })),
    bench: bench.map(([key, points]) => ({ key, points })),
  });
  const POS: Record<string, string> = { qb1: "QB", rb1: "RB", rb2: "RB", wr1: "WR", te1: "TE", rb3: "RB" };

  it("is what its starters scored over the most its roster could have", () => {
    const [week] = powerByWeek({
      played: [{
        week: 1,
        games: [{
          sides: [
            side("ann", [["qb1", "QB", 20], ["rb1", "RB", 10], ["wr1", "FLEX", 5]], [["rb3", 15]]),
            side("bo", [["qb1", "QB", 18], ["rb2", "RB", 12], ["te1", "FLEX", 1]]),
          ],
        }],
      }],
      slots: ["QB", "RB", "FLEX", "BN"],
      positionOf: (key) => POS[key],
      lastRegular: 14,
      pairsOf: () => [],
    });
    const of = (owner: string) => week!.rows.find((r) => r.owner === owner)!.parts;

    // ann's 15 on the bench beat the 5 in the flex: 35 of a possible 45
    expect(of("ann").possible.value).toBe(45);
    expect(of("ann").coach.value).toBeCloseTo(35 / 45);
    expect(of("bo").coach.value).toBe(1);
    expect(of("bo").coach.shown).toBe(1);
  });
});
