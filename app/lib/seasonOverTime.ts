/**
 * The season a week at a time, for the charts on the stats tab: after
 * each week played, each team's all-play record so far, its recent
 * scoring, and its playoff chance as it would have read then.
 *
 * The first two come straight off the weeks the provider has scored. The
 * third plays the season out again from each week, the results up to it
 * settled and everything after it drawn. Nothing kept says what each
 * roster looked like back then, so every week is played with the rosters
 * as they stand today: a team that traded for a star in week 9 has him
 * in week 2 as well. The chart says so in as many words.
 *
 * This file needs nothing but the season's own arithmetic, so the worker
 * that plays the weeks out can carry it without the rest of the page.
 */

import type { Matchup } from "./providers.ts";
import type { SeedRules } from "./tiebreaks.ts";
import {
  playoffOdds, seasonOf, winShare, type SeedRow, type Strength, type TeamSeason,
} from "./seasonStats.ts";

/** one figure a team a week, the first week first, null where it had none yet */
export type ByWeek = Map<string, (number | null)[]>;

/**
 * The season table after each week played, the first week first. Only
 * the records are wanted here, so no lineup is measured against the best
 * the roster had.
 */
export function seasonsByWeek(played: { week: number; games: Matchup[] }[]): TeamSeason[][] {
  return played.map((_, at) => seasonOf(played.slice(0, at + 1), null, () => undefined));
}

/**
 * Each team's all-play share after every week: the share of the other
 * teams' scores it has beaten so far, a tie counting half. It is the
 * season table's own record over the weeks up to each one, so the last
 * week ends on the figure the table shows.
 */
export function allPlayByWeek(seasons: TeamSeason[][]): ByWeek {
  const out: ByWeek = new Map();

  seasons.forEach((season, at) => {
    for (const team of season) {
      const line = out.get(team.owner) ?? seasons.map(() => null);
      const games = team.allWins + team.allLosses + team.allTies;

      line[at] = games ? winShare(team.allWins, team.allLosses, team.allTies) : null;
      out.set(team.owner, line);
    }
  });

  return out;
}

/** how many weeks the points chart averages over */
export const RECENT_WEEKS = 3;

/**
 * A team's scoring averaged over its last few weeks, each week's figure
 * the mean of that week and the ones just before it. A single week
 * swings by forty points either way, and twelve lines doing that cross
 * so often that none can be followed. The weeks before there are enough
 * behind them have no figure, rather than one that swings as much as a
 * single week does. A week without a game is left out of the average
 * rather than counted as nothing.
 */
export function recentPoints(weekly: (number | null)[], span = RECENT_WEEKS): (number | null)[] {
  return weekly.map((_, at) => {
    if (at < span - 1) {
      return null;
    }

    const some = weekly.slice(at - span + 1, at + 1)
      .filter((w): w is number => w !== null);

    return some.length ? some.reduce((a, b) => a + b, 0) / some.length : null;
  });
}

/** everything the season played out from one week needs, for the worker */
export interface ReplayAsk {
  /** the last week whose results stand, 0 for none: the season from the start */
  after: number;
  /** the table after that week */
  table: SeedRow[];
  /** the pairings of every week after it through the regular season */
  weeks: [string, string][][];
  /** each of those weeks' strengths, lined up with `weeks` */
  byWeek: Map<string, Strength>[];
  /** the strengths for a week with none of its own */
  strength: Map<string, Strength>;
  playoffTeams: number;
  rules: SeedRules;
  divisionOf: Map<string, number>;
  draws: number;
}

/**
 * How often each team made the playoffs in the season played out from
 * one week. No bracket is played, since only getting in is charted, and
 * nobody's path is followed.
 */
export function replayFrom(ask: ReplayAsk): Record<string, number> {
  const run = playoffOdds({
    table: ask.table,
    weeks: ask.weeks,
    strength: ask.strength,
    byWeek: ask.byWeek,
    playoffTeams: ask.playoffTeams,
    rules: ask.rules,
    divisionOf: ask.divisionOf,
    draws: ask.draws,
  });

  return Object.fromEntries(run.odds.map((o) => [o.owner, o.playoffs]));
}

/** each team's chance in the season played out from one week */
export interface ReplayAnswer {
  after: number;
  chances: Record<string, number>;
}

/**
 * The replays laid out as lines, a team each, by the week each was
 * played from: the first figure is the season from the start.
 */
export function chanceLines(said: ReplayAnswer[]): ByWeek {
  const out: ByWeek = new Map();
  const last = Math.max(-1, ...said.map((s) => s.after));

  for (const { after, chances } of said) {
    for (const [owner, chance] of Object.entries(chances)) {
      const line = out.get(owner) ?? Array.from({ length: last + 1 }, () => null);

      line[after] = chance;
      out.set(owner, line);
    }
  }

  return out;
}
