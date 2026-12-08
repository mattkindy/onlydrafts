/**
 * A player's weeks as the card reads them, and what the ones still to come
 * add up to.
 *
 * Every week of his season gets a line and a spread: the slate's own for the
 * week it covers, the board's blend for a later one, his season's shape
 * stretched around either. A week still to come also gets his chance of
 * taking the field, counted the way the season simulation counts it, so a
 * man on reserve or listed out adds what he is likely to add and not what
 * he would if healthy.
 *
 * The rest of the season is those weeks added up, so a reader can add the
 * weeks on the card and get the total on it. A week counts as missed only
 * where the injury report or his bye says so, not for the allowance the
 * season simulation makes for injuries nobody has had yet: that allowance
 * shrank every healthy player's total by a fifth with nothing on the card
 * to say why.
 */

import { playChance, playsByWeek, SEASON_WEEKS } from "./availability.ts";
import { payFor, type Pays, type Player } from "./scoring.ts";
import {
  asIfHePlays, catchShiftOf, movedForCatches, type SlateRow,
} from "./slate.ts";
import { normalCdf, normalQuantile } from "./spread.ts";

/** the week the slate covers, and his row on it if he has one */
export interface ThisWeek {
  week: number;
  row: SlateRow | undefined;
}

/** where a week's bar starts and ends, its box, and its middle */
export interface WeekBands {
  pts: number;
  low: number;
  q1: number;
  q3: number;
  high: number;
}

export type Week = NonNullable<Player["weeks"]>[number];

/** one week of his season: its line, and what he scored if it is played */
export interface WeekRow {
  week: Week;
  band: WeekBands;
  got: number | null;
  /**
   * The week if he plays, and his chance of playing it, where the slate has
   * marked him down for an injury. Only the slate's own week carries these.
   */
  full?: WeekBands;
  chance?: number;
}

/**
 * Every week of his season as the card reads it.
 *
 * The season's per-game quantiles give the shape of a single week, and
 * each week stretches that shape by its own matchup. The week the slate
 * covers takes the slate's own line instead, so the card says the same
 * number the matchup page starts him on. A later week takes the board's
 * blend of our line with Sleeper's, moved for what this league pays a
 * catch. A played week carries what he scored under the league's rules.
 */
export function weekRowsOf(
  p: Player, pays: Pays, boardPerCatch?: number, thisWeek?: ThisWeek,
): WeekRow[] {
  const g = p.game;
  const ev = g?.["ev"] ?? 0;
  const spread = g && ev > 0
    ? { low: g["low"]! / ev, q1: g["q1"]! / ev, q3: g["q3"]! / ev, high: g["high"]! / ev }
    : { low: 1, q1: 1, q3: 1, high: 1 };
  const shift = catchShiftOf(pays, boardPerCatch);
  const blendOf = (w: Week) => w.blend === undefined
    ? undefined
    : movedForCatches(w.blend, w.blend, w.catches ?? 0, shift);
  const bandsOf = (row: SlateRow): WeekBands => ({
    pts: row.blend,
    low: row.floor,
    q1: row.q1 ?? row.blend * spread.q1,
    q3: row.q3 ?? row.blend * spread.q3,
    high: row.ceiling,
  });

  return (p.weeks ?? []).map((week): WeekRow => {
    const row = week.w === thisWeek?.week ? thisWeek.row : undefined;
    const got = week.played ? payFor(week.played, pays) : null;

    if (row) {
      // a row with nothing in it is a man ruled out, whatever chance it
      // carries; one marked down keeps what he does if he plays
      const sits = row.ceiling === 0;
      const markedDown = row.playChance !== undefined && row.playChance < 1;

      return {
        week,
        got,
        band: bandsOf(row),
        ...(sits
          ? { full: bandsOf(row), chance: 0 }
          : markedDown
            ? { full: bandsOf(asIfHePlays(row)), chance: row.playChance! }
            : {}),
      };
    }

    // a week with no blend is a multiple of his own average, so the
    // league's own scoring is already in the number
    const pts = blendOf(week) ?? week.of * (p.ppg ?? 0);

    return {
      week,
      got,
      band: {
        pts,
        low: pts * spread.low,
        q1: pts * spread.q1,
        q3: pts * spread.q3,
        high: pts * spread.high,
      },
    };
  });
}

