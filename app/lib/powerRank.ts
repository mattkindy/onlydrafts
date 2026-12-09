/**
 * Power rankings: where each team stands on eight measures of its season,
 * blended into one order, after every week played.
 *
 * Each measure ranks the league, 1st the best, and a team's power rank is
 * the order of its weighted average rank. Ranks rather than the figures
 * themselves, so a measure in points and one in wins weigh alike, and a
 * team miles ahead on one measure gains no more from it than a team just
 * ahead.
 *
 * How much each measure counts moves through the season. A few weeks in,
 * a record says more about who a team happened to play than about the
 * team, so its scoring carries the ranking; the record counts for more
 * each week until it counts most. The schedule left fades as there is
 * less of it.
 *
 * Every figure comes off the weeks the provider has scored, the same way
 * the season table works them out, so week 13's ranking is what it would
 * have said the night week 13 ended.
 */

import type { Matchup } from "./providers.ts";
import { seasonOf } from "./seasonStats.ts";

/** the eight measures */
export type Part =
  | "record" | "allPlay" | "steady" | "possible" | "scored" | "recent" | "coach" | "schedule";

/** the measures in the order a team's breakdown lists them */
export const PARTS: Part[] = [
  "record", "allPlay", "steady", "possible", "scored", "recent", "coach", "schedule",
];

/**
 * The measures where less is better: a team whose scoring barely moves
 * from week to week, and a schedule left against the weakest scorers.
 */
const LEAST_FIRST = new Set<Part>(["steady", "schedule"]);

/** how much each measure counts, in no unit: only their shares of the total matter */
export type Weights = Record<Part, number>;

/** the week the last few weeks' scoring starts to count, once there are enough of them */
export const RECENT_FROM = 4;

/** how many weeks the recent scoring averages */
export const RECENT_SPAN = 3;

/**
 * How much each measure counts after a week of the regular season.
 *
 * Early on, points for, points possible and the all-play record carry it,
 * and the record counts little. The record grows steadily and ends worth
 * the most. The last three weeks' scoring joins once there are four
 * weeks, so it is not just the season again. The schedule left fades to
 * nothing as the weeks run out. Consistency and lineup setting count a
 * little throughout. The figures are a judgement, not fitted: change them
 * here and every ranking follows.
 */
export function weightsAt(week: number, lastRegular: number): Weights {
  // how far through the regular season the week is, from nothing to all of it
  const through = Math.min(1, Math.max(0, week / Math.max(1, lastRegular)));

  return {
    record: 0.5 + 2.5 * through,
    allPlay: 2.5 - 0.5 * through,
    scored: 2.5 - 0.5 * through,
    possible: 2 - 0.5 * through,
    recent: week >= RECENT_FROM ? 1 : 0,
    steady: 0.5,
    coach: 0.5,
    schedule: 1 - through,
  };
}

/** each measure's share of the whole, for saying how much each counts */
export function sharesOf(weights: Weights): Weights {
  const total = PARTS.reduce((sum, part) => sum + weights[part], 0) || 1;

  return Object.fromEntries(PARTS.map((part) => [part, weights[part] / total])) as Weights;
}

/** one team's place on one measure */
export interface Place {
  /** the figure itself, null where the team has none, a schedule with nothing left */
  value: number | null;
  /**
   * Its place for the blend, 1 the best. Teams level share the places
   * they span, so two level for 1st are both 1.5, and a team with no
   * figure sits in the middle, neither helped nor hurt.
   */
  place: number;
  /** its place as a table says it, teams level both on the best: 1st and 1st, then 3rd */
  shown: number | null;
  /** whether another team has the same figure */
  tied: boolean;
}

/** figures closer than this are the same figure, so sums added in a different order still tie */
const LEVEL = 1e-9;

/**
 * Each figure's place among them, most first or least first. Nulls are
 * left out of the order and put in the middle of it.
 */
export function placesOf(values: (number | null)[], leastFirst = false): Place[] {
  const known = values.filter((v): v is number => v !== null);
  const middle = (values.length + 1) / 2;

  return values.map((value) => {
    if (value === null) {
      return { value, place: middle, shown: null, tied: false };
    }

    const ahead = known.filter((v) => (leastFirst ? v < value - LEVEL : v > value + LEVEL)).length;
    const level = known.filter((v) => Math.abs(v - value) <= LEVEL).length;

    return { value, place: ahead + (level + 1) / 2, shown: ahead + 1, tied: level > 1 };
  });
}

/** one team's figures on the eight measures */
export type Figures = Record<Part, number | null>;

/** one team's power ranking after a week */
export interface PowerRow {
  owner: string;
  /** its power rank, 1st the best, every team its own */
  rank: number;
  /** the weighted average of its places, the lower the better */
  score: number;
  parts: Record<Part, Place>;
}

