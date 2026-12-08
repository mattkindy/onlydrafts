/**
 * A defence's week, drawn, because the board ships no spread for one.
 *
 * Everyone else arrives with five figures describing how his weeks
 * vary. A defence arrives with rates and nothing around them, so a card
 * had no range to draw and nothing could ask how his bad weeks looked.
 *
 * Draws are made from a fixed seed, so the same board gives the same
 * numbers every time the page is opened.
 */

import { DEFENCE_BRACKETS, drawnExtra, paysExtras } from "./defenceExtras.ts";
import { payFor, type Parts, type Pays } from "./scoring.ts";

export interface Spread {
  ev: number;
  q1: number;
  mid: number;
  q3: number;
  low: number;
  high: number;
}

/** how many weeks to draw, enough that the quantiles stop moving */
export const DRAWS = 2000;

function mulberry32(seed: number) {
  let a = seed >>> 0;

  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** a name turned into a seed, so every player draws his own weeks */
function seedOf(name: string): number {
  let n = 2166136261;

  for (let i = 0; i < name.length; i++) {
    n = Math.imul(n ^ name.charCodeAt(i), 16777619);
  }

  return n >>> 0;
}

function poisson(rate: number, rand: () => number): number {
  if (rate <= 0) {
    return 0;
  }

  const limit = Math.exp(-rate);
  let n = 0;
  let product = rand();

  while (product > limit && n < 50) {
    n++;
    product *= rand();
  }

  return n;
}

/** which quantile each shipped figure is, in order */
const AT = [0.1, 0.25, 0.5, 0.75, 0.9];

/**
 * A run of numbers between zero and one, this name's own.
 *
 * Keyed on the name and not on the week, because a coin flipped from
 * the week alone comes up the same for everybody: every player in the
 * league was then hurt in the same weeks, and a typical side's worst
 * week came out at five points.
 */
export function streamFor(name: string, draws = DRAWS): number[] {
  const rand = mulberry32(seedOf(name));

  return Array.from({ length: draws }, () => rand());
}

/**
 * Where one number between zero and one lands on his distribution,
 * reading the five shipped figures as points on its inverse and going
 * straight between them.
 *
 * Outside the tenth and the ninetieth it follows a normal tail instead:
 * the quantile becomes a normal, and the last segment inside says how
 * many points a unit of normal is worth out there. Going straight on in
 * u put the ninety-ninth week barely above the ceiling, which left a
 * side's total far too narrow once eight of them were added up.
 */
export function weekAt(points: number[], u: number): number {
  if (u <= AT[0]!) {
    return belowAt(points, normalQuantile(u));
  }

  if (u >= AT[4]!) {
    return aboveAt(points, normalQuantile(u));
  }

  return betweenAt(points, u);
}

/**
 * The same week off the normal behind the quantile rather than the
 * quantile itself.
 *
 * The tails are already read as a normal, so handing weekAt a quantile
 * means inverting the CDF to get the normal back, and inverting it is
 * forty halvings. A copula has the normal in hand before it works out
 * the quantile, so this hands it straight over and the round trip goes
 * away. Inside the tenth and the ninetieth the two agree exactly.
 */
export function weekAtNormal(points: number[], z: number): number {
  if (z <= AT_Z[0]!) {
    return belowAt(points, z);
  }

  if (z >= AT_Z[4]!) {
    return aboveAt(points, z);
  }

  return betweenAt(points, normalCdf(z));
}

/** below the tenth, where the last segment inside sets the normal tail */
function belowAt(points: number[], z: number): number {
  const slope = (points[1]! - points[0]!) / (AT_Z[1]! - AT_Z[0]!);

  return points[0]! + (z - AT_Z[0]!) * slope;
}

/** above the ninetieth, the same way up */
function aboveAt(points: number[], z: number): number {
  const slope = (points[4]! - points[3]!) / (AT_Z[4]! - AT_Z[3]!);

  return points[4]! + (z - AT_Z[4]!) * slope;
}

/** between the two, straight from one shipped figure to the next */
function betweenAt(points: number[], u: number): number {
  let at = 1;

  while (at < AT.length - 1 && u > AT[at]!) {
    at++;
  }

  const span = (u - AT[at - 1]!) / (AT[at]! - AT[at - 1]!);

  return points[at - 1]! + span * (points[at]! - points[at - 1]!);
}

/** the five shipped figures in the order weekAt reads them */
export const pointsOf = (spread: Spread) =>
  [spread.low, spread.q1, spread.mid, spread.q3, spread.high];

/** the same week moved up or down the board by so many points */
export const shiftedBy = (spread: Spread, by: number): Spread => ({
  ev: spread.ev + by,
  q1: spread.q1 + by,
  mid: spread.mid + by,
  q3: spread.q3 + by,
  low: spread.low + by,
  high: spread.high + by,
});

/**
 * Weeks drawn from a shipped spread.
 *
 * The numbers that pick the weeks are his own by default. A caller who
 * wants his weeks to move with the rest of his game supplies them
 * instead, and as long as they are uniform his distribution is the same
 * one either way.
 */
export function weeksFromSpread(
  spread: Spread, name: string, draws = DRAWS, uniforms?: number[],
): number[] {
  const points = pointsOf(spread);
  const rand = mulberry32(seedOf(name));

  return Array.from({ length: draws }, (_, i) =>
    weekAt(points, uniforms ? uniforms[i]! : rand()));
}

/**
 * Weeks drawn from a shipped spread, off the normals a copula has
 * already added up rather than off the quantiles they turn into.
 */
export function weeksFromNormals(spread: Spread, normals: number[]): number[] {
  const points = pointsOf(spread);

  return normals.map((z) => weekAtNormal(points, z));
}

/**
 * The five shipped figures, nudged up wherever two of them are equal,
 * so going backwards from a score to a quantile never divides by zero.
 */
function rising(points: number[]): number[] {
  const out = [points[0]!];

  for (let at = 1; at < points.length; at++) {
    out.push(Math.max(points[at]!, out[at - 1]! + 1e-9));
  }

  return out;
}

/**
 * Which quantile of his week a score is at, the other way round from
 * weekAt. This is how a player's afternoon so far is read as evidence: what
 * he is on pace for goes in, and where that lands on his own
 * distribution comes out.
 */
export function quantileOf(spread: Spread, score: number): number {
  const points = rising(pointsOf(spread));

  if (score <= points[0]!) {
    const slope = (AT_Z[1]! - AT_Z[0]!) / (points[1]! - points[0]!);

    return normalCdf(AT_Z[0]! + (score - points[0]!) * slope);
  }

  if (score >= points[4]!) {
    const slope = (AT_Z[4]! - AT_Z[3]!) / (points[4]! - points[3]!);

    return normalCdf(AT_Z[4]! + (score - points[4]!) * slope);
  }

  let at = 1;

  while (at < AT.length - 1 && score > points[at]!) {
    at++;
  }

  const span = (score - points[at - 1]!) / (points[at]! - points[at - 1]!);

  return AT[at - 1]! + span * (AT[at]! - AT[at - 1]!);
}

/**
 * A run of standard normal numbers, this name's own, paired off the
 * uniform stream by Box-Muller so the factors a copula adds up are
 * normal and deterministic.
 */
export function normalStream(name: string, draws = DRAWS): number[] {
  const us = streamFor(name, draws * 2);

  return Array.from({ length: draws }, (_, i) => {
    const u = Math.max(1e-12, us[i * 2]!);

    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * us[i * 2 + 1]!);
  });
}

