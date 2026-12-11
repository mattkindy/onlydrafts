/**
 * Our own version of DVOA: what each club's offence and defence were worth
 * per play over the league average, after allowing for who they played.
 *
 * The play value is nflverse's expected points added. That number is
 * already set against the down, the distance and the field position, which
 * is the "over average for the situation" half of DVOA. The share of plays
 * that counted as a success is carried beside it as a second measure.
 *
 * The opponent adjustment is one ridge fit per facet (passes, runs, and the
 * passes thrown at each position group): every play's value is the league
 * average plus an effect for the offence and an effect for the defence, and
 * all the effects are solved for together. A club that met only good
 * defences has its offence marked up, because the fit puts part of its poor
 * plays down to them. Plays between the same two clubs in the same week read
 * the same in such a fit, so they are summed first and the fit is solved from
 * the sums, which gives the same answer as a fit over the plays one by one.
 *
 * The ridge penalty holds each effect to a starting point and not to zero.
 * The starting point is last season's final rating cut by `carry`, and it
 * counts as much as `priorGames` games of plays. In week 1 the rating is the
 * starting point; by midseason this season's plays outweigh it.
 *
 * A rating going into week W of a season reads the plays of earlier weeks of
 * that season and of earlier seasons, and nothing else. `before` filters on
 * that itself, so a caller cannot ask for a rating that has seen its own week.
 *
 * Signs: an offence rating above zero is a good offence. A defence rating
 * above zero is a defence that gives up more than the average one, so it is
 * the soft matchup, and the best defences are the most negative, as in DVOA.
 *
 * Nothing here reads a file. scripts/valueOverAverageEval.ts reads the play
 * files and benches the ratings, and scripts/buildTeamRatings.ts writes the
 * ones the site shows.
 */

export type PlayKind = "pass" | "run";

/** the position groups a pass can be thrown at */
export type TargetGroup = "WR" | "TE" | "RB";

/** what a rating is of: every pass play, every run play, or the passes thrown at one group */
export type Facet = PlayKind | TargetGroup;

export const FACETS: readonly Facet[] = ["pass", "run", "WR", "TE", "RB"];

export interface ValuePlay {
  season: number;
  week: number;
  offence: string;
  defence: string;
  /** a called pass, sacks and scrambles included, or a run */
  kind: PlayKind;
  /** expected points added on the play */
  epa: number;
  /** 1 where the play counted as a success, 0 where not */
  success: number;
  /** the group of the player thrown at, for a pass that had one whose position is known */
  target?: TargetGroup;
  /** the offence's chance of winning before the snap, where the file has one */
  winProbability?: number;
}

export interface ValueSettings {
  /**
   * How hard a rating is held to its starting point, in games: the starting
   * point counts as much as this many games of plays. This is the ridge
   * penalty, and it is the same for every facet once put in games.
   */
  priorGames: number;
  /** how much of last season's final rating a club starts the season on, 0 for none of it */
  carry: number;
  /**
   * What a play counts for when the game is all but over, which is a win
   * probability under 5% or over 95%. 1 counts it in full, 0 leaves it out.
   */
  garbageWeight: number;
}

/**
 * Picked on the 2022 and 2023 team-games by scripts/valueOverAverageEval.ts,
 * which prints every setting it tried. Those are the two seasons before any
 * season the fantasy benches score.
 */
export const VALUE_DEFAULTS: ValueSettings = {
  priorGames: 16,
  carry: 0.6,
  garbageWeight: 1,
};

const GARBAGE_BELOW = 0.05;
const GARBAGE_ABOVE = 0.95;

/**
 * Plays per club per game in each facet, rounded from the 2021 to 2023
 * league averages. Only there to put `priorGames` into plays, so a tight
 * end's seven targets per game are not held to the same count of plays as
 * thirty-eight dropbacks.
 */
export const PLAYS_PER_GAME: Record<Facet, number> = {
  pass: 38,
  run: 24,
  WR: 19,
  TE: 7,
  RB: 6,
};

/** a rating by both measures, each per play over the league average */
export interface Measure {
  epa: number;
  success: number;
}

