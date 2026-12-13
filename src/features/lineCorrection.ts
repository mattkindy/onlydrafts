/**
 * What the published lines underweight, put back on the line.
 *
 * Sleeper and ESPN read most of what a week holds, but over 2024 to 2026
 * they ran low on players whose side was favoured, and high on receivers
 * in wind or on the injury report, and on quarterbacks in wind. Our model
 * reads all of it, and the shipped mix passes on a tenth of what it says.
 * `signalScan.ts` fitted each to what the shipped mix missed, by
 * position, and scored the correction on a season it was not fitted on:
 * +0.26 points of pair accuracy (2024 +0.34, 2025 +0.25, 2026 +0.16),
 * calls under two points apart from 54.35% to 54.86%, and in drawn
 * twelve-team leagues about two points a team over a season.
 *
 * Each position keeps only what gained there: the spread everywhere;
 * wind at quarterback and receiver (it cost at tight end); the practice
 * report and questionable at receiver (they did nothing for backs, and a
 * quarterback on the report is 18 rows in three seasons, too few to fit).
 * A flag counts from zero, so only a flagged player moves, and so does
 * the spread, so a pick'em moves nothing (the fit measured it from its
 * mean over the rows, 0.2 to 0.6 points, which only moves a position's
 * level by a few hundredths). The wind counts from its mean, so a calm
 * game is a little up and a windy one down whatever else is on the slate.
 *
 * It was fitted on players whose line was five points or more, so below
 * that it shrinks with the line, which keeps a backup at half a point
 * from being corrected to nothing.
 *
 * Fitted at half a point a catch and applied as points. Shipped on
 * 13 December 2026 to be reviewed when the season is done; the four
 * signals were kept for gaining in every season, which is picking on the
 * seasons they were scored on, so the rest of 2026 and 2027 are the test.
 */

export type LineFix = "spread" | "wind" | "practice" | "questionable";

/** in the order a page lists them */
export const LINE_FIXES: readonly LineFix[] = ["spread", "wind", "practice", "questionable"];

interface Term {
  /** the value that moves nothing */
  from: number;
  /** points a unit away from it */
  perUnit: number;
}

export const LINE_CORRECTION: Readonly<Record<string, Partial<Record<LineFix, Term>>>> = {
  QB: {
    spread: { from: 0, perUnit: 0.0532 },
    wind: { from: 4.865, perUnit: -0.104 },
  },
  RB: {
    spread: { from: 0, perUnit: 0.0705 },
  },
  WR: {
    spread: { from: 0, perUnit: 0.0089 },
    wind: { from: 4.809, perUnit: -0.0711 },
    practice: { from: 0, perUnit: -0.4234 },
    questionable: { from: 0, perUnit: -0.6963 },
  },
  TE: {
    spread: { from: 0, perUnit: 0.055 },
  },
};

export interface LineFixInputs {
  /** points his side is favoured by, negative as an underdog, 0 with no line */
  spread?: number;
  /** miles an hour at his ground at kickoff, 0 under a roof, undefined with no forecast */
  wind?: number;
  /** limited in practice this week, or did not practice */
  limitedPractice?: boolean;
  /** his club listed him Questionable */
  questionable?: boolean;
}

/** the smallest line the correction was fitted on, under which it shrinks with the line */
export const FITTED_FROM = 5;

/**
 * What each correction adds to his line, in points to the hundredth, the
 * ones that add nothing left off. `line` is the mix it is added to.
 */
export function lineCorrection(
  position: string, inputs: LineFixInputs, line = FITTED_FROM,
): Partial<Record<LineFix, number>> {
  const terms = LINE_CORRECTION[position] ?? {};
  const reach = Math.max(0, Math.min(1, line / FITTED_FROM));
  const value: Record<LineFix, number | undefined> = {
    spread: inputs.spread,
    wind: inputs.wind,
    practice: inputs.limitedPractice === undefined ? undefined : inputs.limitedPractice ? 1 : 0,
    questionable: inputs.questionable === undefined ? undefined : inputs.questionable ? 1 : 0,
  };
  const out: Partial<Record<LineFix, number>> = {};

  for (const fix of LINE_FIXES) {
    const term = terms[fix];
    const v = value[fix];

    if (!term || v === undefined || !Number.isFinite(v)) {
      continue;
    }

    const adds = Math.round(term.perUnit * (v - term.from) * reach * 100) / 100;

    if (adds !== 0) {
      out[fix] = adds;
    }
  }

  return out;
}

export const correctionTotal = (fixes: Partial<Record<LineFix, number>>): number =>
  Object.values(fixes).reduce((t, v) => t + (v ?? 0), 0);
