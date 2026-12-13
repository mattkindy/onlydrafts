/**
 * A defence's week while its game is on.
 *
 * The provider's running total pays the points-allowed bracket at the
 * score as it stands, so a defence has the shutout's 10 the moment its
 * game kicks off. Adding a share of its line on top counted that bracket
 * twice, and a 7-point defence read 17 at kickoff. So here the bracket it
 * has now comes back out, the bracket it is likely to finish in goes back
 * in, and only the rest of its line (sacks, takeaways, scores and whatever
 * else the league pays) is scaled by the time left.
 *
 * What it still gives up is drawn as the scores the other side has left:
 * a count of them for the time remaining, each a touchdown or a field
 * goal. The pace of scores comes from its line's chance of each bracket,
 * so at kickoff the bracket part adds up to what the line already said
 * and the whole week is the pregame one again.
 *
 * The game simulator does all of this play by play from half time on.
 * This is for before then, and for the pages that price every matchup at
 * once without it.
 */

import type { PlayerStats } from "./boxScore.ts";
import { DEFENCE_BRACKETS, STANDARD_DEFENCE } from "./defenceExtras.ts";

type Pays = Record<string, number>;

/** the most points each bracket holds, the last one holding the rest */
const BRACKET_TOPS = [0, 6, 13, 20, 27, 34, Infinity];

/** about where a side lands inside each bracket, for its points on average */
const BRACKET_MIDDLES = [0, 3.5, 10, 17, 24, 31, 39];

/** the share of NFL scores that are touchdowns, the rest field goals */
const TOUCHDOWN_SHARE = 0.6;
const TOUCHDOWN = 7;
const FIELD_GOAL = 3;
const POINTS_A_SCORE =
  TOUCHDOWN_SHARE * TOUCHDOWN + (1 - TOUCHDOWN_SHARE) * FIELD_GOAL;

/** where the count of scores stops being worth adding up */
const TAIL = 1e-7;

/**
 * A defence's chance of each bracket on average, over every defence row
 * of the 2026 slates, for a defence whose line came without its parts.
 * About 23 points against, which is an NFL side's usual.
 */
export const TYPICAL_BRACKETS: Record<string, number> = {
  pts_allow_0: 0.0113, pts_allow_1_6: 0.0358, pts_allow_7_13: 0.1198,
  pts_allow_14_20: 0.2302, pts_allow_21_27: 0.2742, pts_allow_28_34: 0.2031,
  pts_allow_35p: 0.1257,
};

/** the bracket a side's points fall in */
export function bracketOf(allowed: number): string {
  const at = BRACKET_TOPS.findIndex((top) => allowed <= top);

  return DEFENCE_BRACKETS[at < 0 ? DEFENCE_BRACKETS.length - 1 : at]!;
}

/** what a league pays for holding a side to this many points */
export const bracketPay = (allowed: number, pays: Pays) => {
  const bracket = bracketOf(allowed);

  return pays[bracket] ?? STANDARD_DEFENCE[bracket] ?? 0;
};

/** the points a defence's line expects it to give up over a whole game */
export function allowedOf(parts: Record<string, number>): number {
  let chance = 0;
  let points = 0;

  DEFENCE_BRACKETS.forEach((bracket, i) => {
    const p = parts[bracket] ?? 0;

    chance += p;
    points += p * BRACKET_MIDDLES[i]!;
  });

  return chance > 0 ? points / chance : 0;
}

/**
 * Every total the other side might still add, with its chance, lowest
 * first: a Poisson count of scores at the pace that gives `mean` points,
 * each a touchdown or a field goal.
 */
export function stillToAllow(mean: number): [number, number][] {
  const scores = Math.max(0, mean) / POINTS_A_SCORE;
  const chances = new Map<number, number>();
  let count = Math.exp(-scores);

  for (let n = 0; ; n++) {
    if (n > 0) {
      count *= scores / n;
    }

    if (n > scores && count < TAIL) {
      break;
    }

    // how many of the n are touchdowns, binomially
    let some = Math.pow(1 - TOUCHDOWN_SHARE, n);

    for (let k = 0; k <= n; k++) {
      if (k > 0) {
        some *= ((n - k + 1) / k) * (TOUCHDOWN_SHARE / (1 - TOUCHDOWN_SHARE));
      }

      const points = k * TOUCHDOWN + (n - k) * FIELD_GOAL;

      chances.set(points, (chances.get(points) ?? 0) + count * some);
    }
  }

  return [...chances.entries()].sort((a, b) => a[0] - b[0]);
}

/** the total at quantile u of a list stillToAllow made */
function totalAt(totals: [number, number][], u: number): number {
  let below = 0;

  for (const [points, chance] of totals) {
    below += chance;

    if (below >= u) {
      return points;
    }
  }

  return totals[totals.length - 1]?.[0] ?? 0;
}

export interface DefenceLive {
  /** its line's chance of each bracket, and its other parts */
  parts: Record<string, number>;
  /** what the league pays for each bracket, the standard ladder where unsaid */
  pays: Pays;
  /** the points it has given up so far */
  allowedSoFar: number;
  /** what the provider's running total has in it for that bracket */
  paidNow: number;
  /** how much of its game is still to play, zero to one */
  left: number;
}

/**
 * What a defence adds from here, draw by draw, on top of the provider's
 * running total.
 *
 * `weeks` are whole pregame weeks and `us` the quantiles they were read
 * at, so a draw with a good week for the defence is a draw where the
 * other side scores little, and the two stay tied to everything else in
 * the game the way the pregame week was.
 */
export function defenceToCome(
  weeks: number[], us: number[], live: DefenceLive,
): number[] {
  const left = Math.min(1, Math.max(0, live.left));
  const allowed = allowedOf(live.parts);
  const whole = stillToAllow(allowed);
  const rest = stillToAllow(allowed * left);

  return weeks.map((week, i) => {
    const u = 1 - (us[i] ?? 0.5);
    // the week without its bracket: sacks, takeaways, scores, extras
    const others = week - bracketPay(totalAt(whole, u), live.pays);

    return left * others +
      bracketPay(live.allowedSoFar + totalAt(rest, u), live.pays) -
      live.paidNow;
  });
}

/**
 * Where a defence stands, off what its league's feed says about it.
 *
 * The feed's stat line says how many points it has given up, and its
 * running total then has that bracket in it. With no stat line, a total
 * of zero has no bracket in it yet, and anything else is taken to have
 * the bracket its line expects by now. A line without its parts takes a
 * typical defence's.
 */
export function defenceLiveOf(
  parts: Record<string, number> | undefined, pays: Pays | undefined,
  starter: { points?: number | undefined; stats?: PlayerStats | undefined },
  left: number,
): DefenceLive {
  const paid = pays ?? STANDARD_DEFENCE;
  const its = parts ?? TYPICAL_BRACKETS;
  const known = starter.stats?.kind === "defence"
    ? starter.stats.line.allowed
    : undefined;
  const allowedSoFar = known ??
    allowedOf(its) * (1 - Math.min(1, Math.max(0, left)));
  const paidNow = known !== undefined || (starter.points ?? 0) !== 0
    ? bracketPay(allowedSoFar, paid)
    : 0;

  return { parts: its, pays: paid, allowedSoFar, paidNow, left };
}
