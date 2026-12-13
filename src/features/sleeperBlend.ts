/**
 * Mixing Sleeper's weekly projection with our own.
 *
 * The blend is a straight average of the two point totals at some weight,
 * where 0 is all ours and 1 is all Sleeper. The weight is chosen on one
 * season and reported on another, so it has to be fit from data rather
 * than picked, and the thing it is fit on is the same pair accuracy the
 * eval reports: for each slate, every pair of players, how often the higher
 * projection outscored the other.
 */

import { bestMix, type MixEntry } from "./mixWeights.js";

export interface BlendEntry {
  ours: number;
  sleeper: number;
  actual: number;
}

const BLEND_WEIGHTS: readonly number[] = Array.from(
  { length: 21 },
  (_, i) => i / 20,
);

/**
 * What the start/sit tools rank by. It was an even average from September,
 * when the pooled ridge fitted near a half. On the per position ridge that
 * ships now, scored on the players someone is choosing between,
 * blendWeightEval.ts picks 0.85 to 0.9 for each of 2024, 2025 and 2026
 * with the weight fitted on the other two, and 0.8 orders two to five
 * tenths of a point more pairs right than a half with the error unchanged,
 * most of it in the first month of a season. The 2026 slates as they went
 * out read 65.2% at a half and 65.5% at 0.8. Moved to 0.8 on 10 December
 * 2026; the curve is flat from 0.7 up, so this is not a number to chase.
 */
export const SHIPPED_BLEND_WEIGHT = 0.8;

/**
 * Sleeper gives a quarterback more points a week than he scores, and no
 * other position more than half a point, so its quarterback number has
 * that taken off before the blend.
 *
 * How much is measured on the season's own weeks. A flat three was right
 * for 2024 and 2025, but Sleeper cut every quarterback by about 2.4 points
 * on the night of the 2026 opener, and three then put the blend 1.3 points
 * low. So each week takes off what Sleeper has over-projected quarterbacks
 * by in the weeks already played, starting from the 2024 and 2025 figure
 * and counting it as about one week of quarterbacks. qbLineBiasEval.ts
 * has it taking the 2026 bias from -1.33 to -0.44 with the error flat, and
 * leaving 2024 and 2025 where they were.
 */
export const SLEEPER_QB_PRIOR = 2.88;

/** how many quarterback weeks the prior counts as */
export const SLEEPER_QB_PRIOR_WEEKS = 32;

/**
 * What to take off Sleeper's quarterback number, from what it projected
 * less what each quarterback scored, over the season's weeks played so far.
 */
export function sleeperQbBias(misses: readonly number[]): number {
  const over = misses.reduce((sum, miss) => sum + miss, 0);

  return (SLEEPER_QB_PRIOR_WEEKS * SLEEPER_QB_PRIOR + over) /
    (SLEEPER_QB_PRIOR_WEEKS + misses.length);
}

/** Sleeper's number with his level bias off, which is what the blend reads */
export function debiasedSleeper(
  position: string, points: number, qbBias = SLEEPER_QB_PRIOR,
): number {
  return position === "QB" ? points - qbBias : points;
}

/**
 * How often Sleeper had the better of it when the two projections were
 * three points or more apart, over the 2024 and 2025 slates.
 */
export const WIDE_SPLIT_SLEEPER_RATE = 0.55;

/** a gap this wide is worth telling the reader about */
export const WIDE_SPLIT_POINTS = 3;

export function blendPoints(
  ours: number,
  sleeper: number,
  weight: number,
): number {
  return (1 - weight) * ours + weight * sleeper;
}

/**
 * The shares of the weekly line where ESPN has a number for the player as
 * well: a tenth ours, and the rest split evenly between Sleeper and ESPN.
 *
 * ESPN's line orders players about as well as Sleeper's on its own, and
 * the two are right about different players, so their average beats
 * either. thirdSourceEval.ts has this mix 0.2 points of pair accuracy
 * ahead of the 0.8 blend with each season held out in turn, ahead in 36
 * weeks out of 47 (77%) once backs, receivers and tight ends are compared
 * across positions, and no further off at any position. The picked shares
 * lean further toward ESPN, 0.6 against 0.3, but three seasons cannot
 * tell that from an even split, so the split is even. Shipped on
 * 10 December 2026.
 */
export const SHIPPED_MIX = { ours: 0.1, sleeper: 0.45, espn: 0.45 } as const;

/**
 * The mix the start/sit tools rank by, before the slate puts back what
 * the published lines underweight (lineCorrection.ts). `sleeper` is Sleeper's number with
 * its quarterback lean already off, and `espn` is ESPN's as it stands,
 * which needs nothing taken off. A player ESPN has no number for keeps
 * the two-way blend.
 */
export function publishedLine(
  ours: number,
  sleeper: number,
  espn?: number,
): number {
  if (espn === undefined) {
    return blendPoints(ours, sleeper, SHIPPED_BLEND_WEIGHT);
  }

  return SHIPPED_MIX.ours * ours +
    SHIPPED_MIX.sleeper * sleeper +
    SHIPPED_MIX.espn * espn;
}

/**
 * How a week's line was mixed, written beside the week's rows so a page
 * can say it. A quarterback's line can sit under all three numbers shown
 * for him, since Sleeper's has points taken off before it is mixed, and a
 * reader has no way to work that out from the table.
 */
export interface MixSaid {
  /** the three shares where ESPN has a number for him */
  ours: number;
  sleeper: number;
  espn: number;
  /** Sleeper's share where ESPN has none, the rest being ours */
  sleeperAlone: number;
  /** points taken off Sleeper's quarterback number before it is mixed */
  qbOff: number;
}

export function mixSaid(qbBias: number): MixSaid {
  return {
    ...SHIPPED_MIX,
    sleeperAlone: SHIPPED_BLEND_WEIGHT,
    qbOff: Number(qbBias.toFixed(2)),
  };
}

/**
 * The weight with the best pair accuracy over these slates. Ties go to the
 * smaller weight, which keeps a flat curve from reading as a preference
 * for Sleeper.
 */
export function fitBlendWeight(
  slates: BlendEntry[][],
  candidates: readonly number[] = BLEND_WEIGHTS,
): number {
  const entries: MixEntry[][] = slates.map((slate) =>
    slate.map((e) => ({ parts: [e.ours, e.sleeper], actual: e.actual })),
  );
  const ordered = [...candidates].sort((a, b) => a - b);
  const best = bestMix(
    entries,
    ordered.map((weight) => [1 - weight, weight]),
  );

  return best[1]!;
}
