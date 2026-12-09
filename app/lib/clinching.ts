/**
 * Who has clinched what, who is out, and what each team needs from the
 * coming week, worked out by trying every way the games left can go.
 *
 * Once a season is down to its last couple of weeks there are few enough
 * results left to try them all: six games a week is 64 ways one week can
 * go, and two weeks 4,096. Each is ranked with the league's own
 * tiebreakers by the same function the simulation uses, so a clinch here
 * is one the league's rules would agree with.
 *
 * Points are the hard part. Where points for decide a tie, the points a
 * team scores in the games left matter as much as whether it wins them,
 * and nobody knows them. So each way the games can go is ranked twice:
 * once with the team scoring nothing more while everybody else scores
 * the most a team can (`mostAGame`) in each game left, and once the other
 * way round. In through the
 * first, it is in however the points fall; out through the second, it is
 * out however they fall; anything between turns on points. A clinch here
 * is a clinch, rather than a likely one.
 */

import { bitsIn, scenariosOf, type Cube } from "./scenarios.ts";
import { withGames, type SeedRow } from "./seasonStats.ts";
import { seedTable, type SeedRules } from "./tiebreaks.ts";

/**
 * The most a team could score in a week, read off the league's own
 * season: its best week so far with a quarter again on top, so a
 * scoring system that pays more, or a team that has its week of weeks,
 * is allowed for. Before anybody has played, any gap in points can close.
 */
export function mostAGameFrom(weekly: (number | null)[][]): number {
  let most = 0;

  for (const weeks of weekly) {
    for (const points of weeks) {
      most = Math.max(most, points ?? 0);
    }
  }

  return most > 0 ? most * 1.25 : Infinity;
}

/** the most games tried every way; past this the season is too far out for a clinch to say much */
export const MOST_GAMES = 12;

export type Goal = "playoffs" | "division" | "bye";

/** how a team stands against one goal: settled either way, or open */
export type Standing = "clinched" | "out" | "open";

/** what one result of the coming week does for a team's goal, with the other results it needs */
export interface Needs {
  goal: Goal;
  /** the team's own result */
  result: "win" | "loss";
  /** what it brings: the goal settled for it, or ended */
  brings: "clinched" | "out";
  /** results elsewhere that have to go with it, each "the winner of a game", none where its own result is enough */
  with: { winner: string; loser: string }[];
  /** true where it also takes points: settled for some scores and not others */
  points: boolean;
}

export interface TeamClinch {
  owner: string;
  playoffs: Standing;
  division?: Standing;
  bye?: Standing;
  /** what the coming week can settle for it, its own result first */
  needs: Needs[];
}

/**
 * Every way a team whose playoff spot is open gets in, in the fewest
 * results: `sure` whatever the points, `onPoints` only with enough of
 * them. Each scenario lists the results it takes, its own game first.
 */
export interface Scenarios {
  sure: Result[][];
  onPoints: Result[][];
  /**
   * The teams it comes down to points with, where it does: the ones
   * still level with this team when points for was reached, most often
   * first. A team level on record but settled earlier, on head-to-head
   * or by its division, is not one of them.
   */
  pointsWith: string[];
}

/** one game's result in a scenario, by its week's place from the coming one */
export interface Result {
  winner: string;
  loser: string;
  week: number;
}

/**
 * One thing a way to clinch takes, the way a league's own scenarios
 * screen lists them: a result, a result by so many points, or one team
 * finishing the week ahead of another in points for.
 */
export type Atom =
  /** a game's result; `about` is the side the words name, "Kaifeng loss" or "Kaifeng win" */
  | { kind: "result"; winner: string; loser: string; week: number; about: "winner" | "loser" }
  /** a game won by more than `gap` points (`more`), or by less than it */
  | { kind: "margin"; winner: string; loser: string; gap: number; more: boolean }
  /** `team` ending the week ahead of `of` in points for; `lead` is its lead now, below zero where it trails */
  | { kind: "ahead"; team: string; of: string; lead: number }
  /** where the points cannot be checked exactly: coming out ahead on them */
  | { kind: "points" }
  /** either of two conditions on the same rival: "Kaifeng loss or stay ahead of Kaifeng" */
  | { kind: "either"; options: [Atom, Atom] };

/** how the coming week can settle one goal for a team */
export interface GoalPaths {
  goal: Goal;
  /** any one of these settles it; each lists what all has to happen, its own game first */
  chains: Atom[][];
  /** every chain takes the team's own win, so it is lifted out of them */
  win: boolean;
  /** the games the chains turn on, as the pair, the team's own first */
  games: [string, string][];
  /** false where points were only checked roughly, as with more than one week left */
  exact: boolean;
}

export interface TeamPaths {
  owner: string;
  /** the goals still open, a bye first, then the division, then a playoff spot */
  open: GoalPaths[];
  /** the goals already settled, won or lost */
  settled: { goal: Goal; standing: "clinched" | "out" }[];
}

export interface Clinching {
  teams: TeamClinch[];
  /**
   * A team's scenarios, worked out when asked for since a team with many
   * ways in can take a while; null where its spot is settled.
   */
  scenariosFor?: (owner: string) => Scenarios | null;
  /**
   * Each of a team's open goals as a list of ways to clinch it this
   * week, worked out when asked for. With one week left the points are
   * checked exactly: "win by 12.31+", "stay ahead of ann in total points".
   */
  pathsFor?: (owner: string) => TeamPaths | null;
  /** false where too many games are left to try them all, and nothing is said */
  worked: boolean;
}

/** scores come in hundredths, so a lead has to be at least this to be a lead */
const HUNDREDTH = 0.01;

/**
 * Scores that meet every bound, or null where none can. Each bound is
 * three numbers u, v, w saying score v less score u is at most w; the
 * last node is zero. Bellman-Ford from a source tied to every node: a
 * cycle that keeps shrinking means the bounds cannot all hold. Only the
 * first `length` numbers are read, so one buffer can be reused.
 */
export function scoresFor(
  n: number, bounds: ArrayLike<number>, length = bounds.length,
): Float64Array | null {
  const d = new Float64Array(n + 1);

  for (let pass = 0; pass <= n + 1; pass++) {
    let moved = false;

    for (let k = 0; k < length; k += 3) {
      const u = bounds[k]!;
      const v = bounds[k + 1]!;
      const through = d[u]! + bounds[k + 2]!;

      if (through < d[v]! - 1e-9) {
        d[v] = through;
        moved = true;
      }
    }

    if (!moved) {
      const scores = new Float64Array(n);

      for (let j = 0; j < n; j++) {
        scores[j] = d[j]! - d[n]!;
      }

      return scores;
    }
  }

  return null;
}

/**
 * The fewest, shortest cubes that cover every way marked 1 in `value`,
 * free to take in any marked -1 (a way that cannot happen) and never
 * one marked 0. Each way marked 1 not yet covered is grown into a cube
 * by dropping one condition at a time while the cube stays clear of the
 * 0s, trying a few orders and keeping the one that covers the most; a
 * cube the rest already cover is dropped at the end. Not the
 * Quine-McCluskey way: with sixteen conditions every cube of every size
 * is too many to list on a phone, and growing from the ways is not.
 */
