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

/** one tiebreaker tried on the teams still level, and the ones it left on top */
export interface TieStep {
  by: Tiebreak | "coin";
  among: number[];
  kept: number[];
  /** a head-to-head among teams that have not played each other at all */
  unplayed?: true;
}

/**
 * How a place that more than one team was level for was settled: who
 * was level, who had to wait behind a team their own division ranked
 * higher, and each tiebreaker that moved anything, in order. A head-to-head
 * that left everybody level is listed too, since "nobody swept" is the
 * reason points decided it.
 */
export interface PlaceNote {
  /** the place, one being top, in the league or in `division` */
  place: number;
  /** the division ranked, where this is a place in one; null for the league */
  division: number | null;
  team: number;
  /** every team level on record for the place, those waiting included */
  level: number[];
  /** level teams left out because their division ranked one of the others higher */
  waiting: number[];
  /** for each team waiting, the one from its division it waits behind */
  behind: number[];
  steps: TieStep[];
}

export interface Seeding {
  /** the teams that made it, the top seed first */
  seeds: number[];
  /** each division's winner, where division winners get in */
  winners: number[];
  /** every team, best first, the way the league's rules rank them */
  order: number[];
  /** how each tied place was settled, where asked for */
  notes?: PlaceNote[];
}

export function seedTable(
  table: TableNumbers, rules: SeedRules, playoffTeams: number, next: () => number,
  explain = false,
): Seeding {
  const notes: PlaceNote[] = [];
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
  const firstOf = (
    group: number[], chain: Tiebreak[], layer = 0, steps?: TieStep[],
  ): number => {
    if (group.length === 1) {
      return group[0]!;
    }

    if (layer >= chain.length) {
      const pick = group[Math.floor(next() * group.length)]!;

      steps?.push({ by: "coin", among: group, kept: [pick] });

      return pick;
    }

    const by = chain[layer]!;
    const keys = group.map((i) => keyOf(by, i, group));
    const best = Math.max(...keys);
    const top = group.filter((_, k) => keys[k] === best);

    if (steps && (top.length < group.length || by === "h2h" || by === "sweep")) {
      const met = group.some((i) => group.some((j) => j !== i && pairGames[i * n + j]! > 0));

      steps.push({ by, among: group, kept: top, ...(by === "h2h" || by === "sweep") && !met ? { unplayed: true as const } : {} });
    }

    return firstOf(top, chain, top.length < group.length ? 0 : layer + 1, steps);
  };

  // each team's place in its own division, -1 where it has none
  const inDivision = new Array<number>(n).fill(-1);

  /**
   * Teams ranked a place at a time: the best record left, its ties broken
   * by `chain`. With `bestOfDivision`, only each division's best of the
   * tied teams takes part.
   */
  const rankOut = (
    teams: number[], chain: Tiebreak[], bestOfDivision = false,
    where: { division: number | null; offset: number } = { division: null, offset: 0 },
  ): number[] => {
    const left = [...teams];
    const out: number[] = [];

    while (left.length) {
      let top = -Infinity;

      for (const i of left) {
        top = Math.max(top, primary[i]!);
      }

      const level = left.filter((i) => primary[i] === top);
      let tied = level;

      if (bestOfDivision) {
        tied = tied.filter((i) => inDivision[i]! < 0 || !tied.some((j) =>
          division[j] === division[i] && inDivision[j]! < inDivision[i]!));
      }

      const steps: TieStep[] | undefined = explain && level.length > 1 ? [] : undefined;
      const pick = firstOf(tied, chain, 0, steps);

      if (steps) {
        const waiting = level.filter((i) => !tied.includes(i));

        notes.push({
          place: where.offset + out.length + 1, division: where.division, team: pick,
          level, waiting, steps,
          behind: waiting.map((i) => tied.find((j) => division[j] === division[i])!),
        });
      }

      out.push(pick);
      left.splice(left.indexOf(pick), 1);
    }

    return out;
  };

  const everyone = Array.from({ length: n }, (_, i) => i);

  const told = explain ? { notes } : {};

  if (!byDivision) {
    const order = rankOut(everyone, rules.ties);

    return { seeds: order.slice(0, playoffTeams), winners: [], order, ...told };
  }

  const winners = divisionIds.map((d) => {
    const ranked = rankOut(
      everyone.filter((i) => division[i] === d), rules.ties, false, { division: d, offset: 0 });

    ranked.forEach((i, place) => { inDivision[i] = place; });

    return ranked[0]!;
  });
  const wildChain = rules.wildTies ?? rules.ties;
  const seededWinners = rankOut(winners, wildChain);
  const rest = rankOut(
    everyone.filter((i) => !winners.includes(i)), wildChain, true,
    { division: null, offset: winners.length });
  const wild = rest.slice(0, Math.max(0, playoffTeams - winners.length));

  return {
    seeds: [...seededWinners, ...wild],
    winners,
    order: [...seededWinners, ...rest],
    ...told,
  };
}

