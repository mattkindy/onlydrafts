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

import { scenariosOf, type Cube } from "./scenarios.ts";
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

export interface Clinching {
  teams: TeamClinch[];
  /**
   * A team's scenarios, worked out when asked for since a team with many
   * ways in can take a while; null where its spot is settled.
   */
  scenariosFor?: (owner: string) => Scenarios | null;
  /** false where too many games are left to try them all, and nothing is said */
  worked: boolean;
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

  return { teams, worked: true, scenariosFor };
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
