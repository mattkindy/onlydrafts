/**
 * The bracket's words and its first round, which the bracket on the
 * stats tab and its picture for the league chat both read, so the two
 * always name the same rounds and list the same games.
 */

import { pct } from "./pctPair.ts";
import { bracketSlots, type BracketGame, type PlayoffOdds } from "./seasonStats.ts";

/** a share as a cell, with nothing written where it never happens */
export const shareCell = (share: number | undefined) =>
  share === undefined ? "" : share < 0.0005 ? "–" : pct(share);

/**
 * The teams with any chance at the playoffs, the likeliest champion
 * first, and the ones out in every season played out.
 */
export function bracketField(odds: PlayoffOdds[]): { inIt: PlayoffOdds[]; out: string[] } {
  return {
    inIt: odds.filter((o) => o.playoffs >= 0.0005)
      .sort((a, b) => (b.champion ?? 0) - (a.champion ?? 0) || b.playoffs - a.playoffs),
    out: odds.filter((o) => o.playoffs < 0.0005).map((o) => o.owner),
  };
}

/**
 * The seeds the bracket starts from before the regular season is over:
 * each seed to the team likeliest to hold it across the seasons played
 * out, the surest first.
 *
 * Today's table leaves out the week still being played, so in the last
 * week it put a team that had all but locked up a bye into a wild card
 * game, under odds that gave it the bye in every season. Seeded this way
 * the bracket and the odds beside it tell the same story. A team on no
 * seed in any season is left out, and a tie goes to the better seed and
 * then to the team higher in `order`, today's table.
 */
export function likeliestSeeds(
  odds: PlayoffOdds[], playoffTeams: number, order: string[] = [],
): string[] {
  const rank = (owner: string) => {
    const at = order.indexOf(owner);

    return at < 0 ? order.length : at;
  };
  const claims = odds.flatMap((o) => (o.seeds ?? []).slice(0, playoffTeams)
    .map((share, k) => ({ owner: o.owner, seed: k, share })))
    .filter((c) => c.share > 0)
    .sort((a, b) => b.share - a.share || a.seed - b.seed ||
      rank(a.owner) - rank(b.owner));
  const seeds: (string | undefined)[] = new Array(playoffTeams).fill(undefined);
  const placed = new Set<string>();

  for (const claim of claims) {
    if (seeds[claim.seed] === undefined && !placed.has(claim.owner)) {
      seeds[claim.seed] = claim.owner;
      placed.add(claim.owner);
    }
  }

  // a seed nobody was likeliest for is left empty, so the list stops there
  const gap = seeds.indexOf(undefined);

  return (gap < 0 ? seeds : seeds.slice(0, gap)) as string[];
}

/**
 * What a round is called, counted back from the final, since a league
 * calls its last game the final whether its bracket has two rounds or
 * four. The round a short field's top seeds sit out is the wild card
 * round, which is what most leagues call it.
 */
export function roundName(round: number, rounds: number, byes: boolean): string {
  const fromEnd = rounds - round;

  if (fromEnd === 1) {
    return "final";
  }

  if (fromEnd === 2) {
    return "semifinal";
  }

  if (round === 0 && byes) {
    return "wild card";
  }

  return fromEnd === 3 ? "quarterfinal" : `round ${round + 1}`;
}

/** the seed a team lands on most often, and how often */
export function usualSeed(seeds: number[] | undefined): { seed: number; share: number } | null {
  if (!seeds?.length) {
    return null;
  }

  const best = seeds.reduce((top, share, k) => share > seeds[top]! ? k : top, 0);

  return seeds[best]! > 0 ? { seed: best + 1, share: seeds[best]! } : null;
}

/** the likeliest games of a round worth a line, so a long tail is not a list */
export const SHOWN_GAMES = 3;
export const GAME_FLOOR = 0.05;

export const likelyGames = (round: BracketGame[]): BracketGame[] =>
  round.filter((g) => g.share >= GAME_FLOOR).slice(0, SHOWN_GAMES);

export interface Seeded {
  seed: number;
  owner: string;
}

/** one first-round slot: two seeds that meet, or a top seed with nobody to play */
export interface FirstGame {
  high: Seeded;
  /** null where the high seed sits the round out */
  low: Seeded | null;
}

/**
 * The first round as these seeds fill the bracket, the way the seasons
 * played out fill it: the seeds down the bracket so neighbours meet, a
 * seed past the teams that made it being a bye for whoever it was drawn
 * against. On a fixed bracket the games stay in bracket order, so each
 * pair of them feeds one game of the next round; reseeded, they go by
 * the higher seed, since the next round is drawn again anyway.
 */
export function firstRound(
  seeds: string[], rounds: number, reseed: boolean,
): FirstGame[] {
  if (rounds < 1 || !seeds.length) {
    return [];
  }

  const slots = bracketSlots(2 ** rounds);
  const at = (seed: number): Seeded | null =>
    seed <= seeds.length ? { seed, owner: seeds[seed - 1]! } : null;
  const games: FirstGame[] = [];

  for (let k = 0; k < slots.length; k += 2) {
    const [x, y] = [slots[k]!, slots[k + 1]!].sort((a, b) => a - b);
    const high = at(x!);

    if (high) {
      games.push({ high, low: at(y!) });
    }
  }

  return reseed ? games.sort((a, b) => a.high.seed - b.high.seed) : games;
}

/**
 * One game of the bracket played forward from its seeds, each game
 * going to its favourite: who meets, how often that exact game comes up
 * in the seasons played out, and who goes on.
 */
