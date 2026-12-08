/**
 * What a league pays a defence beyond the standard ladder.
 *
 * Our defence line is sacks, takeaways, defensive scores, safeties,
 * blocked kicks and a chance of each points-allowed bracket, which is
 * all the standard ladder pays for. A league can pay for much more:
 * the Mildred league pays a point per hundred return yards, a point per
 * fourth-down stop, and for special teams recoveries and scores, which
 * came to about two and a half points a week more in 2025 and 2026.
 *
 * Those extras are taken from real weeks rather than modelled: once a
 * draw has picked a bracket, it takes the extras of a 2025 week that
 * landed in the same bracket. That keeps how much they move week to week
 * (1.6 points in that league) and their tie to the score, since a side
 * that gives up more points kicks off more and hands over more return
 * yards. A league that pays none of them gets exactly what it got before.
 */

import {
  DEFENCE_WEEK_FIELDS, DEFENCE_WEEKS,
} from "./defenceWeekTable.ts";

type Pays = Record<string, number>;
type Parts = Record<string, number>;

/** the ladder the build pays a defence's line under */
export const STANDARD_DEFENCE: Pays = {
  sack: 1, int: 2, fum_rec: 2, def_td: 6, safe: 2, blk_kick: 2,
  pts_allow_0: 10, pts_allow_1_6: 7, pts_allow_7_13: 4, pts_allow_14_20: 1,
  pts_allow_21_27: 0, pts_allow_28_34: -1, pts_allow_35p: -4,
};

/** the brackets, in the order a draw walks them */
export const DEFENCE_BRACKETS = [
  "pts_allow_0", "pts_allow_1_6", "pts_allow_7_13", "pts_allow_14_20",
  "pts_allow_21_27", "pts_allow_28_34", "pts_allow_35p",
];

/** yards-allowed brackets as Sleeper names them, by the most yards in each */
const YARD_BRACKETS: [string, number][] = [
  ["yds_allow_0_100", 99], ["yds_allow_100_199", 199],
  ["yds_allow_200_299", 299], ["yds_allow_300_349", 349],
  ["yds_allow_350_399", 399], ["yds_allow_400_449", 449],
  ["yds_allow_450_499", 499], ["yds_allow_500_549", 549],
  ["yds_allow_550p", Infinity],
];

const FIELDS: readonly string[] = DEFENCE_WEEK_FIELDS;
const TACKLES = FIELDS.indexOf("tkl");
const SOLO = FIELDS.indexOf("tkl_solo");
const YARDS = FIELDS.indexOf("yds_allow");

/** every category the table can pay, assisted tackles and yard brackets too */
const EXTRAS = [...FIELDS, "tkl_ast", ...YARD_BRACKETS.map(([b]) => b)];

/** whether a league pays any of the extras at all */
export function paysExtras(pays: Pays): boolean {
  return EXTRAS.some((f) => (pays[f] ?? 0) !== 0);
}

/**
 * Whether a league pays a defence just as the build did: the standard
 * ladder where it names a rate, which is also what it falls back to, and
 * nothing for the extras. Its slate rows are then left as shipped.
 */
export function paysDefenceAsBuilt(pays: Pays): boolean {
  return !paysExtras(pays) && Object.entries(STANDARD_DEFENCE)
    .every(([k, v]) => (pays[k] ?? v) === v);
}

/** what a league pays for one table week's extras */
function extraPaidOn(row: readonly number[], pays: Pays): number {
  let points = 0;

  for (let i = 0; i < FIELDS.length; i++) {
    const rate = pays[FIELDS[i]!];

    if (rate) {
      points += row[i]! * rate;
    }
  }

  const assisted = pays["tkl_ast"];

  if (assisted) {
    points += (row[TACKLES]! - row[SOLO]!) * assisted;
  }

  const yards = row[YARDS]!;
  const yardBracket = YARD_BRACKETS.find(([, most]) => yards <= most)![0];

  return points + (pays[yardBracket] ?? 0);
}

/** each bracket's weeks paid under one league, worked out once a league */
const paidWeeks = new WeakMap<Pays, Map<string, number[]>>();

function weeksPaid(pays: Pays): Map<string, number[]> {
  let paid = paidWeeks.get(pays);

  if (!paid) {
    paid = new Map(DEFENCE_BRACKETS.map((b) =>
      [b, (DEFENCE_WEEKS[b] ?? []).map((row) => extraPaidOn(row, pays))]));
    paidWeeks.set(pays, paid);
  }

  return paid;
}

const mean = (xs: number[]) =>
  xs.length ? xs.reduce((sum, x) => sum + x, 0) / xs.length : 0;

/** one real week's extras from a bracket, paid under this league */
export function drawnExtra(
  bracket: string, pays: Pays, rand: () => number,
): number {
  const weeks = weeksPaid(pays).get(bracket) ?? [];

  return weeks.length ? weeks[Math.floor(rand() * weeks.length)]! : 0;
}

/**
 * What the extras come to on average for a defence with these bracket
 * chances: each bracket's average week, weighted by how likely the
 * bracket is.
 */
export function extrasExpected(parts: Parts, pays: Pays): number {
  if (!paysExtras(pays)) {
    return 0;
  }

  const paid = weeksPaid(pays);
  const total = DEFENCE_BRACKETS.reduce((sum, b) => sum + (parts[b] ?? 0), 0);

  if (total <= 0) {
    return mean([...paid.values()].flat());
  }

  return DEFENCE_BRACKETS.reduce(
    (sum, b) => sum + ((parts[b] ?? 0) / total) * mean(paid.get(b) ?? []),
    0,
  );
}

/**
 * The extras a defence gets per drive it faces, for the live engine,
 * which counts drives rather than brackets: a league-wide week's extras
 * over the 10.7 drives a defence faced a game when the per-drive rates
 * were fitted.
 */
const DRIVES_A_GAME = 10.7;

const perDrive = new WeakMap<Pays, number>();

export function extrasPerDrive(pays: Pays): number {
  let rate = perDrive.get(pays);

  if (rate === undefined) {
    rate = paysExtras(pays)
      ? mean([...weeksPaid(pays).values()].flat()) / DRIVES_A_GAME
      : 0;
    perDrive.set(pays, rate);
  }

  return rate;
}
