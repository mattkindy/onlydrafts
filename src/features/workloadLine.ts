/**
 * The sums behind the workload bench (scripts/workloadEval.ts).
 *
 * A player's workload for one week is what his targets, carries and passes
 * were worth at league rates: ffopportunity's expected points, with every
 * look priced by where on the field it came. The bench asks how well that
 * can be projected and what a projection of it is worth in points. What is
 * here is the arithmetic that has a right answer and so can be tested: a
 * player's recent averages, the split of a workload miss into its parts,
 * each part's share of the miss, his points per point of workload with a
 * small sample pulled toward the position's, the miss chance alone would
 * leave on a count, and a correlation with a standard error that respects
 * the weeks.
 */

import type { Observation } from "../backtest/strata.js";
import { RECENT_GAMES } from "./recentWindow.js";

const mean = (xs: readonly number[]) =>
  (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

export interface RecentWork {
  /** his last game */
  last: number;
  /** the mean of his last four games, or of as many as he has */
  lastFour: number;
  /** the mean of every game given */
  all: number;
  games: number;
}

/**
 * A player's recent averages from his earlier games this season, oldest
 * first. Everything is NaN for a player with no earlier game.
 */
export function recentWork(earlier: readonly number[]): RecentWork {
  return {
    last: earlier.length ? earlier[earlier.length - 1]! : NaN,
    lastFour: mean(earlier.slice(-RECENT_GAMES)),
    all: mean(earlier),
    games: earlier.length,
  };
}

export interface MissInput {
  /** his side's total workload this week */
  sideTotal: number;
  /** his share of it this week, so his own workload is sideTotal x share */
  share: number;
  /** the side's average total over its recent games */
  sideRecent: number;
  /** his share of his side's workload over his recent games */
  shareRecent: number;
  /** the workload his line implied for this week */
  implied: number;
}

export interface MissParts {
  /** the side's total being off its recent average, at his recent share */
  volume: number;
  /** his share being off his recent share, at the side's recent total */
  share: number;
  /** the two moving together */
  both: number;
  /** his recent usage (recent total x recent share) less what the line implied: known before kickoff */
  usage: number;
}

/**
 * A workload miss split four ways, in points of workload. The four parts
 * add up to the miss exactly: sideTotal x share - implied.
 */
export function splitMiss(input: MissInput): MissParts {
  const totalOff = input.sideTotal - input.sideRecent;
  const shareOff = input.share - input.shareRecent;

  return {
    volume: input.shareRecent * totalOff,
    share: input.sideRecent * shareOff,
    both: totalOff * shareOff,
    usage: input.sideRecent * input.shareRecent - input.implied,
  };
}

export interface QualityInput {
  /** his workload this week */
  workload: number;
  /** the same targets, carries and passes at the position's usual value per look */
  counted: number;
  /** his workload over his counted workload in his recent games: above one is better looks than usual */
  rateRecent: number;
  /** the workload his line implied for this week */
  implied: number;
}

export interface QualityParts {
  /** how many looks he got, valued as his recent looks were, less what the line implied */
  looks: number;
  /** his looks being worth more or less each than his recent ones */
  quality: number;
}

/** A workload miss split into the number of looks and what each was worth. The two add up to the miss. */
export function splitByQuality(input: QualityInput): QualityParts {
  const atRecentRate = input.rateRecent * input.counted;

  return {
    looks: atRecentRate - input.implied,
    quality: input.workload - atRecentRate,
  };
}

/**
 * Each part's share of the variance of a total it adds up to: its
 * covariance with the total over the total's variance. The shares add up
 * to one when the parts add up to the total, and a share can be negative
 * for a part that moves against the rest. The caller takes each column
 * from its slate's average first.
 */
export function varianceShares(
  total: readonly number[],
  parts: readonly (readonly number[])[],
): number[] {
  const m = mean(total);
  const spread = total.reduce((sum, t) => sum + (t - m) ** 2, 0);

  return parts.map((part) => {
    const pm = mean(part);

    return spread > 0
      ? part.reduce((sum, p, i) => sum + (p - pm) * (total[i]! - m), 0) / spread
      : NaN;
  });
}

/**
 * Points scored per point of workload over a player's earlier games, with
 * `shrink` points of workload at the position's rate added in, so a player
 * with little behind him reads as the position does.
 */
export function shrunkRate(
  scored: number,
  workload: number,
  positionRate: number,
  shrink: number,
): number {
  if (!Number.isFinite(shrink)) {
    return positionRate;
  }

  const under = workload + shrink;

  return under > 0 ? (scored + shrink * positionRate) / under : positionRate;
}

/**
 * The average miss on a count that falls by chance around a rate known
 * exactly: a Poisson's mean absolute deviation. It is a rough floor for a
 * projection of targets or carries, however good its rate, because where
 * each pass goes is not settled before the snap. Rough, because a side
 * with a fixed number of plays to share out spreads a little less than
 * this and a side whose play count swings spreads a little more.
 */
export function chanceMiss(rate: number): number {
  if (!(rate > 0)) {
    return 0;
  }

  const whole = Math.floor(rate);
  let logFactorial = 0;

  for (let i = 2; i <= whole; i++) {
    logFactorial += Math.log(i);
  }

  return 2 * Math.exp((whole + 1) * Math.log(rate) - rate - logFactorial);
}

export interface Correlation {
  r: number;
  /** standard error from leaving out one cluster at a time */
  se: number;
  n: number;
  clusters: number;
}

interface Sums {
  n: number;
  x: number;
  y: number;
  xx: number;
  yy: number;
  xy: number;
}

const blank = (): Sums => ({ n: 0, x: 0, y: 0, xx: 0, yy: 0, xy: 0 });

function correlationOf(s: Sums): number {
  const sxx = s.xx - (s.x * s.x) / s.n;
  const syy = s.yy - (s.y * s.y) / s.n;

  return sxx > 0 && syy > 0 ? (s.xy - (s.x * s.y) / s.n) / Math.sqrt(sxx * syy) : NaN;
}

/**
 * The correlation of x and y, and its standard error from the jackknife
 * over clusters, the same way clusteredSlope takes a slope's. A week's
 * rows rise and fall together, so the week is the cluster. The error is
 * NaN with fewer than three clusters.
 */
export function clusteredCorrelation(observations: readonly Observation[]): Correlation {
  const by = new Map<string, Sums>();
  const all = blank();

  for (const o of observations) {
    if (!by.has(o.cluster)) {
      by.set(o.cluster, blank());
    }

    for (const s of [by.get(o.cluster)!, all]) {
      s.n++;
      s.x += o.x;
      s.y += o.y;
      s.xx += o.x * o.x;
      s.yy += o.y * o.y;
      s.xy += o.x * o.y;
    }
  }

  const r = correlationOf(all);
  const clusters = by.size;
  const none: Correlation = { r, se: NaN, n: all.n, clusters };

  if (clusters < 3 || !Number.isFinite(r)) {
    return none;
  }

  const left = [...by.values()].map((c) => correlationOf({
    n: all.n - c.n,
    x: all.x - c.x,
    y: all.y - c.y,
    xx: all.xx - c.xx,
    yy: all.yy - c.yy,
    xy: all.xy - c.xy,
  }));

  if (left.some((v) => !Number.isFinite(v))) {
    return none;
  }

  const centre = mean(left);
  const se = Math.sqrt(((clusters - 1) / clusters) * left.reduce((a, v) => a + (v - centre) ** 2, 0));

  return { r, se, n: all.n, clusters };
}