export interface TeamValue {
  offence: Record<Facet, Measure>;
  /** what the defence gives up, so above zero is the softer defence */
  defence: Record<Facet, Measure>;
  /** this season's plays behind each rating, after the garbage time weight */
  offencePlays: Record<Facet, number>;
  defencePlays: Record<Facet, number>;
}

export interface ValueOverAverage {
  /**
   * Every club's rating going into a week, from the season's earlier weeks
   * and from earlier seasons only. A club with no play on file before then,
   * this season or last, is absent.
   */
  before(season: number, week: number): Map<string, TeamValue>;
  /** the rating after the last week on file for a season */
  final(season: number): Map<string, TeamValue>;
  /**
   * The plain average before a week, less the league's: no opponent
   * adjustment, no starting point, no pull to the middle. Zero for a club
   * with no plays yet. The baseline a rating has to beat.
   */
  rawBefore(season: number, week: number): Map<string, TeamValue>;
}

/** the plays of one offence against one defence in one week, summed */
interface Cell {
  week: number;
  facet: Facet;
  offence: string;
  defence: string;
  weight: number;
  epa: number;
  success: number;
}

const zeroMeasures = (): Record<Facet, Measure> => ({
  pass: { epa: 0, success: 0 },
  run: { epa: 0, success: 0 },
  WR: { epa: 0, success: 0 },
  TE: { epa: 0, success: 0 },
  RB: { epa: 0, success: 0 },
});

const zeroCounts = (): Record<Facet, number> => ({ pass: 0, run: 0, WR: 0, TE: 0, RB: 0 });

export const emptyValue = (): TeamValue => ({
  offence: zeroMeasures(),
  defence: zeroMeasures(),
  offencePlays: zeroCounts(),
  defencePlays: zeroCounts(),
});

function playWeight(play: ValuePlay, settings: ValueSettings): number {
  const wp = play.winProbability;

  if (wp !== undefined && (wp < GARBAGE_BELOW || wp > GARBAGE_ABOVE)) {
    return settings.garbageWeight;
  }

  return 1;
}

/** every season's plays summed into cells, a pass thrown at a group counted under the group as well */
function tally(plays: Iterable<ValuePlay>, settings: ValueSettings): Map<number, Cell[]> {
  const cells = new Map<string, Cell>();
  const bySeason = new Map<number, Cell[]>();

  const add = (play: ValuePlay, facet: Facet, weight: number) => {
    const key = `${play.season}|${play.week}|${facet}|${play.offence}|${play.defence}`;
    let cell = cells.get(key);

    if (!cell) {
      cell = {
        week: play.week, facet, offence: play.offence, defence: play.defence,
        weight: 0, epa: 0, success: 0,
      };
      cells.set(key, cell);

      if (!bySeason.has(play.season)) {
        bySeason.set(play.season, []);
      }

      bySeason.get(play.season)!.push(cell);
    }

    cell.weight += weight;
    cell.epa += weight * play.epa;
    cell.success += weight * play.success;
  };

  for (const play of plays) {
    const weight = playWeight(play, settings);

    if (!(weight > 0) || !Number.isFinite(play.epa) || !Number.isFinite(play.success)) {
      continue;
    }

    add(play, play.kind, weight);

    if (play.kind === "pass" && play.target) {
      add(play, play.target, weight);
    }
  }

  return bySeason;
}

/**
 * Solves A x = b for several right hand sides at once by Gaussian
 * elimination with partial pivoting. The systems here are two unknowns per
 * club, so sixty-four or so.
 */
function solveAll(A: number[][], sides: number[][]): number[][] {
  const d = A.length;
  const M = A.map((row, i) => [...row, ...sides.map((b) => b[i]!)]);
  const width = d + sides.length;

  for (let col = 0; col < d; col++) {
    let pivot = col;

    for (let row = col + 1; row < d; row++) {
      if (Math.abs(M[row]![col]!) > Math.abs(M[pivot]![col]!)) {
        pivot = row;
      }
    }

    [M[col], M[pivot]] = [M[pivot]!, M[col]!];

    const lead = M[col]![col]!;

    if (Math.abs(lead) < 1e-12) {
      throw new Error("the value over average fit is singular; priorGames must be above zero");
    }

    for (let row = 0; row < d; row++) {
      if (row === col) {
        continue;
      }

      const factor = M[row]![col]! / lead;

      if (factor === 0) {
        continue;
      }

      for (let k = col; k < width; k++) {
        M[row]![k]! -= factor * M[col]![k]!;
      }
    }
  }

  return sides.map((_, s) => Array.from({ length: d }, (_, i) => M[i]![d + s]! / M[i]![i]!));
}