export function minimize(
  value: Int8Array, vars: number, weight: (bit: number) => number,
): Cube[] {
  const full = (1 << vars) - 1;
  const fits = (fixed: number, val: number) => {
    const free = full & ~fixed;

    for (let s = free; ; s = (s - 1) & free) {
      if (value[val | s] === 0) {
        return false;
      }

      if (!s) {
        return true;
      }
    }
  };
  const costOf = (fixed: number) => {
    let cost = 0;

    for (let b = 0; b < vars; b++) {
      cost += fixed & (1 << b) ? weight(b) : 0;
    }

    return cost;
  };
  const each = (c: Cube, see: (way: number) => void) => {
    const free = full & ~c.fixed;

    for (let s = free; ; s = (s - 1) & free) {
      see(c.value | s);

      if (!s) {
        break;
      }
    }
  };
  const bits = Array.from({ length: vars }, (_, b) => b);
  const costly = [...bits].sort((x, y) => weight(y) - weight(x) || x - y);
  const orders = [costly, [...costly].reverse(), bits, [...bits].reverse()];

  const pass = (seeds: number[]) => {
    const covered = new Uint8Array(full + 1);
    const chosen: Cube[] = [];

    for (const m of seeds) {
      if (value[m] !== 1 || covered[m]) {
        continue;
      }

      let best: Cube = { fixed: full, value: m };
      let bestFresh = -1;
      let bestCost = Infinity;

      for (const order of orders) {
        let fixed = full;
        let val = m;

        for (const b of order) {
          const bit = 1 << b;

          if (fits(fixed & ~bit, val & ~bit)) {
            fixed &= ~bit;
            val &= ~bit;
          }
        }

        const c = { fixed, value: val };
        let fresh = 0;

        each(c, (way) => { fresh += value[way] === 1 && !covered[way] ? 1 : 0; });

        const cost = costOf(fixed);

        if (fresh > bestFresh || (fresh === bestFresh && cost < bestCost)) {
          best = c;
          bestFresh = fresh;
          bestCost = cost;
        }
      }

      chosen.push(best);
      each(best, (way) => { covered[way] = 1; });
    }

    // drop any cube the others cover, the costliest first
    const counts = new Uint16Array(full + 1);

    for (const c of chosen) {
      each(c, (way) => { counts[way]!++; });
    }

    const kept = [...chosen].sort((x, y) => costOf(y.fixed) - costOf(x.fixed));

    for (let k = 0; k < kept.length; k++) {
      let needed = false;

      each(kept[k]!, (way) => { needed ||= value[way] === 1 && counts[way] === 1; });

      if (!needed) {
        each(kept[k]!, (way) => { counts[way]!--; });
        kept.splice(k--, 1);
      }
    }

    return kept;
  };

  const up = Array.from({ length: full + 1 }, (_, m) => m);
  const tries = [pass(up), pass([...up].reverse())];
  const total = (cubes: Cube[]) => cubes.reduce((sum, c) => sum + costOf(c.fixed), 0);

  return tries.sort((x, y) => x.length - y.length || total(x) - total(y))[0]!;
}

/**
 * Every team's standing, and what the first week of `toCome` can settle.
 * A game somebody has already picked a winner for is settled as picked.
 */