/** the normal CDF, Abramowitz and Stegun 7.1.26 on the error function */
export function normalCdf(z: number): number {
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - t * Math.exp(-x * x) * (
    0.254829592 + t * (-0.284496736 + t * (
      1.421413741 + t * (-1.453152027 + t * 1.061405429))));

  return 0.5 * (1 + sign * erf);
}

/** as far out as a quantile is read, since the CDF is flat past it */
const FURTHEST = 8;

/**
 * The normal CDF backwards. A quantile of a player's week goes in and the
 * normal behind it comes out, which is what turns a score he has
 * already put up into evidence about the factors a copula shares out.
 *
 * Halved rather than approximated in its own right, so it inverts the
 * CDF above exactly instead of the two disagreeing in the tails. Forty
 * halvings of sixteen leave nothing anybody can see, and this is called
 * once per player rather than once per draw.
 */
export function normalQuantile(p: number): number {
  const want = Math.min(1 - 1e-12, Math.max(1e-12, p));
  let low = -FURTHEST;
  let high = FURTHEST;

  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;

    if (normalCdf(mid) < want) {
      low = mid;
    } else {
      high = mid;
    }
  }

  return (low + high) / 2;
}

/** the five shipped quantiles as normals, for the tails weekAt extends */
const AT_Z = AT.map((p) => normalQuantile(p));

