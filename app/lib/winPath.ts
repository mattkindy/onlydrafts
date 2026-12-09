/**
 * How a matchup's chances moved through its week: the chance before any
 * game kicked off, then going into each group of games after it, then
 * where it ended (or stands now). "35% before kickoff, 52% after Thursday
 * night, 28% after the early games, won."
 *
 * Each point is the game priced as it stood when that group of games
 * kicked off: the starters whose games came before it keep what they
 * scored, and the rest have their whole game to come. The groups are the
 * kickoff windows a fan knows (Thursday night, the early and late Sunday
 * games, Sunday night, Monday night), read from the scoreboard's kickoffs.
 *
 * Only the windows are known for a week gone by: inside a window the
 * chance moved with every play, and nothing kept those moments.
 */

import { lineFor, standingFor, type GameState, type Lines } from "./matchups.ts";
import type { Matchup, Side } from "./providers.ts";
import type { SlateRow } from "./slate.ts";
import { GROUP_SPAN, kickoffsOf, PREGAME_DRAWS, windowSays } from "./weekReport.ts";

export interface PathPoint {
  /** what the point is: "before kickoff", "after Thursday night", "final", "now" */
  label: string;
  /** the same, short enough to sit under the figure */
  short: string;
  /** your side's chance to win at that point, zero to one */
  odds: number;
  /** where the point sits in the week, in epoch ms, for the gap between points */
  at: number;
  /** the games that moved the chance here from the point before: "the early games" */
  by?: string;
}

/** a window as it reads under the figure */
const SHORT: Record<string, string> = {
  "Thursday night": "Thu",
  "the morning game": "am",
  "the early games": "1pm",
  "the late games": "4pm",
  "Sunday night": "SNF",
  "Monday night": "MNF",
};

/** each kickoff window's first kickoff, in order: kickoffs within GROUP_SPAN of a window's first are in it */
export function windowsOf(kickoffs: number[]): number[] {
  const starts: number[] = [];

  for (const at of [...new Set(kickoffs)].sort((a, b) => a - b)) {
    const open = starts[starts.length - 1];

    if (open === undefined || at - open > GROUP_SPAN) {
      starts.push(at);
    }
  }

  return starts;
}

/** a side with the starters whose games start at or after `from` back to no points */
function asOf(side: Side, startsAt: (key: string) => number | undefined, from: number): Side {
  const starters = side.starters.map((s) => {
    const at = startsAt(s.key);

    return at !== undefined && at >= from ? { ...s, points: 0 } : s;
  });

  return { ...side, starters, points: starters.reduce((sum, s) => sum + s.points, 0) };
}

/**
 * The matchup's chance for side `at` going into each kickoff window that
 * has started, then its result or its chance now. Null where a kickoff is
 * missing, or nobody in the game plays.
 */
export function winPath(input: {
  game: Matchup;
  at: 0 | 1;
  rows: Map<string, SlateRow>;
  states: Map<string, GameState>;
  lines?: Lines;
  /** the chance now, as the page prices it, for a week still being played */
  now?: number;
  clock?: number;
  draws?: number;
}): PathPoint[] | null {
  const { game, at, rows, states, lines } = input;
  const clock = input.clock ?? Date.now();
  const kickoffs = kickoffsOf(game, rows, states, lines);

  if (!kickoffs?.size) {
    return null;
  }

  const starts = windowsOf([...kickoffs.values()]);
  const teamOf = new Map(game.sides.flatMap((side) => side.starters).map((s) =>
    [s.key, lineFor(s, rows, lines)?.team]));
  const startsAt = (key: string) => {
    const team = teamOf.get(key);

    return team ? kickoffs.get(team) : undefined;
  };
  const points: PathPoint[] = [];

  starts.forEach((from, k) => {
    if (from > clock) {
      return;
    }

    const before = new Map<string, GameState>();

    for (const [team, kickoff] of kickoffs) {
      before.set(team, kickoff >= from ? { where: "pre", left: 1 } : { where: "post", left: 0 });
    }

    const priced: Matchup = {
      ...game,
      sides: [asOf(game.sides[0], startsAt, from), asOf(game.sides[1], startsAt, from)],
    };
    const { odds } = standingFor(priced, {
      rows, states: before, ...(lines ? { lines } : {}), draws: input.draws ?? PREGAME_DRAWS,
    });
    const after = k === 0 ? "" : windowSays(starts[k - 1]!);

    points.push({
      label: k === 0 ? "before kickoff" : `after ${after}`,
      short: k === 0 ? "start" : SHORT[after] ?? after,
      odds: odds[at]!,
      at: from,
      ...(k === 0 ? {} : { by: after }),
    });
  });

  if (!points.length) {
    return points;
  }

  const over = [...kickoffs.keys()].every((team) => states.get(team)?.where === "post");
  const last = starts[starts.length - 1]!;
  const lastStarted = starts.filter((from) => from <= clock).at(-1)!;

  if (over) {
    const mine = game.sides[at].points;
    const theirs = game.sides[at === 0 ? 1 : 0].points;

    points.push({
      label: "final", short: "final",
      odds: mine > theirs ? 1 : mine < theirs ? 0 : 0.5,
      at: last + 4 * 3600 * 1000,
      by: windowSays(last),
    });
  } else if (input.now !== undefined) {
    points.push({
      label: "now", short: "now", odds: input.now,
      at: Math.max(clock, points.at(-1)!.at), by: windowSays(lastStarted),
    });
  }

  return points;
}
