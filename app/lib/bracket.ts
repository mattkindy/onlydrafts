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