/**
 * One facet's ridge fit. The unknowns are an offence effect and a defence
 * effect per club, each measured from its starting point, and the penalty
 * is on that distance. Both measures share the left hand side, so they are
 * solved together. The effects come back with the starting points added on
 * and each side's average taken off, so a rating is against the average club.
 */
function fitFacet(
  cells: Cell[],
  teams: string[],
  startOffence: (team: string) => Measure,
  startDefence: (team: string) => Measure,
  penalty: number,
): { offence: Measure[]; defence: Measure[] } {
  const n = teams.length;
  const index = new Map(teams.map((team, i) => [team, i]));
  const A = Array.from({ length: 2 * n }, () => new Array<number>(2 * n).fill(0));
  const epaSide = new Array<number>(2 * n).fill(0);
  const successSide = new Array<number>(2 * n).fill(0);
  let weight = 0;
  let epa = 0;
  let success = 0;

  for (const cell of cells) {
    weight += cell.weight;
    epa += cell.epa;
    success += cell.success;
  }

  const league: Measure = weight > 0 ? { epa: epa / weight, success: success / weight } : { epa: 0, success: 0 };

  for (const cell of cells) {
    const o = index.get(cell.offence)!;
    const d = n + index.get(cell.defence)!;
    const from = startOffence(cell.offence);
    const against = startDefence(cell.defence);
    // what the plays were worth beyond the league and the two starting points
    const epaLeft = cell.epa - cell.weight * (league.epa + from.epa + against.epa);
    const successLeft = cell.success - cell.weight * (league.success + from.success + against.success);

    A[o]![o]! += cell.weight;
    A[d]![d]! += cell.weight;
    A[o]![d]! += cell.weight;
    A[d]![o]! += cell.weight;
    epaSide[o]! += epaLeft;
    epaSide[d]! += epaLeft;
    successSide[o]! += successLeft;
    successSide[d]! += successLeft;
  }

  for (let i = 0; i < 2 * n; i++) {
    A[i]![i]! += penalty;
  }

  const [epaFit, successFit] = solveAll(A, [epaSide, successSide]);
  const offence = teams.map((team, i) => ({
    epa: startOffence(team).epa + epaFit![i]!,
    success: startOffence(team).success + successFit![i]!,
  }));
  const defence = teams.map((team, i) => ({
    epa: startDefence(team).epa + epaFit![n + i]!,
    success: startDefence(team).success + successFit![n + i]!,
  }));

  return { offence: centred(offence), defence: centred(defence) };
}

function centred(values: Measure[]): Measure[] {
  const count = Math.max(1, values.length);
  const epa = values.reduce((sum, v) => sum + v.epa, 0) / count;
  const success = values.reduce((sum, v) => sum + v.success, 0) / count;

  return values.map((v) => ({ epa: v.epa - epa, success: v.success - success }));
}

/**
 * The ratings for every season the plays cover. The plays are summed once
 * here, and each season and week asked for is fitted once and kept.
 *
 * A season's starting point is the final rating of the season before it.
 * Where the plays do not go back that far, `finals` can hand over a final
 * rating worked out earlier and kept, so one season's plays are enough to
 * rate it. The plays win where both are there.
 */
