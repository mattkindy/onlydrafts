/**
 * Each team's best keepers for next season, and how the league's keepers
 * grade against each other.
 *
 * A keeper is worth what he should score next season over a replacement
 * at his position, less what the pick he costs usually buys. The pick's
 * worth comes off the same numbers: the player ranked at that place by
 * next season's value, smoothed over the places either side. So a star
 * kept in the first round gains little, and a starter kept in the tenth
 * gains a lot.
 */

import { gradesFor } from "./draftRating.ts";
import {
  BARRED_SAYS, fitsLineup, pickupRounds, type KeeperCost, type KeeperRule,
} from "./keeperPool.ts";
import { startedHere, type Player } from "./scoring.ts";
import { overallPick } from "./trade.ts";

/**
 * Each player's points over a replacement next season, by his key: his
 * points a game then, less the last starter's at his position then, over
 * the games he should play. The bar comes from next season's numbers too,
 * since the board pulls nearly everybody toward the middle a season out,
 * and against this season's bar most running backs would be worth nothing.
 */
export function nextSeasonValues(
  players: Player[], slots: string[] | null | undefined, teams: number,
): Map<string, number> {
  const ahead = players.flatMap((p) => {
    const next = p.ahead?.[0];

    return next && p.ppg ? [{ p, ppg: p.ppg * next.of, games: next.games }] : [];
  });
  const started = startedHere(slots, teams);
  const bar = new Map<string, number>();

  for (const position of new Set(ahead.map((a) => a.p.position))) {
    const ranked = ahead.filter((a) => a.p.position === position).map((a) => a.ppg).sort((a, b) => b - a);

    bar.set(position, ranked[Math.min(ranked.length - 1, started[position] ?? 0)] ?? 0);
  }

  return new Map(ahead.map((a) => [a.p.key, Math.max(0, a.ppg - (bar.get(a.p.position) ?? 0)) * a.games]));
}

/** every player worth something next season, best first */
const nextSeasonOrder = (values: Map<string, number>) =>
  [...values].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);

/**
 * The round each player should go in next season's draft, from where his
 * value ranks: a stand-in for the ADP the league will see then.
 */
export function adpRoundsFrom(values: Map<string, number>, teams: number): (key: string) => number | null {
  const rank = new Map(nextSeasonOrder(values).map(([key], at) => [key, at + 1]));

  return (key) => {
    const at = rank.get(key);

    return at ? Math.ceil(at / Math.max(1, teams)) : null;
  };
}

/** what a pick at each place in next season's draft buys, in the same points */
export function nextSeasonCurve(values: Map<string, number>): (overall: number) => number {
  const order = nextSeasonOrder(values).map(([, value]) => value);
  const smooth = order.map((_, at) => {
    const near = order.slice(Math.max(0, at - 2), at + 3);

    return near.reduce((a, b) => a + b, 0) / near.length;
  });

  for (let at = smooth.length - 2; at >= 0; at--) {
    smooth[at] = Math.max(smooth[at]!, smooth[at + 1]!);
  }

  return (overall) =>
    smooth.length ? smooth[Math.min(smooth.length - 1, Math.max(0, Math.round(overall) - 1))] ?? 0 : 0;
}

export interface KeeperOption {
  key: string;
  name: string;
  position: string;
  cost: KeeperCost;
  /** points over a replacement next season */
  value: number;
  /** the round he costs; a pickup's is the one he takes in this set */
  round: number;
  /** what that pick usually buys */
  pays: number;
  gain: number;
}

export interface TeamKeepers {
  owner: string;
  /** the set that gains most and the rules allow */
  best: KeeperOption[];
  gain: number;
  /** everyone who can be kept, best gain first; a pickup priced as the first pickup kept */
  pool: KeeperOption[];
  /** everyone on the roster who cannot be kept, and why */
  barred: { key: string; name: string; why: string; value: number }[];
  grade?: string;
}

/** the most candidates a team's sets are built from; past a dozen, nobody gains */
const MOST_CANDIDATES = 12;

/** every set of up to `most` from these, the empty one included */
function setsOf<T>(from: T[], most: number): T[][] {
  const out: T[][] = [[]];

  const grow = (start: number, now: T[]) => {
    for (let at = start; at < from.length; at++) {
      const next = [...now, from[at]!];

      out.push(next);

      if (next.length < most) {
        grow(at + 1, next);
      }
    }
  };

  grow(0, []);

  return out;
}

/** each team's best keepers and the rest of what it could keep, graded against the league */
export function keeperPlans(input: {
  costs: KeeperCost[];
  byKey: Map<string, Player>;
  values: Map<string, number>;
  names?: Map<string, string>;
  rule: KeeperRule;
  slots: string[] | null | undefined;
  curve: (overall: number) => number;
  teams: number;
  snake: boolean;
}): TeamKeepers[] {
  const { byKey, values, rule, curve, teams, snake } = input;
  const pickWorth = (round: number) => curve(overallPick(round, Math.ceil(teams / 2), teams, snake));
  const owners = [...new Set(input.costs.map((c) => c.owner))];
  const nameOf = (key: string) => byKey.get(key)?.name ?? input.names?.get(key) ?? key;

  const plans = owners.map((owner): TeamKeepers => {
    const mine = input.costs.filter((c) => c.owner === owner);
    const option = (cost: KeeperCost, round: number): KeeperOption => {
      const p = byKey.get(cost.key);
      const value = values.get(cost.key) ?? 0;
      const pays = pickWorth(round);

      return {
        key: cost.key, name: nameOf(cost.key), position: p?.position ?? "",
        cost, value, round, pays, gain: value - pays,
      };
    };
    const pool = mine
      .filter((c) => !c.barred)
      .map((c) => option(c, c.round ?? rule.pickupRound))
      .sort((a, b) => b.gain - a.gain || b.value - a.value);
    const candidates = pool.filter((o) => o.value > 0).slice(0, MOST_CANDIDATES);
    let best: KeeperOption[] = [];
    let gain = 0;

    for (const set of setsOf(candidates, Math.max(0, rule.most))) {
      if (rule.fitLineup && !fitsLineup(set.map((o) => o.position), input.slots)) {
        continue;
      }

      // pickups in a set take the pickup rounds in turn, the most valuable the latest
      const rounds = pickupRounds(set.filter((o) => o.cost.origin === "pickup").length, rule);
      const priced = set.map((o) => (o.cost.origin === "pickup" ? option(o.cost, rounds.shift()!) : o));
      const total = priced.reduce((sum, o) => sum + o.gain, 0);

      if (total > gain + 1e-9 || (Math.abs(total - gain) < 1e-9 && priced.length < best.length)) {
        best = priced;
        gain = total;
      }
    }

    return {
      owner,
      best: best.sort((a, b) => b.gain - a.gain),
      gain,
      pool,
      barred: mine.filter((c) => c.barred)
        .map((c) => ({ key: c.key, name: nameOf(c.key), why: BARRED_SAYS[c.barred!], value: values.get(c.key) ?? 0 })),
    };
  });

  const grades = gradesFor(plans.map((t) => ({ owner: t.owner, perPick: t.gain })));

  return plans
    .map((t) => ({ ...t, grade: grades.get(t.owner) ?? "C" }))
    .sort((a, b) => b.gain - a.gain);
}
