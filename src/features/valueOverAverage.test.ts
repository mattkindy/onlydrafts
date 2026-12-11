import { describe, expect, it } from "vitest";
import {
  extremes,
  PLAYS_PER_GAME,
  valueOverAverage,
  type TargetGroup,
  type TeamValue,
  type ValuePlay,
  type ValueSettings,
} from "./valueOverAverage.js";

/** hardly any pull to the starting point, so a fit on exact plays gives the effects back */
const LOOSE: ValueSettings = { priorGames: 0.001, carry: 0, garbageWeight: 1 };

const PER_GAME = 30;

/** one offence's plays against one defence in one week, every play worth the same */
function drive(
  season: number,
  week: number,
  offence: string,
  defence: string,
  epa: number,
  extra: Partial<ValuePlay> = {},
  count = PER_GAME,
): ValuePlay[] {
  return Array.from({ length: count }, () => ({
    season, week, offence, defence, kind: "pass" as const, epa, success: epa > 0 ? 1 : 0, ...extra,
  }));
}

/**
 * Six clubs over four weeks. A's offence meets only C and D, the two good
 * defences, and B's meets only E and F, the two soft ones. A and B are
 * the same offence. Week 4 is there so the clubs do not fall into two
 * halves that only ever play each other, which would leave the fit unable
 * to set one half's offences against the other's.
 */
const OFFENCE: Record<string, number> = { A: 0.1, B: 0.1, C: 0, D: 0, E: -0.1, F: -0.1 };
const DEFENCE: Record<string, number> = { A: 0, B: 0, C: -0.3, D: -0.3, E: 0.3, F: 0.3 };
const SCHEDULE: [number, string, string][] = [
  [1, "A", "C"], [1, "B", "E"], [1, "D", "F"],
  [2, "A", "D"], [2, "B", "F"], [2, "C", "E"],
  [3, "C", "F"], [3, "D", "E"],
  [4, "E", "F"], [4, "C", "D"],
];

function scheduled(season: number, offence = OFFENCE, defence = DEFENCE): ValuePlay[] {
  return SCHEDULE.flatMap(([week, one, other]) => [
    ...drive(season, week, one, other, offence[one]! + defence[other]!),
    ...drive(season, week, other, one, offence[other]! + defence[one]!),
  ]);
}

/** a repeatable stand-in for noise */
function noise(seed: number): () => number {
  let state = seed;

  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;

    return state / 4294967296 - 0.5;
  };
}

function noisySeason(season: number, weeks: number, seed: number): ValuePlay[] {
  const next = noise(seed);
  const clubs = ["A", "B", "C", "D", "E", "F"];
  const plays: ValuePlay[] = [];

  for (let week = 1; week <= weeks; week++) {
    for (let i = 0; i < clubs.length; i += 2) {
      const one = clubs[(i + week) % clubs.length]!;
      const other = clubs[(i + 1 + 2 * week) % clubs.length]!;

      if (one === other) {
        continue;
      }

      for (let p = 0; p < 12; p++) {
        const epa = 3 * next();

        plays.push({
          season, week, offence: one, defence: other, kind: p % 3 === 0 ? "run" : "pass",
          epa, success: epa > 0 ? 1 : 0, target: p % 3 === 1 ? "WR" : undefined,
          winProbability: 0.5 + next() * 0.98,
        });
      }
    }
  }

  return plays;
}

const passOffence = (ratings: Map<string, TeamValue>, team: string) => ratings.get(team)!.offence.pass.epa;
const passDefence = (ratings: Map<string, TeamValue>, team: string) => ratings.get(team)!.defence.pass.epa;