const ordinal = (n: number) => {
  const tens = n % 100;
  const end = tens >= 11 && tens <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";

  return n + end;
};

const listOf = (names: string[]) => names.length < 2
  ? names.join("")
  : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

const STEP_SAYS: Record<Tiebreak, string> = {
  h2h: "head-to-head",
  sweep: "head-to-head",
  pf: "points for",
  paMost: "most points against",
  paFewest: "fewest points against",
  allplay: "all-play",
  division: "division record",
  wins: "record",
};

/**
 * A tied place in words, the way a league's own standings page explains
 * it: "6th: ann, by a 3-team head-to-head sweep over bo and cy".
 */
export function placeSays(
  note: PlaceNote, nameOf: (team: number) => string, divisionName?: (id: number) => string,
): string {
  const others = note.level.filter((i) => i !== note.team && !note.waiting.includes(i));
  // a tiebreaker that left everybody level says why the next one decided
  const aside: string[] = [];
  const how: string[] = [];

  for (const { by, among, kept, unplayed } of note.steps) {
    // how many were level only matters to a head-to-head
    const size = among.length > 2 && (by === "h2h" || by === "sweep") ? `${among.length}-team ` : "";

    if (by === "coin") {
      how.push("a coin flip");
    } else if (unplayed) {
      aside.push(among.length > 2 ? "no games among them" : "no game between them");
    } else if (kept.length === among.length) {
      aside.push(by === "sweep" && among.length > 2
        ? `no ${size}head-to-head sweep`
        : `${STEP_SAYS[by]} level`);
    } else {
      const said = by === "sweep" && among.length > 2
        ? kept.length === 1 ? `a ${size}head-to-head sweep` : `${size}head-to-head, one lost to all`
        : `${size}${STEP_SAYS[by]}`;

      how.push(kept.length > 1 ? `${said}, leaving ${listOf(kept.map(nameOf))}` : said);
    }
  }

  const where = note.division !== null && divisionName
    ? ` in ${divisionName(note.division)}`
    : "";
  const ahead = others.length ? ` over ${listOf(others.map(nameOf))}` : "";
  const waits = note.waiting
    .map((i, k) => `. ${nameOf(i)} waits behind ${nameOf(note.behind[k]!)}, ranked above it in their division`)
    .join("");

  return `${ordinal(note.place)}${where}: ${nameOf(note.team)}${ahead}, by ` +
    `${how.length ? how.join(", then ") : "record"}` +
    `${aside.length ? ` (${aside.join("; ")})` : ""}${waits}`;
}

/** what a tiebreaker settled */
export type TieDecider = Tiebreak | "coin" | "division rank";

/** a team whose place in or out of the playoffs a tie settled */
export interface TieFate {
  team: number;
  /** whether it got in on the tie, rather than missing on it */
  won: boolean;
  /** a team level with it on record that went the other way */
  against: number;
  /** the tiebreaker that put one of the two in and the other out */
  by: TieDecider | null;
}

/**
 * The ties in one finished table that decided who made the playoffs:
 * each team level on record with a team on the other side of the line.
 * A division winner in on its title is not in on a tie with a team from
 * another division, since it was in whatever that team's record; with a
 * team from its own division it is, the tie having given it the title.
 * Needs the seeding made with notes.
 */
export function tiesAtTheLine(
  placed: Seeding, primary: ArrayLike<number>, division: (number | null)[],
): TieFate[] {
  const n = primary.length;
  const inIt = new Uint8Array(n);
  const winner = new Uint8Array(n);
  const fates: TieFate[] = [];

  placed.seeds.forEach((i) => { inIt[i] = 1; });
  placed.winners.forEach((i) => { winner[i] = 1; });

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (j === i || primary[j] !== primary[i] || inIt[j] === inIt[i]) {
        continue;
      }

      const above = inIt[i] ? i : j;
      const below = inIt[i] ? j : i;

      if (winner[above] && division[above] !== division[below]) {
        continue;
      }

      fates.push({ team: i, won: Boolean(inIt[i]), against: j, by: decidedBy(placed.notes ?? [], i, j) });
      break;
    }
  }

  return fates;
}

/** the tiebreaker that first put one of two level teams ahead of the other */
function decidedBy(notes: PlaceNote[], i: number, j: number): TieDecider | null {
  for (const note of notes) {
    if (!note.level.includes(i) || !note.level.includes(j)) {
      continue;
    }

    if (note.team !== i && note.team !== j) {
      // a third team took this place, and the two are level for the next
      continue;
    }

    for (const step of note.steps) {
      if (step.among.includes(i) && step.among.includes(j)
        && step.kept.includes(i) !== step.kept.includes(j)) {
        return step.by;
      }
    }

    if (note.waiting.includes(i) || note.waiting.includes(j)) {
      return "division rank";
    }
  }

  return null;
}

/** a tiebreaker as a few words */
export const deciderSays = (by: TieDecider) =>
  by === "coin" ? "a coin flip" : by === "division rank" ? "division standing" : STEP_SAYS[by];