/** one week still to come: what he does if he plays, and his chance of playing */
export interface WeekAhead {
  w: number;
  opp: string;
  /** his week if he plays */
  band: WeekBands;
  chance: number;
}

/** a full season's games, which is a man counted on for every one */
const EVERY_GAME = SEASON_WEEKS - 1;

/**
 * His chance of taking the field each week from `from`, as far as the
 * injury report says: the coming week at the report's chance, a man on
 * reserve or out at his measured chance of being back by each week after,
 * and anyone else counted on. The season simulation also allows for the
 * injuries a player has not had yet, by how often he has played; the card
 * does not, so its weeks add up to its total.
 */
export function chancesFrom(
  p: Player, from: number, status?: string,
): (w: number) => number {
  const plays = playsByWeek(EVERY_GAME, status, from, p.bye);

  return (w) => w === from
    ? (plays[0] === 0 ? 0 : playChance(status))
    : plays[w - from] ?? 0;
}

/**
 * The weeks from `from` through `through` he has a game in, each with his
 * week if he plays and his chance of playing it. The slate's own week takes
 * the chance the slate marked him down by, since that is the one the
 * matchup page prices him at.
 */
export function weeksAheadOf(
  p: Player, rows: WeekRow[], from: number, through: number, status?: string,
): WeekAhead[] {
  const chance = chancesFrom(p, from, status);

  return rows
    .filter((r) => r.week.w >= from && r.week.w <= through && r.got === null)
    .map((r) => ({
      w: r.week.w,
      opp: r.week.opp,
      band: r.full ?? r.band,
      chance: r.chance ?? chance(r.week.w),
    }));
}

/** what the weeks add up to: each week's line times his chance of playing it */
export const expectedOf = (weeks: WeekAhead[]) =>
  weeks.reduce((sum, w) => sum + w.chance * w.band.pts, 0);

/** the games he is expected to play in them */
export const gamesOf = (weeks: WeekAhead[]) =>
  weeks.reduce((sum, w) => sum + w.chance, 0);

/**
 * His week as a smooth curve through the four figures that are real
 * percentiles: the tenth, the quartiles and the ninetieth.
 *
 * The fifth figure, his line, is his average week and not his middle one.
 * Over 2026's first thirteen slates 59% of weeks landed under the line,
 * while the four percentiles held: 10.5% under the floor, 25.3% under the
 * lower quartile, 26.5% over the upper and 10.4% over the ceiling
 * (`weekBandsEval.ts`). Drawn
 * through the line as well, the bars came out jagged, with a bump just above
 * the line that is not in his weeks. So the card leaves the line out of the
 * shape and marks it on top. The matchup odds still read all five.
 *
 * The curve is fitted on the normal scale, where a normal week is a straight
 * line: monotone between the four points, so it never runs backwards, and
 * straight on past the ends at the slope of the last stretch inside, as the
 * odds' own tails are.
 */
const AT = [0.1, 0.25, 0.75, 0.9];
const AT_Z = AT.map((p) => normalQuantile(p));

/** the four percentiles in order, nudged apart wherever two are equal */
function knotsOf(band: WeekBands): number[] {
  const xs = [band.low, band.q1, band.q3, band.high];

  for (let i = 1; i < xs.length; i++) {
    xs[i] = Math.max(xs[i]!, xs[i - 1]! + 1e-3);
  }

  return xs;
}