export function clinching(input: {
  table: SeedRow[];
  /** the pairings of every week still to play, the coming one first */
  toCome: [string, string][][];
  playoffTeams: number;
  /** teams that sit out the first round */
  byes: number;
  rules: SeedRules;
  divisionOf?: Map<string, number>;
  /** the most a team could score in one game, from `mostAGameFrom` */
  mostAGame: number;
  /**
   * The coming week's games already over, with their scores, which count
   * as played rather than being tried both ways. A game counted as over
   * that is still being played says how much more each side could add.
   */
  over?: {
    a: string; b: string; points: [number, number];
    stillToCome?: [number, number];
  }[];
}): Clinching {
  // the games already over count as played, as they finished
  const table0 = withGames(input.table, input.over ?? []);
  const owners = table0.map((t) => t.owner);
  const n = owners.length;
  const at = new Map(owners.map((o, i) => [o, i]));
  const done = (a: string, b: string) => input.over?.find((g) =>
    (g.a === a && g.b === b) || (g.a === b && g.b === a));
  const games = input.toCome.flatMap((week, w) => week
    .filter(([a, b]) => at.has(a) && at.has(b) && !(w === 0 && done(a, b)))
    .map(([a, b]) => ({ a: at.get(a)!, b: at.get(b)!, week: w })));

  if (games.length > MOST_GAMES) {
    return { teams: [], worked: false };
  }

  const division = owners.map((o) => input.divisionOf?.get(o) ?? null);
  const byDivision = input.rules.divisions &&
    new Set(division.filter((d) => d !== null)).size > 1;
  const left = new Array<number>(n).fill(0);

  for (const g of games) {
    left[g.a]!++;
    left[g.b]!++;
  }

  /**
   * What each team could still add in a game counted as over that is not
   * finished: the side up sixty with a player still to go. The result
   * stands, but his points are still to come, and a points tie at the
   * line can turn on them, so they widen the worst and the best like a
   * game still to play does.
   */
  const stillToCome = new Array<number>(n).fill(0);

  for (const g of input.over ?? []) {
    const [a, b] = [at.get(g.a), at.get(g.b)];

    if (a !== undefined && b !== undefined && g.stillToCome) {
      stillToCome[a] = g.stillToCome[0];
      stillToCome[b] = g.stillToCome[1];
    }
  }

  const baseWins = table0.map((t) => t.wins + t.ties / 2);
  const basePf = table0.map((t) => t.pf);
  const basePa = table0.map((t) => t.pa ?? 0);
  const allWon = table0.map((t) => (t.allWins ?? 0) + (t.allTies ?? 0) / 2);
  const allGames = table0.map((t) =>
    (t.allWins ?? 0) + (t.allLosses ?? 0) + (t.allTies ?? 0));
  const basePairWon = new Float64Array(n * n);
  const basePairGames = new Float64Array(n * n);

  table0.forEach((t, i) => {
    for (const [them, record] of Object.entries(t.versus ?? {})) {
      const j = at.get(them);

      if (j !== undefined) {
        basePairWon[i * n + j] = record.won;
        basePairGames[i * n + j] = record.games;
      }
    }
  });

  const wins = new Float64Array(n);
  const pf = new Float64Array(n);
  const pa = new Float64Array(n);
  const pairWon = new Float64Array(n * n);
  const pairGames = new Float64Array(n * n);
  const flip = () => 0;
  const table = { primary: wins, wins, pf, pa, allWon, allGames, pairWon, pairGames, division };

  /**
   * For each way the games go (bit k set: game k's first team wins), and
   * each team, what it gets at worst and at best: [made it, won its
   * division, a bye], as bits.
   */
  const ways = 1 << games.length;
  const worst = new Uint8Array(ways * n);
  const best = new Uint8Array(ways * n);
  const got = (seeds: number[], winners: number[], i: number) =>
    (seeds.includes(i) ? 1 : 0) |
    (winners.includes(i) ? 2 : 0) |
    (seeds.indexOf(i) >= 0 && seeds.indexOf(i) < input.byes ? 4 : 0);

  /** the table as it stands once the games go this way */
  const playWay = (way: number) => {
    wins.set(baseWins);
    pairWon.set(basePairWon);
    pairGames.set(basePairGames);

    games.forEach((g, k) => {
      const [w, l] = way & (1 << k) ? [g.a, g.b] : [g.b, g.a];

      wins[w]!++;
      pairWon[w * n + l]!++;
      pairGames[w * n + l]!++;
      pairGames[l * n + w]!++;
    });
  };

  /**
   * The points as they stand for team i at worst, where it scores and is
   * scored on no more and everybody else the most, or at best, the other
   * way round.
   */
  const pointsAt = (i: number, atBest: boolean) => {
    for (let j = 0; j < n; j++) {
      const more = (j === i) !== atBest
        ? 0
        : input.mostAGame * left[j]! + stillToCome[j]!;

      pf[j] = basePf[j]! + more;
      pa[j] = basePa[j]! + more;
    }
  };

  for (let way = 0; way < ways; way++) {
    playWay(way);

    for (let i = 0; i < n; i++) {
      pointsAt(i, false);
      const low = seedTable(table, input.rules, input.playoffTeams, flip);

      worst[way * n + i] = got(low.seeds, low.winners, i);

      pointsAt(i, true);
      const high = seedTable(table, input.rules, input.playoffTeams, flip);

      best[way * n + i] = got(high.seeds, high.winners, i);
    }
  }

  const goals: [Goal, number][] = [
    ["playoffs", 1],
    ...(byDivision ? [["division", 2] as [Goal, number]] : []),
    ...(input.byes > 0 ? [["bye", 4] as [Goal, number]] : []),
  ];

  /** how a goal stands for team i over the ways that pass `keep` */
  const over = (i: number, bit: number, keep: (way: number) => boolean) => {
    let always = true;
    let never = true;
    let bestAlways = true;
    let any = false;

    for (let way = 0; way < ways; way++) {
      if (!keep(way)) {
        continue;
      }

      any = true;

      const low = (worst[way * n + i]! & bit) !== 0;
      const high = (best[way * n + i]! & bit) !== 0;

      always &&= low;
      never &&= !high;
      bestAlways &&= high;
    }

    // with enough points: in at best every way, though not at worst
    return { always: any && always, never: any && never, withPoints: any && bestAlways && !always };
  };

  const coming = games.flatMap((g, k) => (g.week === 0 ? [k] : []));
  const nameOf = (i: number) => owners[i]!;
  const winnerOf = (k: number, firstWins: boolean) => {
    const g = games[k]!;

    return firstWins
      ? { winner: nameOf(g.a), loser: nameOf(g.b) }
      : { winner: nameOf(g.b), loser: nameOf(g.a) };
  };

  const teams = owners.map((owner, i): TeamClinch => {
    const standingOf = (bit: number): Standing => {
      const all = over(i, bit, () => true);

      return all.always ? "clinched" : all.never ? "out" : "open";
    };
    const needs: Needs[] = [];
    const mine = coming.find((k) => games[k]!.a === i || games[k]!.b === i);

    for (const [goal, bit] of goals) {
      if (standingOf(bit) !== "open" || mine === undefined) {
        continue;
      }

      const g = games[mine]!;

      // a win can clinch, and a loss can clinch with help or end it; a win
      // never ends anything a loss would not
      const asks: ["win" | "loss", "clinched" | "out"][] =
        [["win", "clinched"], ["loss", "clinched"], ["loss", "out"]];

      for (const [result, brings] of asks) {
        // the ways where this team's game goes this way
        const iWin = result === "win";
        const own = (way: number) => (((way >> mine) & 1) === 1) === (g.a === i ? iWin : !iWin);
        const settles = (s: ReturnType<typeof over>) => (brings === "clinched" ? s.always : s.never);
        const alone = over(i, bit, own);

        if (settles(alone)) {
          needs.push({ goal, result, brings, with: [], points: false });
          continue;
        }

        // or with one other result this week
        for (const k of coming) {
          if (k === mine) {
            continue;
          }

          for (const firstWins of [true, false]) {
            const s = over(i, bit, (way) => own(way) && (((way >> k) & 1) === 1) === firstWins);

            if (settles(s)) {
              needs.push({ goal, result, brings, with: [winnerOf(k, firstWins)], points: false });
            }
          }
        }

        // a result that settles it however the rest go, given enough points
        if (brings === "clinched" && alone.withPoints) {
          needs.push({ goal, result, brings, with: [], points: true });
        }
      }
    }

    const playoffs = standingOf(1);

    return {
      owner,
      playoffs,
      ...(byDivision ? { division: standingOf(2) } : {}),
      ...(input.byes > 0 ? { bye: standingOf(4) } : {}),
      needs,
    };
  });

  const known = new Map<string, Scenarios | null>();
  const scenariosFor = (owner: string): Scenarios | null => {
    const i = at.get(owner);

    if (i === undefined || teams[i]!.playoffs !== "open") {
      return null;
    }

    if (known.has(owner)) {
      return known.get(owner)!;
    }

    const sure: number[] = [];
    const onPoints: number[] = [];

    for (let way = 0; way < ways; way++) {
      if (worst[way * n + i]! & 1) {
        sure.push(way);
      } else if (best[way * n + i]! & 1) {
        onPoints.push(way);
      }
    }

    const said = (cube: Cube): Result[] => games
      .flatMap((g, k) => (cube.fixed >> k) & 1
        ? [{ ...winnerOf(k, ((cube.value >> k) & 1) === 1), week: g.week, own: g.a === i || g.b === i }]
        : [])
      .sort((x, y) => Number(y.own) - Number(x.own) || x.week - y.week)
      .map(({ winner, loser, week }) => ({ winner, loser, week }));
    /**
     * Who the points tie is with: each way that comes down to points,
     * played again at this team's worst with the tiebreakers written
     * down, and the teams still level with it when points for was
     * reached counted.
     */
    const facing = new Map<number, number>();

    for (const way of onPoints) {
      playWay(way);
      pointsAt(i, false);

      const placed = seedTable(table, input.rules, input.playoffTeams, flip, true);
      const met = new Set<number>();

      for (const note of placed.notes ?? []) {
        for (const step of note.steps) {
          if (step.by === "pf" && step.among.includes(i)) {
            step.among.forEach((j) => { if (j !== i) met.add(j); });
          }
        }
      }

      met.forEach((j) => facing.set(j, (facing.get(j) ?? 0) + 1));
    }

    /**
     * The points ways are listed without leaning on the sure ones. Taking
     * those as free let "in on points if Brave beats Brad" stand for a
     * case where Brave winning was only half of it: with the other game
     * one way he was in whatever the points, and with it the other way a
     * three-way tie went to points. Each points scenario now names every
     * result it takes, so it says exactly when the points matter.
     */
    const found = {
      sure: scenariosOf(sure, games.length).map(said),
      onPoints: scenariosOf(onPoints, games.length).map(said),
      pointsWith: [...facing.entries()]
        .sort((x, y) => y[1] - x[1] || x[0] - y[0])
        .map(([j]) => nameOf(j)),
    };

    known.set(owner, found);
    return found;
  };

  const pathsFor = pathsOf({
    owners, games, n, ways, worst, best, wins, pf, pa, basePf, basePa, left, stillToCome,
    table, rules: input.rules, playoffTeams: input.playoffTeams, mostAGame: input.mostAGame,
    goals, division, byDivision: Boolean(byDivision), standingOf: (i, bit) => {
      let always = true;
      let never = true;

      for (let way = 0; way < ways; way++) {
        always &&= (worst[way * n + i]! & bit) !== 0;
        never &&= (best[way * n + i]! & bit) === 0;
      }

      return always ? "clinched" : never ? "out" : "open";
    },
    playWay, got, wonNow: baseWins,
  });

  return { teams, worked: true, scenariosFor, pathsFor };
}

