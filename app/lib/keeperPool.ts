/**
 * What each player a team could keep costs it, by the league's rules, and
 * who it cannot keep at all.
 *
 * A player's price follows where he came from. Drafted: the round he went
 * in, wherever he has been traded since. Kept already: kept again, he costs
 * the earlier of what he cost and where he goes in drafts now, and kept the
 * most times the league allows, he goes back into the draft. Picked up:
 * a late pick, and each further pickup kept a round earlier (a 10th, then
 * a 9th, then an 8th). A player his drafter dropped and picked back up is
 * still the drafter's pick; one somebody else dropped is a pickup.
 *
 * The pool can be frozen at a week: only players on a roster then can be
 * kept, and one dropped after it cannot come back into the pool.
 */

import { slotTakes, knownSlot, lineupOf, FLEX_POSITIONS } from "./scoring.ts";

/** how a league prices its keepers */
export interface KeeperRule {
  /** the round a player picked up costs */
  pickupRound: number;
  /** how many rounds earlier each further pickup kept costs; 0 for all the same */
  pickupStep: number;
  /** what a player kept already costs to keep again */
  keptAgain: "same" | "earlierOfAdp";
  /** the most seasons in a row a player can be kept; 0 for no limit */
  timesKept: number;
  /** the most players a team keeps */
  most: number;
  /** whether the keepers all have to fit in one starting lineup */
  fitLineup: boolean;
  /** the week after which the pool is frozen; null for never */
  freezeWeek: number | null;
}

export const KEPT_AGAIN_SAYS: Record<KeeperRule["keptAgain"], string> = {
  same: "the same round",
  earlierOfAdp: "the earlier of that round and his ADP",
};

/** the rules when a league has set none: the common ones */
export const defaultRule = (input: { rounds: number; most: number; freezeWeek: number | null }): KeeperRule => ({
  pickupRound: Math.min(10, input.rounds),
  pickupStep: 1,
  keptAgain: "earlierOfAdp",
  timesKept: 2,
  most: input.most,
  fitLineup: true,
  freezeWeek: input.freezeWeek,
});

/** one finished move, in board keys and team names */
export interface KeeperMove {
  week: number;
  /** when it went through, to order moves inside a week */
  at: number;
  /** a trade moves a player and keeps where he came from; a pickup is a waiver claim or a free agent */
  kind: "trade" | "pickup" | "other";
  adds: { key: string; owner: string }[];
  drops: { key: string; owner: string }[];
}

/** what a provider says that the rules need */
export interface KeeperFacts {
  /** the season just played; the keepers are for the one after */
  season: number;
  /** this season's draft */
  drafted: { key: string; owner: string; round: number; kept: boolean }[];
  /** who each team kept the season before, where it is known */
  keptLastSeason: { key: string; owner: string }[] | null;
  moves: KeeperMove[];
  /** each team's players when the pool froze, or null where it has not frozen */
  frozen: Record<string, string[]> | null;
}

export type Origin = "drafted" | "kept" | "pickup";

export interface KeeperCost {
  key: string;
  owner: string;
  origin: Origin;
  /** the round he costs; a pickup's depends on how many pickups are kept, so it is null */
  round: number | null;
  /** the round he was drafted or kept in this season, where he was */
  was: number | null;
  /** why he cannot be kept, where he cannot */
  barred: null | "kept" | "frozen" | "dropped";
}

export const BARRED_SAYS: Record<NonNullable<KeeperCost["barred"]>, string> = {
  kept: "kept the most times allowed",
  frozen: "added after the pool froze",
  dropped: "dropped after the pool froze",
};

interface Trail {
  origin: Origin;
  round: number | null;
  /** the team that drafted or kept him */
  by: string | null;
}

/**
 * Where each player came from as of now, by his key: drafted or kept by a
 * team in a round, or picked up. The moves are walked in order.
 */