/**
 * The league in power order from each team's figures: each measure
 * ranked, the places blended by the weights, and the blend ranked. Two
 * teams level on the blend are split by points for, then by name, so
 * the order is the same every time.
 */
export function rankPower(teams: { owner: string; figures: Figures }[], weights: Weights): PowerRow[] {
  const places = new Map(PARTS.map((part) => [
    part, placesOf(teams.map((t) => t.figures[part]), LEAST_FIRST.has(part)),
  ]));
  const total = PARTS.reduce((sum, part) => sum + weights[part], 0) || 1;
  const rows = teams.map((t, i) => {
    const parts = Object.fromEntries(PARTS.map((part) => [part, places.get(part)![i]!])) as Record<Part, Place>;
    const score = PARTS.reduce((sum, part) => sum + weights[part] * parts[part].place, 0) / total;

    return { owner: t.owner, rank: 0, score, parts };
  });

  rows.sort((a, b) => (Math.abs(a.score - b.score) > LEVEL ? a.score - b.score : 0)
    || (b.parts.scored.value ?? 0) - (a.parts.scored.value ?? 0)
    || a.owner.localeCompare(b.owner));
  rows.forEach((row, i) => {
    row.rank = i + 1;
  });

  return rows;
}

/** a team's running totals through the weeks so far */
interface Running {
  owner: string;
  /** wins with ties as halves, and games played */
  won: number;
  games: number;
  /** the same against every other team each week */
  allWon: number;
  pf: number;
  /** the most its lineups could have scored */
  best: number;
  /** its score each week it played */
  scores: number[];
}

/** the mean of some numbers, null for none */
const meanOf = (values: number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;

/** how far a team's weeks spread round its own average: their standard deviation */
function spreadOf(scores: number[]): number | null {
  const mean = meanOf(scores);

  return mean === null ? null : Math.sqrt(meanOf(scores.map((s) => (s - mean) ** 2))!);
}

/** one week of power rankings, the week played through */
export interface PowerWeek {
  week: number;
  rows: PowerRow[];
}

/**
 * Every team's power ranking after each week played, the first week
 * first. Each week is read once for its records, scores and best
 * lineups, and the totals run on from there.
 *
 * The schedule left after a week is the average points per game, so far,
 * of the opponents each team still has in the regular season, an
 * opponent met twice counting twice. Points per game so far, rather than
 * the simulation's projection, since the projection is today's rosters
 * and would rewrite the weeks behind.
 */
export function powerByWeek(input: {
  played: { week: number; games: Matchup[] }[];
  slots: string[] | null;
  positionOf: (key: string) => string | undefined;
  lastRegular: number;
  /** the pairings of a week of the regular season, for the schedule still to play */
  pairsOf: (week: number) => [string, string][];
}): PowerWeek[] {
  const running = new Map<string, Running>();

  return input.played.map((one) => {
    for (const team of seasonOf([one], input.slots, input.positionOf)) {
      const so = running.get(team.owner) ?? {
        owner: team.owner, won: 0, games: 0, allWon: 0, pf: 0, best: 0, scores: [],
      };

      so.won += team.wins + team.ties / 2;
      so.games += team.wins + team.losses + team.ties;
      so.allWon += team.allWins + team.allTies / 2;
      so.pf += team.pf;
      so.best += team.best;
      so.scores.push(...team.weekly.filter((w): w is number => w !== null));
      running.set(team.owner, so);
    }

    const perGame = new Map([...running.values()].map((t) => [t.owner, t.games ? t.pf / t.games : 0]));
    const ahead = new Map<string, number[]>();

    for (let week = one.week + 1; week <= input.lastRegular; week++) {
      for (const [a, b] of input.pairsOf(week)) {
        for (const [me, them] of [[a, b], [b, a]] as const) {
          const theirs = perGame.get(them);

          if (theirs !== undefined) {
            const mine = ahead.get(me) ?? [];

            mine.push(theirs);
            ahead.set(me, mine);
          }
        }
      }
    }

    const teams = [...running.values()].map((t) => ({
      owner: t.owner,
      figures: {
        record: t.won,
        allPlay: t.allWon,
        steady: spreadOf(t.scores),
        possible: t.best,
        scored: t.pf,
        recent: meanOf(t.scores.slice(-RECENT_SPAN)),
        coach: t.best > 0 ? t.pf / t.best : null,
        schedule: meanOf(ahead.get(t.owner) ?? []),
      },
    }));

    return { week: one.week, rows: rankPower(teams, weightsAt(one.week, input.lastRegular)) };
  });
}

/**
 * How far a team moved between two weeks' rankings, places up the table
 * counting as more: 2 for 5th to 3rd. Null where it was not ranked the
 * week before.
 */
export function movedSince(before: PowerWeek | undefined, now: PowerRow): number | null {
  const was = before?.rows.find((r) => r.owner === now.owner);

  return was ? was.rank - now.rank : null;
}