/** the goals in the order a team's card lists them: the biggest first */
const GOAL_ORDER: Goal[] = ["bye", "division", "playoffs"];

/** most orders on points tried for one team, past which its points are checked roughly */
const MOST_CELLS = 12000;

/**
 * Each team's ways to clinch, as `Clinching.pathsFor` gives them.
 *
 * With one week left the points can be checked exactly. A team's points
 * for after the week is what it has now plus what it scores, so whether
 * it finishes ahead of another team is whether it outscores that team by
 * the gap between them, and whether it wins its game is whether it
 * outscores its opponent. Both are bounds on the difference of two
 * scores, and a set of those either has scores that meet it or does not,
 * which Bellman-Ford says (`scoresFor`). So for each way the results can
 * go, every order the teams level on record can finish in on points is
 * tried, kept if some scores give it, and ranked by the league's rules:
 * that is every outcome the week can have, and nothing it cannot.
 *
 * What a team needs is then written in the fewest conditions: which
 * results, and which of the points orders that matter. Those come out as
 * "win by 12.31+" where the order is with its own opponent, "stay ahead
 * of ann in total points" where it is with somebody else, and "ann stays
 * ahead of bo" where two other teams' order decides it, as it can where
 * a division is settled on points.
 *
 * With more than one week left a team's points are the sum of two
 * weeks, which these bounds cannot hold, and where a tiebreaker before
 * points for turns on scores (points against, all-play) the same goes;
 * there a way that comes down to points says only that.
 */