describe("valueOverAverage", () => {
  it("rates an offence that met only good defences above its plain average", () => {
    const value = valueOverAverage(scheduled(2022), LOOSE);
    const rated = value.before(2022, 5);
    const raw = value.rawBefore(2022, 5);

    expect(passOffence(raw, "A")).toBeLessThan(0);
    expect(passOffence(rated, "A")).toBeGreaterThan(passOffence(raw, "A") + 0.2);
    // and the one that met only soft defences is marked down to the same place
    expect(passOffence(rated, "B")).toBeLessThan(passOffence(raw, "B") - 0.2);
    expect(passOffence(rated, "A")).toBeCloseTo(passOffence(rated, "B"), 3);
  });

  it("gives back the effects the plays were made from, each against the average club", () => {
    const rated = valueOverAverage(scheduled(2022), LOOSE).before(2022, 5);

    for (const team of Object.keys(OFFENCE)) {
      expect(passOffence(rated, team)).toBeCloseTo(OFFENCE[team]!, 3);
      expect(passDefence(rated, team)).toBeCloseTo(DEFENCE[team]!, 3);
    }
  });

  it("still marks the hard schedule up under a real pull to the middle", () => {
    const value = valueOverAverage(scheduled(2022), { priorGames: 2, carry: 0, garbageWeight: 1 });

    expect(passOffence(value.before(2022, 5), "A")).toBeGreaterThan(passOffence(value.rawBefore(2022, 5), "A"));
  });

  it("reads no play from the week it rates or any later one", () => {
    const plays = [...noisySeason(2021, 8, 7), ...noisySeason(2022, 8, 11)];
    const changed = plays.map((play) =>
      play.season === 2022 && play.week >= 4
        ? { ...play, epa: play.epa * -5 + 1, success: 1 - play.success, offence: play.defence, defence: play.offence }
        : play);
    const later = [...changed, ...noisySeason(2023, 8, 13), ...drive(2022, 4, "A", "Z", 9), ...drive(2022, 9, "Z", "B", -9)];
    const settings: ValueSettings = { priorGames: 4, carry: 0.5, garbageWeight: 0.5 };

    expect(valueOverAverage(later, settings).before(2022, 4)).toEqual(valueOverAverage(plays, settings).before(2022, 4));
    expect(valueOverAverage(later, settings).rawBefore(2022, 4)).toEqual(valueOverAverage(plays, settings).rawBefore(2022, 4));
    // week 1 of the season after reads all of 2022, so there the change must show
    expect(valueOverAverage(later, settings).before(2023, 1)).not.toEqual(valueOverAverage(plays, settings).before(2023, 1));
  });

  it("starts a season on last season's final rating cut by the carry", () => {
    const plays = [...scheduled(2021), ...scheduled(2022)];
    const settings: ValueSettings = { priorGames: 4, carry: 0.5, garbageWeight: 1 };
    const value = valueOverAverage(plays, settings);
    const final = value.final(2021);
    const opening = value.before(2022, 1);

    for (const team of Object.keys(OFFENCE)) {
      expect(passOffence(opening, team)).toBeCloseTo(0.5 * passOffence(final, team), 10);
      expect(passDefence(opening, team)).toBeCloseTo(0.5 * passDefence(final, team), 10);
    }

    // with no carry and no plays there is nothing to say
    const blank = valueOverAverage(plays, { ...settings, carry: 0 }).before(2022, 1);

    expect(passOffence(blank, "A")).toBe(0);
  });

  it("starts from a final rating handed to it where last season's plays are not there", () => {
    const settings: ValueSettings = { priorGames: 4, carry: 0.5, garbageWeight: 1 };
    const both = valueOverAverage([...scheduled(2021), ...noisySeason(2022, 6, 7)], settings);
    const final = both.final(2021);
    const alone = valueOverAverage(noisySeason(2022, 6, 7), settings, (season) =>
      (season === 2021 ? final : undefined));

    for (const week of [1, 4, 7]) {
      for (const team of Object.keys(OFFENCE)) {
        expect(passOffence(alone.before(2022, week), team))
          .toBeCloseTo(passOffence(both.before(2022, week), team), 10);
        expect(passDefence(alone.before(2022, week), team))
          .toBeCloseTo(passDefence(both.before(2022, week), team), 10);
      }
    }

    // and it is the plays that are read where both are there
    const misled = valueOverAverage([...scheduled(2021), ...noisySeason(2022, 6, 7)], settings, () =>
      new Map());

    expect(passOffence(misled.before(2022, 1), "A"))
      .toBeCloseTo(passOffence(both.before(2022, 1), "A"), 10);
  });

  it("lets this season's games outweigh the starting point as they arrive", () => {
    // A was the best offence last season and is the worst in this one
    const turned = { ...OFFENCE, A: -0.4 };
    const plays = [...scheduled(2021, { ...OFFENCE, A: 0.4 }), ...scheduled(2022, turned)];
    const value = valueOverAverage(plays, { priorGames: 0.5, carry: 1, garbageWeight: 1 });
    const byWeek = [1, 2, 3].map((week) => passOffence(value.before(2022, week), "A"));

    expect(byWeek[0]).toBeGreaterThan(0.1);
    expect(byWeek[1]).toBeLessThan(byWeek[0]!);
    expect(byWeek[2]).toBeLessThan(byWeek[1]!);
    expect(byWeek[2]).toBeLessThan(0);
  });

  it("pulls every rating toward the middle as priorGames grows", () => {
    const plays = scheduled(2022);
    const light = valueOverAverage(plays, { priorGames: 1, carry: 0, garbageWeight: 1 }).before(2022, 5);
    const heavy = valueOverAverage(plays, { priorGames: 16, carry: 0, garbageWeight: 1 }).before(2022, 5);

    for (const team of ["C", "E"]) {
      expect(Math.abs(passDefence(heavy, team))).toBeLessThan(Math.abs(passDefence(light, team)));
      expect(Math.sign(passDefence(heavy, team))).toBe(Math.sign(passDefence(light, team)));
    }
  });

  it("keeps every side's ratings centred on the average club", () => {
    const rated = valueOverAverage(noisySeason(2022, 8, 3), { priorGames: 4, carry: 0.5, garbageWeight: 1 }).before(2022, 9);
    const sum = (pick: (rating: TeamValue) => number) => [...rated.values()].reduce((total, r) => total + pick(r), 0);

    expect(sum((r) => r.offence.pass.epa)).toBeCloseTo(0, 10);
    expect(sum((r) => r.defence.run.success)).toBeCloseTo(0, 10);
    expect(sum((r) => r.defence.WR.epa)).toBeCloseTo(0, 10);
  });

  it("counts a play in a decided game by the garbage time weight", () => {
    const real = scheduled(2022);
    // A piles up points once the game is gone
    const late = drive(2022, 2, "A", "D", 2, { winProbability: 0.99 });
    const without = valueOverAverage(real, LOOSE).before(2022, 5);
    const ignored = valueOverAverage([...real, ...late], { ...LOOSE, garbageWeight: 0 }).before(2022, 5);
    const counted = valueOverAverage([...real, ...late], LOOSE).before(2022, 5);
    const half = valueOverAverage([...real, ...late], { ...LOOSE, garbageWeight: 0.5 }).before(2022, 5);

    expect(ignored).toEqual(without);
    expect(passOffence(counted, "A")).toBeGreaterThan(passOffence(half, "A"));
    expect(passOffence(half, "A")).toBeGreaterThan(passOffence(without, "A"));
    expect(half.get("A")!.offencePlays.pass).toBe(2 * PER_GAME + 0.5 * PER_GAME);
  });

  it("rates a defence against each position group apart", () => {
    // every defence is the same against wide receivers; E gives it up to tight ends
    const plays = SCHEDULE.flatMap(([week, one, other]) =>
      [[one, other], [other, one]].flatMap(([offence, defence]) =>
        (["WR", "TE", "RB"] as TargetGroup[]).flatMap((target) =>
          drive(2022, week, offence!, defence!, target === "TE" && defence === "E" ? 0.6 : 0, { target }, 6))));
    const rated = valueOverAverage(plays, LOOSE).before(2022, 5);

    expect(rated.get("E")!.defence.TE.epa).toBeGreaterThan(0.4);
    expect(rated.get("E")!.defence.WR.epa).toBeCloseTo(0, 6);
    expect(rated.get("C")!.defence.TE.epa).toBeLessThan(0);
    // a pass at a tight end is still a pass
    expect(rated.get("E")!.defence.pass.epa).toBeGreaterThan(0.1);
    expect(rated.get("E")!.defencePlays.TE).toBe(24);
    expect(rated.get("E")!.defencePlays.pass).toBe(72);
  });

  it("gives the plain average less the league's as the baseline", () => {
    const raw = valueOverAverage(scheduled(2022), LOOSE).rawBefore(2022, 3);
    // weeks 1 and 2: six games, every club's offence out twice
    const league = SCHEDULE.filter(([week]) => week < 3)
      .reduce((sum, [, one, other]) => sum + OFFENCE[one]! + DEFENCE[other]! + OFFENCE[other]! + DEFENCE[one]!, 0) / 12;

    expect(passOffence(raw, "A")).toBeCloseTo(0.1 - 0.3 - league, 10);
    expect(passDefence(raw, "C")).toBeCloseTo((0.1 - 0.3 + -0.1 - 0.3) / 2 - league, 10);
    expect(raw.get("A")!.offence.run.epa).toBe(0);
  });

  it("will not fit with no pull at all", () => {
    expect(() => valueOverAverage([], { priorGames: 0, carry: 0, garbageWeight: 1 })).toThrow();
  });

  it("puts the prior in plays by the facet's own count per game", () => {
    expect(PLAYS_PER_GAME.pass).toBeGreaterThan(PLAYS_PER_GAME.run);
    expect(PLAYS_PER_GAME.WR).toBeGreaterThan(PLAYS_PER_GAME.TE);
  });
});

describe("extremes", () => {
  it("names the lowest and highest clubs by one rating", () => {
    const rated = valueOverAverage(scheduled(2022), LOOSE).before(2022, 5);
    const ends = extremes(rated, (r) => r.defence.pass.epa, 2);

    expect([...ends.lowest].sort()).toEqual(["C", "D"]);
    expect([...ends.highest].sort()).toEqual(["E", "F"]);
  });

  it("never names a club at both ends", () => {
    const rated = valueOverAverage(scheduled(2022), LOOSE).before(2022, 5);
    const ends = extremes(rated, (r) => r.defence.pass.epa, 5);

    expect(ends.lowest.size).toBe(3);
    expect([...ends.lowest].filter((team) => ends.highest.has(team))).toEqual([]);
  });
});
