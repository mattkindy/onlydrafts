/**
 * The sleeper claim in the words a reader would use.
 *
 * The board ships the model's own terms, which are what the columns of
 * a ridge fit are called. Nobody drafting on a phone wants to read
 * "points a game so far", so each term gets a short phrase here and the
 * waiver list and the player card both say the same thing.
 */

import type { Sleeper, SleeperReason } from "./scoring.ts";

const PHRASES: Record<string, string> = {
  "work share": "work share",
  "leverage lift": "high-value touches",
  "trend": "trend",
  "points a game so far": "scoring so far",
  "games played": "games played",
  "pick spread": "drafters disagreed on him",
  "in-season level": "his level so far",
  "role level": "his role",
  "the benching chance": "the starter may be benched",
  "the backup's draft capital": "his team drafted him high",
  "his snaps over three weeks": "his snaps are rising",
  "the starter against his price": "the starter is scoring below his draft spot",
};

/** how many reasons a row has room for on a phone */
export const REASONS_SHOWN = 2;

/**
 * The terms holding the score up. A term dragging it down is not a
 * reason to add him, so a list of two of those beside a claim of plus
 * two points would read as an argument against itself.
 */
export function reasonsFor(
  said: Sleeper, most = REASONS_SHOWN,
): SleeperReason[] {
  return said.reasons.filter((one) => one.points > 0).slice(0, most);
}

/** the terms as a phrase, or nothing when none of them are helping */
export function reasonWords(said: Sleeper, most = REASONS_SHOWN): string {
  return reasonsFor(said, most)
    .map((one) => PHRASES[one.term] ?? one.term)
    .join(", ");
}

/**
 * The claim itself, as "+2.1 a game vs his draft spot": what he should
 * score against what a player taken where he went usually scores.
 */
export function claimWords(said: Sleeper): string {
  const sign = said.score > 0 ? "+" : "";

  return `${sign}${said.score.toFixed(1)} per game vs his draft spot`;
}

/**
 * Under this the job is not close enough to say anything about, and a
 * card cluttered with a one in twenty chance for every backup in the
 * league is a card nobody reads.
 */
const WORTH_SAYING = 0.2;

/**
 * The other claim, as "14.2 per game, about a 35% chance he gets the job".
 * Nothing comes back when the board has no contingent parts for him or
 * when the job is too far off to be worth the room.
 */
export function roleWords(said: Sleeper): string {
  const would = said.wouldAverage;
  const chance = said.roleChance;

  if (would == null || chance == null || chance < WORTH_SAYING) {
    return "";
  }

  return `${would.toFixed(1)} per game, about a ` +
    `${Math.round(chance * 100)}% chance he gets the job`;
}
