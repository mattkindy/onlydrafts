/**
 * A separate weekly ridge for each position, so a feature that only means
 * something for one of them can be used without confusing the rest.
 *
 * Every position shares a base set of columns, the same ones the pooled
 * model uses minus its position dummies, and then adds a few of its own.
 * Which extras each position gets is the only thing tuned here; the list
 * below is what beat the pooled model on both 2024 and 2025.
 *
 * A position with no entry in POSITION_EXTRAS still gets a pooled ridge
 * fit over every position, which has more rows behind it.
 */

import { fitRidge, predictRidge } from "../backtest/ridge.js";
import { weeklyRow } from "./weeklyModel.js";
import type { WeeklyExample } from "./weekly.js";

const WEEKLY_LAMBDA = 25;

const BASE_FEATURES = [
  "intercept",
  "last4",
  "seasonPpg",
  "prevPpg",
  "snapRecent",
  "oppIndex",
  "home",
  "impliedTotal",
  "targetsRecent",
  "carriesRecent",
  "airYardsRecent",
] as const;

function baseRow(e: WeeklyExample): number[] {
  return [
    1,
    e.last4,
    e.seasonPpg,
    e.prevPpg,
    e.snapRecent,
    e.oppIndex,
    e.home ? 1 : 0,
    e.impliedTotal,
    e.targetsRecent,
    e.carriesRecent,
    e.airYardsRecent,
  ];
}

/** the menu a sweep draws on, wider than what any position asks for */
const WEEKLY_EXTRAS: Record<string, (e: WeeklyExample) => number> = {
  rushYdsRecent: (e) => e.rushYdsRecent,
  recYdsRecent: (e) => e.recYdsRecent,
  receptionsRecent: (e) => e.receptionsRecent,
  spread: (e) => e.spread,
  passTend: (e) => e.passTendency - 0.57,
  backfieldShare: (e) => e.backfieldShareRecent,
  targetShare: (e) => e.targetShareRecent,
  snapSpread: (e) => e.snapRecent * e.spread,
  carriesExpected: (e) => e.carriesExpected,
  targetsExpected: (e) => e.targetsExpected,
  gamesMissed: (e) => e.gamesMissedRecent,
  absence: (e) => e.absenceShare,
  qbAbsence: (e) => e.qbAbsenceShare,
  questionable: (e) => (e.questionable ? 1 : 0),
  limitedPractice: (e) => (e.limitedPractice ? 1 : 0),
  depthStarter: (e) => (e.depthKnown && e.depthRank === 1 ? 1 : 0),
  depthReserve: (e) => (e.depthKnown && e.depthRank >= 3 ? 1 : 0),
  depthKnown: (e) => (e.depthKnown ? 1 : 0),
  ocChanged: (e) => (e.staff.ocChanged ? 1 : 0),
  hcChanged: (e) => (e.staff.hcChanged ? 1 : 0),
  passShift: (e) => e.staff.passShift,
  // a new coordinator makes last season's average a poorer guide
  ocChangedPrev: (e) => (e.staff.ocChanged ? e.prevPpg : 0),
  gamesBehind: (e) => Math.min(e.gamesBehind, 4),
  gamesBehindLast4: (e) => Math.min(e.gamesBehind, 4) * e.last4,
};

// A back gets no qbAbsence: with the usual passer out his line came out worse
// in five of seven held out seasons, where a receiver's and a tight end's came
// out better in all seven.
export const POSITION_EXTRAS: Record<string, readonly string[]> = {
  QB: ["spread", "snapSpread"],
  RB: ["spread", "rushYdsRecent", "absence", "carriesExpected", "targetsExpected"],
  WR: ["absence", "targetsExpected", "qbAbsence"],
  TE: ["spread", "passTend", "absence", "qbAbsence"],
};

function positionFeatures(
  position: string,
  extras: Record<string, readonly string[]> = POSITION_EXTRAS,
): string[] {
  return [...BASE_FEATURES, ...(extras[position] ?? [])];
}

function positionRow(
  position: string,
  e: WeeklyExample,
  extras: Record<string, readonly string[]> = POSITION_EXTRAS,
): number[] {
  const names = extras[position] ?? [];
  return [...baseRow(e), ...names.map((name) => WEEKLY_EXTRAS[name]!(e))];
}

export interface WeeklyByPosition {
  pooled: number[];
  byPosition: Map<string, number[]>;
  extras: Record<string, readonly string[]>;
  /**
   * each position's average training row, column by column, so a line can
   * be told as the average player's plus what each of his features adds
   */
  means: Map<string, number[]>;
}

/** the column by column average of some rows */
function columnMeans(rows: number[][]): number[] {
  const sums = new Array<number>(rows[0]?.length ?? 0).fill(0);

  for (const row of rows) {
    row.forEach((v, i) => {
      sums[i]! += v;
    });
  }

  return sums.map((sum) => sum / rows.length);
}

export function fitWeeklyByPosition(
  train: WeeklyExample[],
  extras: Record<string, readonly string[]> = POSITION_EXTRAS,
): WeeklyByPosition {
  const pooled = fitRidge(
    train.map(weeklyRow),
    train.map((e) => e.target),
    WEEKLY_LAMBDA,
  );
  const byPosition = new Map<string, number[]>();
  const means = new Map<string, number[]>();

  for (const position of Object.keys(extras)) {
    const rows = train.filter((e) => e.position === position);

    if (rows.length === 0) {
      continue;
    }

    const X = rows.map((e) => positionRow(position, e, extras));

    byPosition.set(
      position,
      fitRidge(X, rows.map((e) => e.target), WEEKLY_LAMBDA),
    );
    means.set(position, columnMeans(X));
  }

  return { pooled, byPosition, extras, means };
}

export function predictWeeklyByPosition(
  model: WeeklyByPosition,
  e: WeeklyExample,
): number {
  const weights = model.byPosition.get(e.position);

  if (!weights) {
    return predictRidge(model.pooled, weeklyRow(e));
  }

  return predictRidge(weights, positionRow(e.position, e, model.extras));
}

/**
 * Columns measured from zero rather than from their average: the share of
 * his group's work and of his club's throws held by players who are out,
 * and the injury report's own words. Nobody being out is the usual week,
 * so it is the one the average player is given, and a part only shows
 * when somebody is.
 */
const FROM_ZERO = new Set([
  "absence", "qbAbsence", "questionable", "limitedPractice", "gamesMissed",
]);

/**
 * A weekly line told as a sum: what the average player at his position
 * was given, then what each column of his row adds over that column's
 * average, or over nothing for the columns in FROM_ZERO. A ridge is a sum
 * of weight times value, so measured from any one row the parts add up to
 * the line exactly.
 *
 * Undefined for a position the pooled ridge answers, which has no
 * average row of its own.
 */
export function weeklyParts(
  model: WeeklyByPosition,
  e: WeeklyExample,
): Map<string, number> | undefined {
  const weights = model.byPosition.get(e.position);
  const means = model.means.get(e.position);

  if (!weights || !means) {
    return undefined;
  }

  const names = positionFeatures(e.position, model.extras);
  const row = positionRow(e.position, e, model.extras);
  const from = names.map((name, i) =>
    name === "intercept" ? 1 : FROM_ZERO.has(name) ? 0 : means[i]!);
  const parts = new Map<string, number>([
    ["average", weights.reduce((sum, w, i) => sum + w * from[i]!, 0)],
  ]);

  names.forEach((name, i) => {
    if (name !== "intercept") {
      parts.set(name, weights[i]! * (row[i]! - from[i]!));
    }
  });

  return parts;
}