function pathsOf(c: {
  owners: string[];
  games: { a: number; b: number; week: number }[];
  n: number;
  ways: number;
  worst: Uint8Array;
  best: Uint8Array;
  wins: Float64Array;
  pf: Float64Array;
  pa: Float64Array;
  basePf: number[];
  basePa: number[];
  left: number[];
  stillToCome: number[];
  table: Parameters<typeof seedTable>[0];
  rules: SeedRules;
  playoffTeams: number;
  mostAGame: number;
  goals: [Goal, number][];
  /** each team's division, and whether division winners get in */
  division: (number | null)[];
  byDivision: boolean;
  standingOf: (i: number, bit: number) => Standing;
  playWay: (way: number) => void;
  got: (seeds: number[], winners: number[], i: number) => number;
  wonNow: number[];
}): (owner: string) => TeamPaths | null {
  const { owners, games, n, ways, worst, best, basePf } = c;
  const G = games.length;
  const at = new Map(owners.map((o, i) => [o, i]));
  const roughTies = (chain: string[]) => {
    const points = chain.indexOf("pf");
    const rough = chain.findIndex((t) => t === "paMost" || t === "paFewest" || t === "allplay");

    return rough >= 0 && (points < 0 || rough < points);
  };
  const exact = games.every((g) => g.week === 0) && c.rules.seedBy === "wins" &&
    !roughTies(c.rules.ties) && !roughTies(c.rules.wildTies ?? []);
  const most = Number.isFinite(c.mostAGame) ? c.mostAGame : 1e5;
  // the most each team can still add this week
  const cap = owners.map((_, i) => (c.left[i]! > 0 ? most : c.stillToCome[i]!));
  // each team's game this week, -1 for none
  const gameOf = new Array<number>(n).fill(-1);

  games.forEach((g, k) => {
    if (g.week === 0) {
      gameOf[g.a] = k;
      gameOf[g.b] = k;
    }
  });

  const firstWins = (way: number, k: number) => ((way >> k) & 1) === 1;
  /** the bounds every way has: each score from nothing to its most, and each game's winner ahead */
  const boundsFor = (way: number): number[] => {
    const bounds: number[] = [];

    for (let j = 0; j < n; j++) {
      bounds.push(j, n, 0, n, j, cap[j]!);
    }

    games.forEach((g, k) => {
      const [w, l] = firstWins(way, k) ? [g.a, g.b] : [g.b, g.a];

      bounds.push(w, l, -HUNDREDTH);
    });

    return bounds;
  };
  /** a bound putting team a ahead of team b in points for once the week is in */
  const ahead = (bounds: number[], a: number, b: number) => {
    bounds.push(a, b, basePf[a]! - basePf[b]! - HUNDREDTH);
  };
  /** whether a can finish ahead of b in this way at all, before the other bounds */
  const canLead = (way: number, a: number, b: number) => {
    const k = gameOf[a]!;
    const most = k >= 0 && k === gameOf[b] && games[k]!.week === 0
      ? ((games[k]!.a === a) === firstWins(way, k) ? cap[a]! : -HUNDREDTH)
      : cap[a]!;

    return basePf[a]! - basePf[b]! + most >= HUNDREDTH - 1e-9;
  };

  /**
   * For each way the results go, every order on points that can matter
   * to one team, and what each gives it. Points for only ever splits
   * teams level on record, so what a team gets turns on the order of its
   * own group, the teams level with it, and where division winners get
   * in, of each group holding a division's leaders level for its title,
   * since who wins a division decides who is left for the wild cards.
   * Every other group is ranked however its scores fall.
   */
  interface WayCells {
    pairs: [number, number][];
    groups: number[];
    cells: { order: number; got: number }[];
  }

  const cellsMemo = new Map<number, WayCells[] | null>();

  const cellsFor = (i: number): WayCells[] | null => {
    const out: WayCells[] = [];
    let total = 0;

    for (let way = 0; way < ways; way++) {
      c.playWay(way);

      const level = new Map<number, number[]>();

      for (let j = 0; j < n; j++) {
        const w = c.wins[j]!;

        level.set(w, [...(level.get(w) ?? []), j]);
      }

      /**
       * Out whatever the points: as many teams above it on record as
       * there are places, and no division to win. Each of those is a
       * division winner or a wild card ahead of it.
       */
      const above = owners.filter((_, j) => c.wins[j]! > c.wins[i]!).length;
      const noTitle = !c.byDivision ||
        owners.some((_, j) => c.division[j] === c.division[i] && c.wins[j]! > c.wins[i]!);

      if (noTitle && above >= c.playoffTeams) {
        out.push({ pairs: [], groups: [], cells: [{ order: 0, got: 0 }] });
        continue;
      }

      // its own level, and each division's top level where more than one team is on it
      const levels = new Set([c.wins[i]!]);

      if (c.byDivision) {
        for (const d of new Set(c.division)) {
          const mates = owners.flatMap((_, j) => (c.division[j] === d ? [j] : []));
          const top = Math.max(...mates.map((j) => c.wins[j]!));

          if (mates.filter((j) => c.wins[j] === top).length > 1) {
            levels.add(top);
          }
        }
      }

      const groups = [...levels].map((w) => level.get(w)!).filter((g) => g.length > 1);

      if (groups.some((g) => g.length > 7)) {
        return null;
      }

      const pairs: [number, number][] = [];
      const groupBits = groups.map((g) => {
        let bits = 0;

        for (let x = 0; x < g.length; x++) {
          for (let y = x + 1; y < g.length; y++) {
            bits |= 1 << pairs.length;
            pairs.push([g[x]!, g[y]!]);
          }
        }

        return bits;
      });

      if (pairs.length > 30) {
        return null;
      }

      const cells: WayCells["cells"] = [];
      // each group's orders, top first, one team at a time where it can lead the rest
      const ordersOf = (group: number[]): number[][] => {
        const found: number[][] = [];
        const walk = (done: number[], rest: number[]) => {
          if (!rest.length) {
            found.push(done);
            return;
          }

          for (const x of rest) {
            const others = rest.filter((y) => y !== x);

            if (others.every((y) => canLead(way, x, y))) {
              walk([...done, x], others);
            }
          }
        };

        walk([], group);
        return found;
      };
      const orders = groups.map(ordersOf);
      const walk = (k: number, bounds: number[], scores: Float64Array | null) => {
        if (total > MOST_CELLS) {
          return;
        }

        if (k === groups.length) {
          const s = scores ?? scoresFor(n, bounds)!;

          for (let j = 0; j < n; j++) {
            c.pf[j] = basePf[j]! + s[j]!;
            c.pa[j] = c.basePa[j]!;
          }

          games.forEach((g) => {
            c.pa[g.a]! += s[g.b]!;
            c.pa[g.b]! += s[g.a]!;
          });

          const placed = seedTable(c.table, c.rules, c.playoffTeams, () => 0);
          let order = 0;

          pairs.forEach(([a, b], p) => {
            order |= c.pf[a]! > c.pf[b]! ? 1 << p : 0;
          });

          cells.push({ order, got: c.got(placed.seeds, placed.winners, i) });
          total++;
          return;
        }

        for (const order of orders[k]!) {
          const more = [...bounds];

          for (let x = 1; x < order.length; x++) {
            ahead(more, order[x - 1]!, order[x]!);
          }

          const s = scoresFor(n, more);

          if (s) {
            walk(k + 1, more, s);
          }
        }
      };

      walk(0, boundsFor(way), null);

      if (total > MOST_CELLS) {
        return null;
      }

      out.push({ pairs, groups: groupBits, cells });
    }

    return out;
  };

  const nameOf = (i: number) => owners[i]!;
  const pairKey = (a: number, b: number) => (a < b ? a * n + b : b * n + a);

  /**
   * One goal's ways to clinch, as cubes over the results and the points
   * orders that matter, and the goal settled where it is. Null where the
   * orders are more than can be tried here; no cubes where they can be
   * tried but are too many to write down, and then each way only says
   * whether it is sure, or down to points (1 and 2 in `status`).
   */
  const exactGoal = (i: number, bit: number):
    | { standing: "clinched" | "out" }
    | {
      standing: "open"; status: Int8Array;
      cubes: Cube[] | null; pairs: [number, number][]; value: Int8Array;
    }
    | null => {
    const cellsAll = cellsMemo.has(i) ? cellsMemo.get(i)! : cellsFor(i);

    cellsMemo.set(i, cellsAll);

    if (!cellsAll) {
      return null;
    }

    // 1 sure, 0 never, 2 down to points
    const status = new Int8Array(ways);

    for (let way = 0; way < ways; way++) {
      const cells = cellsAll[way]!.cells;
      let on = 0;

      for (const cell of cells) {
        on += cell.got & bit ? 1 : 0;
      }

      status[way] = on === cells.length ? 1 : on === 0 ? 0 : 2;
    }

    if (status.every((s) => s === 1)) {
      return { standing: "clinched" };
    }

    if (status.every((s) => s === 0)) {
      return { standing: "out" };
    }

    /**
     * For each way that comes down to points, which orders give the goal,
     * written in the fewest of them: the groups whose order changes
     * nothing for this team left out first, then the rest minimized with
     * the orders no scores give left free.
     */
    const pairWeight = (a: number, b: number) => (a === i || b === i ? 1 : 1.5);
    const dnf = new Map<number, { pairs: [number, number][]; cubes: Cube[] }>();
    const used = new Map<number, [number, number]>();

    for (let way = 0; way < ways; way++) {
      if (status[way] !== 2) {
        continue;
      }

      const { pairs, groups, cells } = cellsAll[way]!;
      let mask = 0;

      pairs.forEach((_, p) => { mask |= 1 << p; });

      /** leaves out the orders in `bits` where the goal comes out the same without them */
      const leaveOut = (bits: number) => {
        const without = mask & ~bits;
        const seen = new Map<number, number>();

        for (const cell of cells) {
          const key = cell.order & without;
          const v = cell.got & bit ? 1 : 0;

          if ((seen.get(key) ?? v) !== v) {
            return;
          }

          seen.set(key, v);
        }

        mask = without;
      };

      // whole groups first, then single orders, other teams' before this one's
      groups.forEach(leaveOut);
      pairs.map((pair, p) => ({ p, mine: pair.includes(i) }))
        .sort((x, y) => Number(x.mine) - Number(y.mine))
        .forEach(({ p }) => { if (mask & (1 << p)) leaveOut(1 << p); });

      const kept = pairs.flatMap((_, p) => (mask & (1 << p) ? [p] : []));

      if (kept.length > 12) {
        return { standing: "open", status, cubes: null, pairs: [], value: new Int8Array(0) };
      }

      const value = new Int8Array(1 << kept.length).fill(-1);

      for (const cell of cells) {
        let m = 0;

        kept.forEach((p, q) => { m |= cell.order & (1 << p) ? 1 << q : 0; });
        value[m] = cell.got & bit ? 1 : 0;
      }

      const local = kept.map((p) => pairs[p]!);
      const cubes = minimize(value, kept.length, (q) => pairWeight(...local[q]!));

      dnf.set(way, { pairs: local, cubes });

      for (const cube of cubes) {
        local.forEach(([a, b], q) => {
          if (cube.fixed & (1 << q)) {
            used.set(pairKey(a, b), [a, b]);
          }
        });
      }
    }

    // the team's own orders first, so a cube names them before anybody else's
    const P = [...used.values()].sort((x, y) =>
      Number(y.includes(i)) - Number(x.includes(i)) || pairKey(...x) - pairKey(...y));

    if (G + P.length > 16) {
      return { standing: "open", status, cubes: null, pairs: [], value: new Int8Array(0) };
    }

    const V = G + P.length;
    const value = new Int8Array(1 << V);
    const at = new Map(P.map(([a, b], p) => [pairKey(a, b), p]));

    for (let way = 0; way < ways; way++) {
      const base = boundsFor(way);
      const local = dnf.get(way);
      // the way's bounds, then one more for each order, written over for each
      const bounds = new Float64Array(base.length + 3 * P.length);

      bounds.set(base);

      for (let sigma = 0; sigma < 1 << P.length; sigma++) {
        P.forEach(([a, b], p) => {
          const [x, y] = sigma & (1 << p) ? [a, b] : [b, a];
          const at = base.length + 3 * p;

          bounds[at] = x;
          bounds[at + 1] = y;
          bounds[at + 2] = basePf[x]! - basePf[y]! - HUNDREDTH;
        });

        const m = way | (sigma << G);

        if (!scoresFor(n, bounds)) {
          value[m] = -1;
        } else if (status[way] !== 2) {
          value[m] = status[way]!;
        } else {
          // the way's own orders, read off this one
          const says = (q: number) => {
            const [a, b] = local!.pairs[q]!;
            const p = at.get(pairKey(a, b))!;
            const aFirst = P[p]![0] === a;

            return (((sigma >> p) & 1) === 1) === aFirst;
          };

          value[m] = local!.cubes.some((cube) => local!.pairs.every((_, q) =>
            !(cube.fixed & (1 << q)) || says(q) === (((cube.value >> q) & 1) === 1))) ? 1 : 0;
        }
      }
    }

    const mine = gameOf[i]!;
    const cubes = minimize(value, V, (b) => b < G
      ? (b === mine ? 1 : 1.1)
      : P[b - G]!.includes(i) ? 1.3 : 1.8);

    return { standing: "open", status, cubes, pairs: P, value };
  };

  /**
   * Cubes as chains of conditions. A points order between two teams that
   * play each other is split by the game's result where the cube leaves
   * it open, since "ahead of the team you play" is "win, or lose by less
   * than your lead"; a chain then covered by another goes.
   */
  const chainsOf = (
    i: number, cubes: Cube[], pairs: [number, number][], value: Int8Array,
  ): Atom[][] => {
    const V = G + pairs.length;
    const full = (1 << V) - 1;
    const sameGame = pairs.map(([a, b]) => {
      const k = gameOf[a]!;

      return k >= 0 && k === gameOf[b] ? k : -1;
    });
    /** the winner of game k in a cube, where it names one */
    const winnerIn = (cube: Cube, k: number) => {
      const g = games[k]!;

      return firstWins(cube.value, k) ? g.a : g.b;
    };
    /**
     * Where a cube names a game and the order of its two teams on points,
     * whether that order is the one the result gives anyway (true), one
     * it cannot give (null), or a margin (false).
     */
    const follows = (cube: Cube, p: number): boolean | null => {
      const k = sameGame[p]!;
      const [a, b] = pairs[p]!;
      const w = winnerIn(cube, k);
      const l = w === a ? b : a;
      const winnerAhead = (((cube.value >> (G + p)) & 1) === 1) === (w === a);
      const lead = basePf[w]! - basePf[l]!;

      if (winnerAhead) {
        return lead >= 0 ? true : false;
      }

      return lead >= 0 ? null : false;
    };
    const split = (cube: Cube): Cube[] => {
      for (let p = 0; p < pairs.length; p++) {
        const k = sameGame[p]!;
        const bit = 1 << (G + p);

        if (k >= 0 && cube.fixed & bit && !(cube.fixed & (1 << k))) {
          return [
            ...split({ fixed: cube.fixed | (1 << k), value: cube.value | (1 << k) }),
            ...split({ fixed: cube.fixed | (1 << k), value: cube.value & ~(1 << k) }),
          ];
        }
      }

      return [cube];
    };
    /** the cube with every order its results give anyway named, for telling what covers what */
    const filled = (cube: Cube): Cube => {
      let { fixed, value: v } = cube;

      pairs.forEach(([a, b], p) => {
        const k = sameGame[p]!;
        const bit = 1 << (G + p);

        if (k >= 0 && fixed & (1 << k) && !(fixed & bit)) {
          const w = winnerIn(cube, k);
          const l = w === a ? b : a;

          if (basePf[w]! - basePf[l]! >= 0) {
            fixed |= bit;
            v = w === a ? v | bit : v & ~bit;
          }
        }
      });

      return { fixed, value: v };
    };
    /** the cube without the orders its results give anyway, as it is said */
    const bare = (cube: Cube): Cube => {
      let { fixed, value: v } = cube;

      pairs.forEach((_, p) => {
        const bit = 1 << (G + p);

        if (sameGame[p]! >= 0 && fixed & bit && fixed & (1 << sameGame[p]!) && follows(cube, p)) {
          fixed &= ~bit;
          v &= ~bit;
        }
      });

      return { fixed, value: v };
    };
    const useful = (cube: Cube) => {
      const free = full & ~cube.fixed;

      for (let s = free; ; s = (s - 1) & free) {
        if (value[cube.value | s] === 1) {
          return true;
        }

        if (!s) {
          return false;
        }
      }
    };
    const within = (x: Cube, y: Cube) => {
      const f = filled(x);
      const said = bare(y);

      return (f.fixed & said.fixed) === said.fixed && (f.value & said.fixed) === said.value;
    };
    let chains = cubes.flatMap(split).filter((cube) => useful(cube) &&
      pairs.every((_, p) => !(cube.fixed & (1 << (G + p))) || sameGame[p]! < 0 ||
        follows(cube, p) !== null)).map(bare);

    chains = chains.filter((x, k) => !chains.some((y, j) => j !== k &&
      within(x, y) && (!within(y, x) || j < k)));

    // and any the rest cover between them, the longest first
    const counts = new Uint16Array(full + 1);
    const each = (cube: Cube, see: (way: number) => void) => {
      const free = full & ~cube.fixed;

      for (let s = free; ; s = (s - 1) & free) {
        see(cube.value | s);

        if (!s) {
          break;
        }
      }
    };
    const size = (cube: Cube) => bitsIn(cube.fixed);

    chains.forEach((cube) => each(cube, (way) => { counts[way]!++; }));

    for (const cube of [...chains].sort((x, y) => size(y) - size(x))) {
      let needed = false;

      each(cube, (way) => { needed ||= value[way] === 1 && counts[way] === 1; });

      if (!needed) {
        each(cube, (way) => { counts[way]!--; });
        chains.splice(chains.indexOf(cube), 1);
      }
    }

    return chains.map((cube) => atomsOf(i, cube, pairs, sameGame));
  };

  /** a cube's conditions as atoms, its own game first */
  const atomsOf = (
    i: number, cube: Cube, pairs: [number, number][], sameGame: number[],
  ): Atom[] => {
    const results: Atom[] = [];
    const orders: Atom[] = [];
    const marginOf = new Map<number, Atom>();

    pairs.forEach(([a, b], p) => {
      const bit = 1 << (G + p);

      if (!(cube.fixed & bit)) {
        return;
      }

      const [first, second] = cube.value & bit ? [a, b] : [b, a];
      const k = sameGame[p]!;

      if (k >= 0 && cube.fixed & (1 << k)) {
        const g = games[k]!;
        const [w, l] = firstWins(cube.value, k) ? [g.a, g.b] : [g.b, g.a];
        const gap = Math.abs(basePf[l]! - basePf[w]!);

        marginOf.set(k, { kind: "margin", winner: nameOf(w), loser: nameOf(l), gap, more: first === w });
      } else {
        orders.push({ kind: "ahead", team: nameOf(first), of: nameOf(second), lead: basePf[first]! - basePf[second]! });
      }
    });

    games.forEach((g, k) => {
      if (!(cube.fixed & (1 << k))) {
        return;
      }

      const [w, l] = firstWins(cube.value, k) ? [g.a, g.b] : [g.b, g.a];

      results.push(marginOf.get(k) ?? {
        kind: "result", winner: nameOf(w), loser: nameOf(l), week: g.week,
        about: aboutOf(i, w, l),
      });
    });

    return sortAtoms(nameOf(i), [...results, ...orders]);
  };

  /** which side of somebody else's game the words name: the one nearer the team on wins, else the loser */
  const aboutOf = (i: number, w: number, l: number): "winner" | "loser" =>
    Math.abs(c.wonNow[w]! - c.wonNow[i]!) < Math.abs(c.wonNow[l]! - c.wonNow[i]!) ? "winner" : "loser";

  /**
   * The coarse way: the results that settle it, and "ahead on points"
   * where they leave it to points, each way read off `status` where the
   * points orders were tried (1 sure, 2 down to points), and off the best
   * and worst points where they were not.
   */
  const roughGoal = (i: number, bit: number, status?: Int8Array): Atom[][] => {
    const sure: number[] = [];
    const maybe: number[] = [];

    for (let way = 0; way < ways; way++) {
      if (status ? status[way] === 1 : worst[way * n + i]! & bit) {
        sure.push(way);
      } else if (status ? status[way] === 2 : best[way * n + i]! & bit) {
        maybe.push(way);
      }
    }

    const said = (cube: Cube): Atom[] => games.flatMap((g, k) => {
      if (!(cube.fixed & (1 << k))) {
        return [];
      }

      const [w, l] = firstWins(cube.value, k) ? [g.a, g.b] : [g.b, g.a];

      return [{
        kind: "result" as const, winner: nameOf(w), loser: nameOf(l), week: g.week,
        about: aboutOf(i, w, l),
      }];
    });

    return [
      ...scenariosOf(sure, G).map((cube) => sortAtoms(nameOf(i), said(cube))),
      ...scenariosOf(maybe, G, sure).map((cube) =>
        [...sortAtoms(nameOf(i), said(cube)), { kind: "points" as const }]),
    ];
  };

  const known = new Map<string, TeamPaths | null>();

  return (owner: string) => {
    const i = at.get(owner);

    if (i === undefined) {
      return null;
    }

    if (known.has(owner)) {
      return known.get(owner)!;
    }

    const open: GoalPaths[] = [];
    const settled: TeamPaths["settled"] = [];
    const ordered = GOAL_ORDER.flatMap((goal) => c.goals.filter(([g]) => g === goal));

    for (const [goal, bit] of ordered) {
      const worked = exact ? exactGoal(i, bit) : null;
      let chains: Atom[][];

      if (worked && worked.standing !== "open") {
        settled.push({ goal, standing: worked.standing });
        continue;
      }

      if (worked?.cubes) {
        chains = chainsOf(i, worked.cubes, worked.pairs, worked.value);
      } else if (worked) {
        chains = roughGoal(i, bit, worked.status);
      } else {
        const standing = c.standingOf(i, bit);

        if (standing !== "open") {
          settled.push({ goal, standing });
          continue;
        }

        chains = roughGoal(i, bit);
      }

      const tidy = tidied(owner, chains);

      open.push({ goal, ...tidy, games: gamesOf(owner, tidy.chains), exact: Boolean(worked?.cubes) });
    }

    const paths = { owner, open, settled };

    known.set(owner, paths);
    return paths;
  };

  /** the games a team's chains turn on, its own first, then in the order the chains name them */
  function gamesOf(owner: string, chains: Atom[][]): [string, string][] {
    const named = [owner];
    const see = (atom: Atom) => {
      if (atom.kind === "result" || atom.kind === "margin") {
        named.push(atom.winner, atom.loser);
      } else if (atom.kind === "ahead") {
        named.push(atom.team, atom.of);
      } else if (atom.kind === "either") {
        atom.options.forEach(see);
      }
    };

    chains.forEach((chain) => chain.forEach(see));

    const found: [string, string][] = [];

    for (const who of named) {
      const k = gameOf[at.get(who)!]!;
      const g = k >= 0 ? games[k] : undefined;

      if (g && g.week === 0 && !found.some(([a]) => a === nameOf(g.a))) {
        found.push([nameOf(g.a), nameOf(g.b)]);
      }
    }

    return found;
  }
}

