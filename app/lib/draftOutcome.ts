/**
 * How each team's draft has turned out so far: the points its picks have
 * scored this season, against what players drafted around the same spot
 * scored. The draft grades price a roster on today's projections; this is
 * the other half, what actually happened.
 *
 * "Around the same spot" is the market's: the players at his position
 * whose average draft position was nearest the pick, whoever took them
 * in this league. A second-round back is measured against the backs that
 * go in the second round, so a team is not praised for having picked
 * early, and a quarterback, who scores more than anyone, is measured
 * against quarterbacks.
 *
 * A pick's points are everything he scored this season, on whichever
 * roster, in this league's scoring, since the question is whether the
 * pick was a good one. Kickers and defences are left out: the board keeps
 * no weekly lines for a defence, and the market prices so few kickers
 * that a kicker would be measured against late-round backs and receivers.
 */

import { payFor, type Pays, type Player } from "./scoring.ts";

/** how many players at his position, drafted nearest the pick, it is measured against */
export const SAME_SPOT = 4;

/** what a player has scored this season, from the weekly lines the board keeps */
export function seasonPoints(p: Player, pays: Pays): number {
  return (p.weeks ?? [])
    .filter((w) => w.played)
    .reduce((sum, w) => sum + payFor(w.played!, pays), 0);
}

/** the positions whose picks count */
const COUNTED = new Set(["QB", "RB", "WR", "TE"]);

/** whether a pick counts: a kicker or a defence does not */
export const counted = (p: Player) => COUNTED.has(p.position);

/**
 * What the players at a pick's position drafted nearest to it scored this
 * season: the average of the SAME_SPOT nearest by draft position, the
 * player himself left out so a pick is not measured against itself.
 */
export function parAt(
  players: Player[], pays: Pays,
): (at: number, p: Player) => number {
  const market = players
    .filter((p) => p.adp != null && counted(p))
    .map((p) => ({ key: p.key, position: p.position, adp: p.adp!, points: seasonPoints(p, pays) }));

  return (at, p) => {
    const pool = market
      .filter((m) => m.position === p.position && m.key !== p.key)
      .sort((a, b) => Math.abs(a.adp - at) - Math.abs(b.adp - at) || a.key.localeCompare(b.key))
      .slice(0, SAME_SPOT);

    return pool.length ? pool.reduce((sum, m) => sum + m.points, 0) / pool.length : 0;
  };
}

/** a position as the players at it are called, for a sentence */
export const playersAt = (position: string): string =>
  ({ QB: "quarterbacks", RB: "running backs", WR: "receivers", TE: "tight ends" })[position] ??
    "players";

export interface PickOutcome {
  at: number;
  p: Player;
  kept: boolean;
  /** what he has scored this season */
  scored: number;
  /** what the players at his position drafted nearest the pick scored */
  par: number;
}

export interface TeamOutcome {
  owner: string;
  picks: PickOutcome[];
  scored: number;
  par: number;
  /** scored less par: points over what picks at the same spots scored */
  over: number;
  /** the pick furthest over its spot, and furthest under */
  best: PickOutcome | null;
  worst: PickOutcome | null;
  /** picks left out of the sums, the kickers and defences */
  skipped: number;
}

/** every team's draft against the spots it picked at, the most over first */
export function draftOutcomes(
  teams: { owner: string; took: { at: number; p: Player; kept: boolean }[] }[],
  players: Player[],
  pays: Pays,
): TeamOutcome[] {
  const par = parAt(players, pays);

  return teams.map((team) => {
    const picks = team.took
      .filter((t) => counted(t.p))
      .map((t) => ({ ...t, scored: seasonPoints(t.p, pays), par: par(t.at, t.p) }))
      .sort((a, b) => a.at - b.at);
    const scored = picks.reduce((sum, t) => sum + t.scored, 0);
    const parSum = picks.reduce((sum, t) => sum + t.par, 0);
    const byEdge = [...picks].sort((a, b) => (b.scored - b.par) - (a.scored - a.par));

    return {
      owner: team.owner,
      picks,
      scored,
      par: parSum,
      over: scored - parSum,
      best: byEdge[0] ?? null,
      worst: byEdge.length > 1 ? byEdge[byEdge.length - 1]! : null,
      skipped: team.took.length - picks.length,
    };
  }).sort((a, b) => b.over - a.over || a.owner.localeCompare(b.owner));
}