export function valueOverAverage(
  plays: Iterable<ValuePlay>,
  settings: ValueSettings = VALUE_DEFAULTS,
  finals?: (season: number) => Map<string, TeamValue> | undefined,
): ValueOverAverage {
  if (!(settings.priorGames > 0)) {
    throw new Error("priorGames must be above zero, or the offence and defence effects cannot be told apart");
  }

  const bySeason = tally(plays, settings);
  const fitted = new Map<string, Map<string, TeamValue>>();

  const earlier = (season: number, week: number) =>
    (bySeason.get(season) ?? []).filter((cell) => cell.week < week);

  const before = (season: number, week: number): Map<string, TeamValue> => {
    const key = `${season}|${week}`;
    const kept = fitted.get(key);

    if (kept) {
      return kept;
    }

    // last season's final rating, which itself read only that season and the ones before it
    const last = bySeason.has(season - 1)
      ? before(season - 1, Infinity)
      : finals?.(season - 1) ?? new Map<string, TeamValue>();
    const cells = earlier(season, week);
    const teams = [...new Set([...last.keys(), ...cells.flatMap((c) => [c.offence, c.defence])])].sort();
    const ratings = new Map(teams.map((team) => [team, emptyValue()]));
    const none: Measure = { epa: 0, success: 0 };

    for (const facet of FACETS) {
      const mine = cells.filter((cell) => cell.facet === facet);
      const start = (side: "offence" | "defence") => (team: string): Measure => {
        const was = last.get(team)?.[side][facet] ?? none;

        return { epa: settings.carry * was.epa, success: settings.carry * was.success };
      };
      const fit = fitFacet(mine, teams, start("offence"), start("defence"), settings.priorGames * PLAYS_PER_GAME[facet]);

      teams.forEach((team, i) => {
        const rating = ratings.get(team)!;

        rating.offence[facet] = fit.offence[i]!;
        rating.defence[facet] = fit.defence[i]!;
      });

      for (const cell of mine) {
        ratings.get(cell.offence)!.offencePlays[facet] += cell.weight;
        ratings.get(cell.defence)!.defencePlays[facet] += cell.weight;
      }
    }

    fitted.set(key, ratings);

    return ratings;
  };

  const rawBefore = (season: number, week: number): Map<string, TeamValue> => {
    const cells = earlier(season, week);
    const ratings = new Map<string, TeamValue>();
    const of = (team: string) => {
      if (!ratings.has(team)) {
        ratings.set(team, emptyValue());
      }

      return ratings.get(team)!;
    };

    for (const facet of FACETS) {
      const mine = cells.filter((cell) => cell.facet === facet);
      const weight = mine.reduce((sum, c) => sum + c.weight, 0);
      const league: Measure = weight > 0
        ? { epa: mine.reduce((s, c) => s + c.epa, 0) / weight, success: mine.reduce((s, c) => s + c.success, 0) / weight }
        : { epa: 0, success: 0 };

      // sums first, then each club's average less the league's
      for (const cell of mine) {
        const attack = of(cell.offence);
        const guard = of(cell.defence);

        attack.offencePlays[facet] += cell.weight;
        attack.offence[facet].epa += cell.epa;
        attack.offence[facet].success += cell.success;
        guard.defencePlays[facet] += cell.weight;
        guard.defence[facet].epa += cell.epa;
        guard.defence[facet].success += cell.success;
      }

      for (const rating of ratings.values()) {
        for (const [measure, count] of [
          [rating.offence[facet], rating.offencePlays[facet]],
          [rating.defence[facet], rating.defencePlays[facet]],
        ] as const) {
          measure.epa = count > 0 ? measure.epa / count - league.epa : 0;
          measure.success = count > 0 ? measure.success / count - league.success : 0;
        }
      }
    }

    return ratings;
  };

  return { before, final: (season) => before(season, Infinity), rawBefore };
}

/**
 * The clubs at each end of one rating: the `count` lowest and the `count`
 * highest. For a defence rating the lowest are the best defences and the
 * highest are the softest. Ties go by club code, so a rerun picks the same.
 */
export function extremes(
  ratings: Map<string, TeamValue>,
  value: (rating: TeamValue) => number,
  count = 5,
): { lowest: Set<string>; highest: Set<string> } {
  const ordered = [...ratings]
    .map(([team, rating]) => ({ team, value: value(rating) }))
    .sort((a, b) => a.value - b.value || a.team.localeCompare(b.team));

  // with fewer than two lots of `count` clubs the ends would overlap
  const take = Math.min(count, Math.floor(ordered.length / 2));

  return {
    lowest: new Set(ordered.slice(0, take).map((o) => o.team)),
    highest: new Set(ordered.slice(ordered.length - take).map((o) => o.team)),
  };
}