/** a condition on the team's own game, which a chain says first */
const ownAtom = (team: string, atom: Atom) =>
  (atom.kind === "result" || atom.kind === "margin") && (atom.winner === team || atom.loser === team);

/**
 * A chain's conditions in the order they read best: the team's own
 * game, other results, then points, the closest race first.
 */
function sortAtoms(team: string, atoms: Atom[]): Atom[] {
  const rank = (atom: Atom) => ownAtom(team, atom) ? 0
    : atom.kind === "result" ? 1
    : atom.kind === "margin" ? 2
    : atom.kind === "ahead" && (atom.team === team || atom.of === team) ? 3
    : atom.kind === "ahead" ? 4
    : 5;
  const lead = (atom: Atom) => (atom.kind === "ahead" ? Math.abs(atom.lead) : 0);

  return atoms.map((atom, k) => ({ atom, k }))
    .sort((x, y) => rank(x.atom) - rank(y.atom) || lead(x.atom) - lead(y.atom) || x.k - y.k)
    .map(({ atom }) => atom);
}

/** what a chain asks of the points: the more it asks, the further down the list it goes */
function pointsAsked(chain: Atom[]): number {
  let asked = 0;

  for (const atom of chain) {
    if (atom.kind === "margin") {
      asked += atom.more ? atom.gap : -atom.gap;
    } else if (atom.kind === "ahead") {
      asked -= atom.lead;
    }
  }

  return asked;
}