export interface AheadGame {
  /** the round, the first round 0 */
  round: number;
  high: Seeded;
  /** null where the high seed sits the round out */
  low: Seeded | null;
  /**
   * How often the higher seed wins this game when it comes up, or null
   * where the seasons played out never had these two meet.
   */
  highWins: number | null;
  /** how often these two meet in this round, across every season played out */
  share: number;
  /** the favourite, who goes on: the higher seed where nothing says otherwise */
  winner: Seeded;
  /**
   * The games that sent the two here, none in the first round: in bracket
   * order on a fixed bracket, and reseeded, the game with the better seed
   * in it first.
   */
  from: AheadGame[];
}

/** how often two teams meet in a round, and how often the first wins when they do */
export function meeting(
  games: BracketGame[][], round: number, x: string, y: string,
): { share: number; xWins: number | null } {
  const same = (g: BracketGame) => (g.a === x && g.b === y) || (g.a === y && g.b === x);
  const here = games[round]?.find(same);
  // a pairing the seasons never had in this round can still have met in
  // another, and the two are the same two teams whichever week it is
  const met = here ?? games.flat().find(same);

  return {
    share: here?.share ?? 0,
    xWins: met ? (met.a === x ? met.aWins : 1 - met.aWins) : null,
  };
}

/**
 * The bracket as its seeds fill it, played forward with every
 * favourite winning, down to a champion. Reseeded, the best seed left
 * plays the worst each round; on a fixed bracket each two games' winners
 * meet. It is one path through the bracket, the likeliest game by game,
 * and the page says so: the odds of each team across every season are
 * beside it. Returns the final, its games before it hanging off `from`,
 * or null where the seeds do not fill a bracket.
 */
export function bracketAhead(
  seeds: string[], games: BracketGame[][], rounds: number, reseed: boolean,
): AheadGame | null {
  const play = (round: number, x: Seeded, y: Seeded | null, from: AheadGame[]): AheadGame => {
    if (!y) {
      return { round, high: x, low: null, highWins: null, share: 0, winner: x, from };
    }

    const [high, low] = x.seed < y.seed ? [x, y] : [y, x];
    const { share, xWins } = meeting(games, round, high.owner, low.owner);

    return {
      round, high, low, highWins: xWins, share,
      winner: xWins === null || xWins >= 0.5 ? high : low,
      from,
    };
  };

  let left = firstRound(seeds, rounds, reseed).map((g) => play(0, g.high, g.low, []));

  for (let round = 1; left.length > 1; round++) {
    if (left.length % 2) {
      return null;
    }

    const n = left.length;
    const order = reseed ? [...left].sort((a, b) => a.winner.seed - b.winner.seed) : left;
    const pairs = Array.from({ length: n / 2 }, (_, k) => reseed
      ? [order[k]!, order[n - 1 - k]!]
      : [order[2 * k]!, order[2 * k + 1]!]);

    // reseeded, the game holding the better seed goes first, so the top
    // seed's side of the bracket is drawn first whoever came through it
    left = pairs.map(([p, q]) => play(round, p!.winner, q!.winner,
      reseed ? [p!, q!].sort((x, y) => x.high.seed - y.high.seed) : [p!, q!]));
  }

  return left[0] ?? null;
}

/** a game where the bracket draws it: its columns, and where the games feeding it sit */
export interface PlacedGame {
  game: AheadGame;
  /** the first column it covers, from 0 */
  col: number;
  /** how many columns it covers */
  span: number;
  /** the games feeding it that are drawn, each by its middle as a share of this one's width */
  feeds: { at: number; game: AheadGame }[];
}

/**
 * The bracket laid out top to bottom, the first round at the top: a
 * game in the first round takes a column, a later game sits over the
 * columns of the games that fed it, and a team sitting the round out
 * takes none, since a bye is not a game to draw. Six teams with two byes
 * come out two columns wide, each wild card game straight over the
 * semifinal it feeds.
 */
export function placeBracket(final: AheadGame): { width: number; rows: PlacedGame[][] } {
  const widths = new Map<AheadGame, number>();
  const widthOf = (g: AheadGame): number => {
    const known = widths.get(g);

    if (known !== undefined) {
      return known;
    }

    const w = g.from.length
      ? Math.max(1, g.from.reduce((sum, c) => sum + widthOf(c), 0))
      : g.low ? 1 : 0;

    widths.set(g, w);

    return w;
  };
  const rows: PlacedGame[][] = Array.from({ length: final.round + 1 }, () => []);
  const place = (g: AheadGame, col: number) => {
    const span = widthOf(g);

    if (!span) {
      return;
    }

    const feeds: PlacedGame["feeds"] = [];
    let at = col;

    for (const c of g.from) {
      const w = widthOf(c);

      if (w) {
        place(c, at);
        feeds.push({ at: (at - col + w / 2) / span, game: c });
      }

      at += w;
    }

    rows[g.round]!.push({ game: g, col, span, feeds });
  };

  place(final, 0);

  return { width: widthOf(final), rows };
}

/**
 * How often a game comes up, said so it reads on its own, in whole
 * percents so it fits beside the round's name on a phone. It never says
 * 100% for a game that sometimes does not happen, nor 0% for one that does.
 */
export function comesUp(share: number): string {
  if (share >= 0.9995) {
    return "every season";
  }

  if (share < 0.005) {
    return share < 0.0005 ? "almost never" : "<1% of seasons";
  }

  return `${Math.min(99, Math.round(100 * share))}% of seasons`;
}

/** a round's name short enough to share a card's top line with how often the game comes up */
export const shortRound = (name: string) =>
  name.replace("quarterfinal", "quarters").replace("semifinal", "semis");