/** the share of his weeks under `score`, off the smooth curve */
export function weekBelow(band: WeekBands, score: number): number {
  const xs = knotsOf(band);
  const zs = AT_Z;
  const last = xs.length - 1;
  const secant = (i: number) => (zs[i + 1]! - zs[i]!) / (xs[i + 1]! - xs[i]!);

  if (score <= xs[0]!) {
    return normalCdf(zs[0]! + (score - xs[0]!) * secant(0));
  }

  if (score >= xs[last]!) {
    return normalCdf(zs[last]! + (score - xs[last]!) * secant(last - 1));
  }

  // the slope at each point, Fritsch and Carlson's, which keeps it rising
  const slopes = xs.map((_, i) => {
    if (i === 0) {
      return secant(0);
    }

    if (i === last) {
      return secant(last - 1);
    }

    const a = secant(i - 1);
    const b = secant(i);
    const wa = 2 * (xs[i + 1]! - xs[i]!) + (xs[i]! - xs[i - 1]!);
    const wb = (xs[i + 1]! - xs[i]!) + 2 * (xs[i]! - xs[i - 1]!);

    return (wa + wb) / (wa / a + wb / b);
  });
  let i = 0;

  while (score > xs[i + 1]!) {
    i++;
  }

  const h = xs[i + 1]! - xs[i]!;
  const t = (score - xs[i]!) / h;
  const z = (2 * t ** 3 - 3 * t ** 2 + 1) * zs[i]! +
    (t ** 3 - 2 * t ** 2 + t) * h * slopes[i]! +
    (-2 * t ** 3 + 3 * t ** 2) * zs[i + 1]! +
    (t ** 3 - t ** 2) * h * slopes[i + 1]!;

  return normalCdf(z);
}

/** the score a given share of his weeks fall under, off the same curve */
function weekAtShare(band: WeekBands, share: number): number {
  let lo = Math.min(0, band.low) - 50;
  let hi = band.high + 100;

  for (let k = 0; k < 50; k++) {
    const mid = (lo + hi) / 2;

    if (weekBelow(band, mid) < share) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return (lo + hi) / 2;
}

/** his chance of at least `score` in a week, his chance of playing it counted */
export function atLeast(band: WeekBands, chance: number, score: number): number {
  if (score <= 0) {
    return 1;
  }

  return chance * (1 - weekBelow(band, score));
}

/** one bar of a week's shape: a run of scores and how often he lands in it */
export interface Bin {
  from: number;
  to: number;
  share: number;
}

/**
 * A step for a week's bars that gives a dozen or so of them, a round number
 * of points so the edges read cleanly.
 */
export function stepFor(top: number): number {
  const steps = [1, 2, 2.5, 5, 10];

  return steps.find((s) => top / s <= 16) ?? 10;
}

/**
 * His week as bars: how often he lands in each run of scores from nothing
 * to `top`, out of every week including the ones he does not play. What
 * falls below nothing goes in the first bar and what goes past `top` in the
 * last, so the bars and the chance he sits add up to one.
 */
export function binsOf(band: WeekBands, chance: number, step: number, top: number): Bin[] {
  const count = Math.max(1, Math.round(top / step));

  return Array.from({ length: count }, (_, i) => {
    const from = i * step;
    const to = (i + 1) * step;
    const lo = i === 0 ? 0 : weekBelow(band, from);
    const hi = i === count - 1 ? 1 : weekBelow(band, to);

    return { from, to, share: chance * (hi - lo) };
  });
}

/**
 * The score he reaches in a given share of all his weeks, the ones he sits
 * counted as nothing, so a doubtful player's middle week can be zero.
 */
export function weekQuantile(band: WeekBands, chance: number, share: number): number {
  const sits = 1 - chance;

  if (share <= sits || chance <= 0) {
    return 0;
  }

  return Math.max(0, weekAtShare(band, (share - sits) / chance));
}

/**
 * Where he ranks at his position over the weeks still to come, by what he
 * adds on average, among the players there with anything to add.
 */
export function rankAhead(
  totals: { key: string; position: string; ev: number }[], key: string,
): { rank: number; of: number } | null {
  const his = totals.find((t) => t.key === key);

  if (!his || his.ev <= 0) {
    return null;
  }

  const field = totals.filter((t) => t.position === his.position && t.ev > 0);

  return {
    rank: 1 + field.filter((t) => t.ev > his.ev).length,
    of: field.length,
  };
}