/**
 * The rival a condition is about, where it is one another team's result
 * or the team's order with another on points: "Kaifeng loss" and "stay
 * ahead of Kaifeng" are both about Kaifeng.
 */
function rivalOf(team: string, atom: Atom): string | null {
  if (atom.kind === "result" && !ownAtom(team, atom)) {
    return atom.about === "winner" ? atom.winner : atom.loser;
  }

  if (atom.kind === "ahead") {
    return atom.team === team ? atom.of : atom.of === team ? atom.team : null;
  }

  return null;
}

/**
 * Two long chains that are the same but for one condition each, both
 * about the same rival, said as one: "Kaifeng loss or stay ahead of
 * Kaifeng" with the rest. Exactly the same ways, in half the lines;
 * repeated while any two still differ that way. Short chains stay apart,
 * "Win · Kaifeng loss" and "Win · Outscore Kaifeng by 3.02+" reading
 * more easily as two.
 */
function merged(team: string, chains: Atom[][]): Atom[][] {
  const keyOf = (atom: Atom) => JSON.stringify(atom);
  let list = chains.map((chain) => [...chain]);

  for (let again = true; again;) {
    again = false;

    for (let x = 0; x < list.length && !again; x++) {
      for (let y = x + 1; y < list.length && !again; y++) {
        const [one, two] = [list[x]!, list[y]!];

        if (one.length !== two.length || one.length < 3) {
          continue;
        }

        const twoKeys = two.map(keyOf);
        const onlyOne = one.filter((atom) => !twoKeys.includes(keyOf(atom)));
        const oneKeys = one.map(keyOf);
        const onlyTwo = two.filter((atom) => !oneKeys.includes(keyOf(atom)));
        const [a, b] = [onlyOne[0], onlyTwo[0]];

        if (onlyOne.length !== 1 || onlyTwo.length !== 1 || !a || !b || a.kind === b.kind) {
          continue;
        }

        const rival = rivalOf(team, a);

        if (rival === null || rival !== rivalOf(team, b)) {
          continue;
        }

        // the result first: "Kaifeng loss or stay ahead of Kaifeng"
        const options: [Atom, Atom] = a.kind === "result" ? [a, b] : [b, a];

        list[x] = [...one.filter((atom) => atom !== a), { kind: "either", options }];
        list.splice(y, 1);
        again = true;
      }
    }
  }

  return list;
}

/**
 * The chains in reading order, results alone first, then the shortest,
 * then the least points asked, with the team's own win lifted out where
 * every chain takes it.
 */