/** the counting events a defence is paid for, none of them common */
const DEFENCE_EVENTS = ["sack", "int", "fum_rec", "def_td", "safe", "blk_kick"];

const BRACKETS = DEFENCE_BRACKETS;

/**
 * How a defence's counting stats move with the points it allows: the
 * slope, per standard deviation the other side scored under or over the
 * line, of each part's rate. The build draws with the same figures;
 * `src/features/defenceWeek.ts` says where they come from.
 */
const DAY_LINK: Parts = {
  sack: -0.22, int: -0.3, fum_rec: -0.27, def_td: -0.32,
};

/**
 * The normal behind a chance, by Acklam's rational approximation, good
 * to about a billionth. `normalQuantile` above is exact but too slow to
 * call on every draw.
 */
export function probit(p: number): number {
  const q = Math.min(1 - 1e-12, Math.max(1e-12, p));
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687,
    138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866,
    66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996,
    3.754408661907416];
  const tail = (r: number) =>
    (((((c[0]! * r + c[1]!) * r + c[2]!) * r + c[3]!) * r + c[4]!) * r + c[5]!) /
    ((((d[0]! * r + d[1]!) * r + d[2]!) * r + d[3]!) * r + 1);

  if (q < 0.02425) {
    return tail(Math.sqrt(-2 * Math.log(q)));
  }

  if (q > 1 - 0.02425) {
    return -tail(Math.sqrt(-2 * Math.log(1 - q)));
  }

  const r = q - 0.5;
  const t = r * r;

  return (((((a[0]! * t + a[1]!) * t + a[2]!) * t + a[3]!) * t + a[4]!) * t + a[5]!) * r /
    (((((b[0]! * t + b[1]!) * t + b[2]!) * t + b[3]!) * t + b[4]!) * t + 1);
}

/**
 * A defence's weeks, built rather than read, because the board ships no
 * spread for one.
 *
 * Everything a defence is paid for is a rare event or a bracket. How
 * often it held a side to each bracket already is a distribution over
 * weeks, so a week takes one bracket from it rather than a share of all
 * seven, and where it landed says how good a day the defence had. The
 * counts are then drawn as rare events at the rate we expect, moved by
 * DAY_LINK for that day: a defence that holds a side well under the line
 * tends to have the sacks and takeaways to go with it.
 *
 * A league that pays for more than the standard ladder (return yards,
 * fourth-down stops and the like) gets those from a real week that
 * landed in the same bracket, as `defenceExtras.ts` explains. One that
 * pays nothing more draws exactly the weeks it always did.
 */
export function defenceWeeks(
  parts: Parts, pays: Pays, name: string, draws = DRAWS,
): number[] {
  const rand = mulberry32(seedOf(name));
  const weights = BRACKETS.map((at) => parts[at] ?? 0);
  const total = weights.reduce((sum, n) => sum + n, 0);
  const extras = paysExtras(pays);
  const out: number[] = [];

  for (let i = 0; i < draws; i++) {
    const week: Parts = {};
    let extra = 0;
    // how far under or over the line the other side scored, in standard
    // deviations, read off where the draw landed among the brackets
    let day = 0;

    if (total > 0) {
      const spot = rand();
      let landed = spot * total;
      let at = 0;

      while (at < BRACKETS.length - 1 && landed > weights[at]!) {
        landed -= weights[at]!;
        at++;
      }

      week[BRACKETS[at]!] = 1;
      day = probit(spot);
      extra = extras ? drawnExtra(BRACKETS[at]!, pays, rand) : 0;
    }

    for (const event of DEFENCE_EVENTS) {
      const link = DAY_LINK[event] ?? 0;

      week[event] = poisson(
        (parts[event] ?? 0) * Math.exp(link * day - (link * link) / 2), rand);
    }

    out.push(payFor(week, pays) + extra);
  }

  return out;
}

export function spreadOf(weeks: number[]): Spread {
  const sorted = [...weeks].sort((a, b) => a - b);
  const at = (q: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;

  return {
    ev: sorted.reduce((sum, n) => sum + n, 0) / Math.max(1, sorted.length),
    low: at(0.1), q1: at(0.25), mid: at(0.5), q3: at(0.75), high: at(0.9),
  };
}

