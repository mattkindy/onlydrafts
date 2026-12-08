/**
 * Who finishes where when records are level: the table ranked the
 * league's way, the division winners picked out, and the playoff seeds.
 *
 * One function does it for the season played out and for the table as
 * it stands today, so the stats tab's "4th" and the simulation's seeds
 * are worked out the same way.
 *
 * Ties are broken a place at a time, the way the NFL breaks them. Of the
 * teams level on record, the tiebreakers are tried in order until one
 * team comes out on top. A tiebreaker that drops some of the tied teams
 * without settling the place sends the rest back to the first tiebreaker
 * on their own, so two teams left over from a three-way tie are settled
 * by their games with each other rather than by whatever came next in the
 * list. Once a team is placed, the rest start over for the next place.
 *
 * Where division winners get in, each division is ranked on its own by
 * the league's tiebreakers, so a division title is decided by the teams
 * in that division alone. The winners are seeded and the wild cards
 * picked by the wild card tiebreakers, or the same list where the league
 * has none, and of the teams tied for a wild card only each division's
 * best takes part, so nobody passes a team his own division put ahead.
 */

import type { PlayoffRules, Tiebreak } from "./playoffRules.ts";

export type SeedRules = Pick<PlayoffRules, "seedBy" | "ties" | "divisions" | "wildTies">;

/** the table as numbers, each team by its index; pair arrays are n by n, row against column */
export interface TableNumbers {
  /** what the table is ranked by: wins, wins and medians, all-play share or points */
  primary: ArrayLike<number>;
  wins: ArrayLike<number>;
  pf: ArrayLike<number>;
  pa: ArrayLike<number>;
  allWon: ArrayLike<number>;
  allGames: ArrayLike<number>;
  /** games row won against column, a tie a half */
  pairWon: ArrayLike<number>;
  pairGames: ArrayLike<number>;
  /** each team's division, null where it has none */
  division: (number | null)[];
}

export interface Seeding {
  /** the teams that made it, the top seed first */
  seeds: number[];
  /** each division's winner, where division winners get in */
  winners: number[];
  /** every team, best first, the way the league's rules rank them */
  order: number[];
}

export function seedTable(
  table: TableNumbers, rules: SeedRules, playoffTeams: number, next: () => number,
): Seeding {
  const { primary, wins, pf, pa, allWon, allGames, pairWon, pairGames, division } = table;
  const n = primary.length;
  const divisionIds = rules.divisions
    ? [...new Set(division.filter((d): d is number => d !== null))]
    : [];
  const byDivision = divisionIds.length > 1;

  /** a team's share of its games against these others, half where it has none */
  const shareAgainst = (i: number, others: (j: number) => boolean) => {
    let won = 0;
    let games = 0;

    for (let j = 0; j < n; j++) {
      if (j !== i && others(j)) {
        won += pairWon[i * n + j]!;
        games += pairGames[i * n + j]!;
      }
    }

    return games ? won / games : 0.5;
  };

  /**
   * Head-to-head the NFL's way for a wild card: two teams by their games
   * with each other, and three or more only where one has beaten each of
   * the others, which puts it first, or lost to each, which puts it last.
   */
  const sweepOf = (i: number, group: number[]): number => {
    if (group.length === 2) {
      return shareAgainst(i, (j) => group.includes(j));
    }

    let beatAll = true;
    let lostAll = true;

    for (const j of group) {
      if (j === i) {
        continue;
      }

      const games = pairGames[i * n + j]!;
      const won = pairWon[i * n + j]!;

      if (!games) {
        return 0;
      }

      beatAll &&= won === games;
      lostAll &&= won === 0;
    }

    return beatAll ? 1 : lostAll ? -1 : 0;
  };

  const keyOf = (tie: Tiebreak, i: number, group: number[]): number => {
    switch (tie) {
      case "h2h": return shareAgainst(i, (j) => group.includes(j));
      case "sweep": return sweepOf(i, group);
      case "division": return division[i] === null ? 0.5
        : shareAgainst(i, (j) => division[j] === division[i]);
      case "pf": return pf[i]!;
      case "paMost": return pa[i]!;
      case "paFewest": return -pa[i]!;
      case "allplay": return allGames[i] ? allWon[i]! / allGames[i]! : 0;
      case "wins": return wins[i]!;
    }
  };

  /**
   * The one team a tie puts first. A tiebreaker that drops some of the
   * tied teams sends the rest back to the top of the list; one that
   * leaves them all level passes them to the next. A tie through every
   * tiebreaker is a coin flip.
   */
  const firstOf = (group: number[], chain: Tiebreak[], layer = 0): number => {
    if (group.length === 1) {
      return group[0]!;
    }

    if (layer >= chain.length) {
      return group[Math.floor(next() * group.length)]!;
    }

    const keys = group.map((i) => keyOf(chain[layer]!, i, group));
    const best = Math.max(...keys);
    const top = group.filter((_, k) => keys[k] === best);

    return firstOf(top, chain, top.length < group.length ? 0 : layer + 1);
  };

  // each team's place in its own division, -1 where it has none
  const inDivision = new Array<number>(n).fill(-1);

  /**
   * Teams ranked a place at a time: the best record left, its ties broken
   * by `chain`. With `bestOfDivision`, only each division's best of the
   * tied teams takes part.
   */
  const rankOut = (teams: number[], chain: Tiebreak[], bestOfDivision = false): number[] => {
    const left = [...teams];
    const out: number[] = [];

    while (left.length) {
      let top = -Infinity;

      for (const i of left) {
        top = Math.max(top, primary[i]!);
      }

      let tied = left.filter((i) => primary[i] === top);

      if (bestOfDivision) {
        tied = tied.filter((i) => inDivision[i]! < 0 || !tied.some((j) =>
          division[j] === division[i] && inDivision[j]! < inDivision[i]!));
      }

      const pick = firstOf(tied, chain);

      out.push(pick);
      left.splice(left.indexOf(pick), 1);
    }

    return out;
  };

  const everyone = Array.from({ length: n }, (_, i) => i);

  if (!byDivision) {
    const order = rankOut(everyone, rules.ties);

    return { seeds: order.slice(0, playoffTeams), winners: [], order };
  }

  const winners = divisionIds.map((d) => {
    const ranked = rankOut(everyone.filter((i) => division[i] === d), rules.ties);

    ranked.forEach((i, place) => { inDivision[i] = place; });

    return ranked[0]!;
  });
  const wildChain = rules.wildTies ?? rules.ties;
  const seededWinners = rankOut(winners, wildChain);
  const rest = rankOut(everyone.filter((i) => !winners.includes(i)), wildChain, true);
  const wild = rest.slice(0, Math.max(0, playoffTeams - winners.length));

  return {
    seeds: [...seededWinners, ...wild],
    winners,
    order: [...seededWinners, ...rest],
  };
}