function tidied(team: string, found: Atom[][]): { chains: Atom[][]; win: boolean } {
  const chains = merged(team, found);
  const onPoints = (chain: Atom[]) =>
    chain.some((atom) => atom.kind !== "result") ? 1 : 0;
  const later = (chain: Atom[]) => (chain[0] && ownAtom(team, chain[0]) ? 0 : 1);
  const sorted = [...chains].sort((x, y) => onPoints(x) - onPoints(y) || x.length - y.length ||
    later(x) - later(y) || pointsAsked(x) - pointsAsked(y));
  const isWin = (atom: Atom) => atom.kind === "result" && atom.winner === team;
  const win = sorted.length > 1 && sorted.every((chain) => chain.some(isWin));

  return {
    chains: win ? sorted.map((chain) => chain.filter((atom) => !isWin(atom))) : sorted,
    win,
  };
}

const GOAL_SAYS: Record<Goal, [string, string]> = {
  playoffs: ["clinches a playoff spot", "is out of the playoffs"],
  division: ["clinches the division", "loses any chance at the division"],
  bye: ["clinches a bye", "loses any chance at a bye"],
};

/** one of a team's needs in words: "ann clinches a playoff spot with a loss and cy beating di" */
export function needsSays(team: string, need: Needs): string {
  const [yes, no] = GOAL_SAYS[need.goal];
  const what = need.brings === "clinched" ? yes : no;
  const others = need.with.map((x) => `${x.winner} beating ${x.loser}`);
  const own = `a ${need.result}`;
  const how = [own, ...others].join(" and ");

  return `${team} ${what} with ${how}${need.points ? " and enough points" : ""}`;
}

/** a piece of a condition in words: a team's name and a win stand out from the rest */
export interface Run {
  text: string;
  tone?: "team" | "win";
}

/** points to the hundredth, the way the league keeps them */
const hundredths = (points: number) => points.toFixed(2);
/** the least a margin has to be to beat a gap: a hundredth over it */
const beyond = (gap: number) => `${hundredths(gap + HUNDREDTH)}+`;

/**
 * One chain of conditions in words, a list of runs for each condition,
 * the way a league's scenarios screen says them: "Win by 12.31+",
 * "Kaifeng loss", "Outscore Kaifeng by 3.02+ this week". The team's own
 * leads to keep in total points go in one condition, closest first.
 */
export function chainSays(team: string, chain: Atom[], coming = 0): Run[][] {
  const name = (who: string): Run => ({ text: who, tone: "team" });
  const said: Run[][] = [];
  const keep: { of: string; lead: number }[] = [];
  let keepAt = -1;

  for (const atom of chain) {
    if (atom.kind === "ahead" && atom.team === team && atom.lead > 0) {
      keepAt = keepAt < 0 ? said.length : keepAt;
      keep.push(atom);
      continue;
    }

    said.push(atomSays(team, atom, coming, name));
  }

  if (keep.length) {
    const runs: Run[] = [{ text: "Stay ahead of " }];

    keep.forEach((k, at) => {
      if (at > 0) {
        runs.push({ text: at === keep.length - 1 ? " and " : ", " });
      }

      runs.push(name(k.of), { text: ` (lead: ${hundredths(k.lead)})` });
    });
    runs.push({ text: " in total points" });
    said.splice(keepAt, 0, runs);
  }

  return said;
}

function atomSays(team: string, atom: Atom, coming: number, name: (who: string) => Run): Run[] {
  switch (atom.kind) {
    case "result": {
      const week = atom.week > 0 ? [{ text: ` in week ${coming + atom.week}` }] : [];

      if (atom.winner === team) {
        return [{ text: "Win", tone: "win" }, ...week];
      }

      if (atom.loser === team) {
        return [{ text: "Lose" }, ...week];
      }

      return atom.about === "winner"
        ? [name(atom.winner), { text: " win" }, ...week]
        : [name(atom.loser), { text: " loss" }, ...week];
    }

    case "margin": {
      const by = atom.more ? beyond(atom.gap) : `less than ${hundredths(atom.gap)}`;

      if (atom.winner === team) {
        return [{ text: `Win by ${by}`, tone: "win" }];
      }

      if (atom.loser === team) {
        return [{ text: `Lose by ${by}` }];
      }

      return [name(atom.winner), { text: " beats " }, name(atom.loser), { text: ` by ${by}` }];
    }

    case "ahead": {
      if (atom.team === team) {
        // a lead to keep is said with the others, so this is a gap to close
        return [{ text: "Outscore " }, name(atom.of), { text: ` by ${beyond(-atom.lead)} this week` }];
      }

      return atom.lead > 0
        ? [name(atom.team), { text: " stays ahead of " }, name(atom.of),
          { text: ` in total points (lead: ${hundredths(atom.lead)})` }]
        : [name(atom.team), { text: " outscores " }, name(atom.of),
          { text: ` by ${beyond(-atom.lead)} this week` }];
    }

    case "points":
      return [{ text: "Win the tiebreak on total points" }];

    case "either": {
      const [first, second] = atom.options.map((option) => {
        // a lead to keep, said on its own here
        if (option.kind === "ahead" && option.team === team && option.lead > 0) {
          return [{ text: "Stay ahead of " }, name(option.of),
            { text: ` in total points (lead: ${hundredths(option.lead)})` }];
        }

        return atomSays(team, option, coming, name);
      }) as [Run[], Run[]];
      const [lead, ...rest] = second;
      const lower = lead && lead.tone !== "team"
        ? { ...lead, text: lead.text.charAt(0).toLowerCase() + lead.text.slice(1) }
        : lead;

      return [...first, { text: " or " }, ...(lower ? [lower] : []), ...rest];
    }
  }
}

/** a chain as plain text, for tests and the picture: "Win · Kaifeng loss" */
export function chainText(team: string, chain: Atom[], coming = 0): string {
  return chainSays(team, chain, coming).map((runs) => runs.map((r) => r.text).join("")).join(" · ");
}

/** what a goal's block is headed with */
export const GOAL_HEADS: Record<Goal, string> = {
  bye: "Clinches a first-round bye with",
  division: "Clinches the division with",
  playoffs: "Clinches a playoff spot with",
};

/**
 * What a team has settled, in a few words each, the biggest first. A bye
 * or a division says the spot as well, so the spot is left off; out of
 * the playoffs says the rest, so the rest is left off.
 */
export function settledSays(settled: TeamPaths["settled"]): { text: string; won: boolean }[] {
  const has = (goal: Goal, standing: "clinched" | "out") =>
    settled.some((s) => s.goal === goal && s.standing === standing);

  if (has("playoffs", "out")) {
    return [{ text: "Out of the playoffs", won: false }];
  }

  const won = [
    ...(has("bye", "clinched") ? ["Clinched a first-round bye"] : []),
    ...(has("division", "clinched") ? ["Clinched the division"] : []),
  ];
  const spot = has("playoffs", "clinched") && !won.length ? ["Clinched a playoff spot"] : [];
  const lost = [
    ...(has("division", "out") ? ["Can't win the division"] : []),
    ...(has("bye", "out") ? ["Can't get a bye"] : []),
  ];

  return [
    ...[...won, ...spot].map((text) => ({ text, won: true })),
    ...lost.map((text) => ({ text, won: false })),
  ];
}

/** a goal's paths as plain lines, the way the card reads: for tests */
export function pathsText(team: string, paths: GoalPaths, coming = 0): string[] {
  const lines = paths.chains.map((chain) => chainText(team, chain, coming));

  if (paths.win) {
    return ["Win · Plus any one of these:", ...lines];
  }

  return lines.length > 1 ? ["Any one of these:", ...lines] : lines;
}