export function trailsOf(facts: KeeperFacts): Map<string, Trail> {
  const trails = new Map<string, Trail>();

  for (const pick of facts.drafted) {
    trails.set(pick.key, { origin: pick.kept ? "kept" : "drafted", round: pick.round, by: pick.owner });
  }

  const moves = [...facts.moves].sort((a, b) => a.week - b.week || a.at - b.at);

  for (const move of moves) {
    if (move.kind !== "pickup") {
      continue;
    }

    for (const { key, owner } of move.adds) {
      const was = trails.get(key);

      // his drafter picking him back up still pays for the pick he made
      if (!was || was.by !== owner) {
        trails.set(key, { origin: "pickup", round: null, by: null });
      }
    }
  }

  return trails;
}

/** the week a team last dropped each player, by team then key */
function lastDrops(moves: KeeperMove[]): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();

  for (const move of moves) {
    for (const { key, owner } of move.drops) {
      const mine = out.get(owner) ?? new Map<string, number>();

      mine.set(key, Math.max(mine.get(key) ?? 0, move.week));
      out.set(owner, mine);
    }
  }

  return out;
}

/**
 * What each player on each roster costs to keep, or why he cannot be
 * kept. `adpRound` is the round he goes in drafts, for the rule that
 * charges a player kept again the earlier of that and what he cost.
 */
export function keeperCostsFor(input: {
  facts: KeeperFacts;
  rosters: { owner: string; keys: string[] }[];
  rule: KeeperRule;
  adpRound: (key: string) => number | null;
}): KeeperCost[] {
  const { facts, rule, adpRound } = input;
  const trails = trailsOf(facts);
  const drops = lastDrops(facts.moves);
  const keptBefore = new Set((facts.keptLastSeason ?? []).map((k) => k.owner + "|" + k.key));
  const frozen = rule.freezeWeek !== null && facts.frozen
    ? new Map(Object.entries(facts.frozen).map(([owner, keys]) => [owner, new Set(keys)]))
    : null;

  return input.rosters.flatMap(({ owner, keys }) => keys.map((key): KeeperCost => {
    const trail = trails.get(key) ?? { origin: "pickup" as const, round: null, by: null };
    const adp = adpRound(key);
    const base = { key, owner, origin: trail.origin, was: trail.round };
    let barred: KeeperCost["barred"] = null;

    if (frozen && !frozen.get(owner)?.has(key)) {
      barred = "frozen";
    } else if (frozen && (drops.get(owner)?.get(key) ?? 0) > rule.freezeWeek!) {
      barred = "dropped";
    }

    if (trail.origin === "pickup") {
      return { ...base, round: null, barred };
    }

    if (trail.origin === "drafted") {
      return { ...base, round: trail.round, barred };
    }

    // kept this season: by this team, it is a keep in a row; by another,
    // he came in a trade and is priced as a keeper all the same
    const inRow = trail.by === owner ? 1 + (keptBefore.has(owner + "|" + key) ? 1 : 0) : 0;

    if (rule.timesKept > 0 && inRow >= rule.timesKept) {
      barred = barred ?? "kept";
    }

    const round = rule.keptAgain === "earlierOfAdp"
      ? trail.by === owner
        ? Math.min(trail.round!, adp ?? trail.round!)
        : adp ?? trail.round!
      : trail.round!;

    return { ...base, round, barred };
  }));
}

/** the rounds a set of pickups costs, the first kept at the pickup round and each further one earlier */
export const pickupRounds = (count: number, rule: KeeperRule): number[] =>
  Array.from({ length: count }, (_, k) => Math.max(1, rule.pickupRound - k * rule.pickupStep));

/** whether players of these positions can all start at once */
export function fitsLineup(positions: string[], slots: string[] | null | undefined): boolean {
  const open = (slots ?? []).filter((s) => s !== "BN" && s !== "IR" && s !== "TAXI");
  const flex = lineupOf(slots).flex > 0;
  const takes = (slot: string, position: string) =>
    knownSlot(slot) ? slotTakes(slot, position) : flex && FLEX_POSITIONS.includes(position);
  const used = new Array<boolean>(open.length).fill(false);
  const place = (at: number): boolean => {
    if (at === positions.length) {
      return true;
    }

    for (let s = 0; s < open.length; s++) {
      if (!used[s] && takes(open[s]!, positions[at]!)) {
        used[s] = true;

        if (place(at + 1)) {
          return true;
        }

        used[s] = false;
      }
    }

    return false;
  };

  // a league whose lineup nobody knows keeps whoever it likes
  return open.length === 0 || place(0);
}
