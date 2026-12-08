/**
 * Each team's playoff chance after every week played, as the stats tab
 * would have told it then: the season played out again from each week,
 * with the results to then settled and the rest drawn.
 *
 * The weeks are laid out here, played out in a worker, and kept, both
 * for the session and in the browser, under the league, the week and a
 * fingerprint of everything the week was played from. A week already
 * played never changes, but today's strengths do, with every injury
 * report and every refresh of the board, and a fingerprint that moves
 * with them is the only way a kept chance can be trusted.
 */

import { useEffect, useState } from "preact/hooks";

import type { League, Matchup } from "./providers.ts";
import {
  chanceLines, replayFrom, type ByWeek, type ReplayAnswer, type ReplayAsk,
} from "./seasonOverTime.ts";
import { seasonSetup } from "./seasonSim.ts";
import type { Strength, TeamSeason } from "./seasonStats.ts";
import { keep, stored } from "./store.ts";
import type { SeedRules } from "./tiebreaks.ts";

/**
 * How many seasons each week is played out. The tab's own odds play
 * five thousand; a thousand reads a chance to within about three points
 * either way, which a line across a chart cannot show any finer.
 */
export const REPLAY_DRAWS = 1000;

/**
 * What playing the season out again from each week needs: from the
 * start and after every week played, the table with the results to then
 * and the pairings from then on.
 *
 * Today's strengths stand in for every week, since nothing kept says
 * what each roster was. A week already played takes each roster's best
 * lineup as it stands now. A week still to come takes its own strengths,
 * byes and returns from injury in them, the same ones the tab's own odds
 * use, so the season played out from the latest week is the tab's own
 * with nothing picked.
 */
export function replayAsks(input: {
  /** every week's games, the weeks to come for their pairings */
  weeks: Map<number, Matchup[]>;
  /** the season table after each week played, the first week first */
  seasons: TeamSeason[][];
  coming: number;
  lastRegular: number;
  owners: string[];
  /** each team's strength off its best lineup today */
  strength: Map<string, Strength>;
  /** each team's strength week by week from the coming one */
  weekly: Map<string, Strength>[];
  playoffTeams: number;
  rules: SeedRules;
  divisionOf: Map<string, number>;
  draws?: number;
}): ReplayAsk[] {
  return Array.from({ length: input.seasons.length + 1 }, (_, after) => {
    const setup = seasonSetup({
      weeks: input.weeks,
      coming: after + 1,
      lastRegular: input.lastRegular,
      season: after ? input.seasons[after - 1]! : [],
      owners: input.owners,
    })!;
    const byWeek = setup.toCome.map((_, i) => {
      const week = after + 1 + i;

      return week < input.coming
        ? input.strength
        : input.weekly[week - input.coming] ?? input.strength;
    });

    return {
      after,
      table: setup.table,
      weeks: setup.toCome,
      byWeek,
      strength: input.strength,
      playoffTeams: input.playoffTeams,
      rules: input.rules,
      divisionOf: input.divisionOf,
      draws: input.draws ?? REPLAY_DRAWS,
    };
  });
}

/**
 * A short fingerprint of a week's replay: every number it is played
 * from, so two asks that would come out the same share one. FNV-1a over
 * the ask written out, which is plenty for a few dozen keys a league.
 */
export function askPrint(ask: ReplayAsk): string {
  const said = JSON.stringify(ask, (_, value: unknown) =>
    value instanceof Map ? [...value] : value);
  let hash = 0x811c9dc5;

  for (let i = 0; i < said.length; i++) {
    hash = Math.imul(hash ^ said.charCodeAt(i), 0x01000193);
  }

  return (hash >>> 0).toString(36) + said.length.toString(36);
}

/** for a browser with no workers, and for the tests: the same, on this thread */
const replayHere = (asks: ReplayAsk[]): ReplayAnswer[] =>
  asks.map((ask) => ({ after: ask.after, chances: replayFrom(ask) }));

/**
 * The weeks played out in a worker of their own, which goes once it has
 * answered. A worker that falls over plays them here instead, since a
 * chart a second late beats no chart.
 */
export function replayInWorker(asks: ReplayAsk[]): Promise<ReplayAnswer[]> {
  if (typeof Worker === "undefined") {
    // after the page has drawn, so the tab answers first
    return new Promise((settle) => setTimeout(() => settle(replayHere(asks)), 0));
  }

  return new Promise((settle) => {
    const worker = new Worker(
      new URL("./replayWorker.ts", import.meta.url), { type: "module" });

    worker.onmessage = (event: MessageEvent<ReplayAnswer[]>) => {
      settle(event.data);
      worker.terminate();
    };

    worker.onerror = () => {
      worker.terminate();
      settle(replayHere(asks));
    };

    worker.postMessage(asks);
  });
}

/** the weeks played out this session, by league, week and fingerprint */
const replayed = new Map<string, Record<string, number>>();

/** what the browser keeps for a league: each week's chances and their fingerprint */
type KeptReplays = Record<string, { print: string; chances: Record<string, number> }>;

/**
 * Each team's playoff chance after every week, a line a team, the first
 * figure the season from the start. Null until the weeks are played out;
 * new asks keep the lines already drawn until their answer comes.
 */
export function useChanceByWeek(league: League, asks: ReplayAsk[] | null): ByWeek | null {
  const [lines, setLines] = useState<ByWeek | null>(null);

  useEffect(() => {
    if (!asks) {
      setLines(null);
      return;
    }

    let stale = false;
    const place = league.provider + "." + league.leagueId;
    const storeKey = "replays." + place;
    const saved = stored<KeptReplays>(storeKey, {});
    const printOf = new Map(asks.map((ask) => [ask.after, askPrint(ask)]));
    const known: ReplayAnswer[] = [];
    const wanted: ReplayAsk[] = [];

    for (const ask of asks) {
      const print = printOf.get(ask.after)!;
      const key = `${place}/${ask.after}/${print}`;
      const kept = saved[ask.after];
      const chances = replayed.get(key) ??
        (kept?.print === print ? kept.chances : undefined);

      if (chances) {
        replayed.set(key, chances);
        known.push({ after: ask.after, chances });
      } else {
        wanted.push(ask);
      }
    }

    if (!wanted.length) {
      setLines(chanceLines(known));
      return;
    }

    replayInWorker(wanted).then((said) => {
      const all = [...known, ...said];

      for (const one of said) {
        replayed.set(`${place}/${one.after}/${printOf.get(one.after)}`, one.chances);
      }

      // only the weeks asked for now, so a league's entry never outgrows its season
      keep(storeKey, Object.fromEntries(all.map((one) =>
        [one.after, { print: printOf.get(one.after)!, chances: one.chances }])));

      if (!stale) {
        setLines(chanceLines(all));
      }
    });

    return () => { stale = true; };
  }, [asks, league.provider, league.leagueId]);

  return lines;
}
