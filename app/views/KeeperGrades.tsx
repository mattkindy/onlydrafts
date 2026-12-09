/**
 * Keepers for next season, by the league's own rules: every team's best
 * set graded against the league's, and your own pool player by player.
 *
 * The costs come from the league's draft and every move since, read
 * once a visit. A cost you type on a roster card stands over the one
 * worked out.
 */

import { useEffect, useMemo, useState } from "preact/hooks";

import { keeperCosts } from "../lib/keepers.ts";
import {
  adpRoundsFrom, keeperPlans, nextSeasonCurve, nextSeasonValues,
  type KeeperOption, type TeamKeepers,
} from "../lib/keeperGrades.ts";
import {
  KEPT_AGAIN_SAYS, keeperCostsFor, type KeeperFacts, type KeeperRule,
} from "../lib/keeperPool.ts";
import { providerOf, type League } from "../lib/providers.ts";
import type { Player } from "../lib/scoring.ts";
import { ordinal } from "./Card.tsx";
import { Reading } from "./Reading.tsx";

/** each league's facts, read once a visit, by league and freeze week */
const factsRead = new Map<string, Promise<KeeperFacts | null>>();

export interface KeeperPlansNow {
  plans: TeamKeepers[] | null;
  loading: boolean;
  failed: boolean;
}

export function useKeeperPlans(
  league: League | null, players: Player[], rule: KeeperRule | null,
): KeeperPlansNow {
  const [facts, setFacts] = useState<KeeperFacts | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const freeze = rule?.freezeWeek ?? null;

  useEffect(() => {
    const read = league ? providerOf(league).keeperFacts : undefined;

    if (!league || !read) {
      setFacts(null);

      return;
    }

    const id = league.leagueId + "|" + freeze;
    let reading = factsRead.get(id);

    if (!reading) {
      reading = read(league, freeze);
      factsRead.set(id, reading);
      reading.catch(() => factsRead.delete(id));
    }

    let live = true;

    setFacts(undefined);
    setFailed(false);
    reading.then(
      (got) => live && setFacts(got),
      () => {
        if (live) {
          setFailed(true);
          setFacts(null);
        }
      },
    );

    return () => {
      live = false;
    };
  }, [league?.leagueId, league?.provider, freeze]);

  const ruleId = JSON.stringify(rule);
  const plans = useMemo(() => {
    if (!facts || !league || !rule) {
      return null;
    }

    const teams = league.size || 12;
    const values = nextSeasonValues(players, league.slots, teams);
    const typed = keeperCosts(league.leagueId);
    const costs = keeperCostsFor({
      facts,
      rosters: league.allRosters.map((r) => ({ owner: r.owner, keys: r.keys.map((k) => k.key) })),
      rule,
      adpRound: adpRoundsFrom(values, teams),
    }).map((c) => {
      const round = Number(typed[c.key]) || 0;

      // a cost you typed is the cost, wherever he came from
      return round && c.owner === league.team ? { ...c, origin: "drafted" as const, round, was: round } : c;
    });

    return keeperPlans({
      costs,
      byKey: new Map(players.map((p) => [p.key, p])),
      names: new Map(league.allRosters.flatMap((r) => r.keys.map((k) => [k.key, k.name]))),
      values,
      rule,
      slots: league.slots,
      curve: nextSeasonCurve(values),
      teams,
      snake: league.snake,
    });
  }, [facts, league, players, ruleId]);

  return { plans, loading: facts === undefined && Boolean(league), failed };
}

const roundSays = (round: number) => `${ordinal(round)}`;

/** where his cost comes from, in a few words */
export function costSays(o: KeeperOption): string {
  const { cost } = o;

  if (cost.origin === "pickup") {
    return "picked up";
  }

  if (cost.origin === "kept") {
    return cost.was !== null && o.round < cost.was
      ? `kept in the ${roundSays(cost.was)}, goes in the ${roundSays(o.round)} now`
      : `kept in the ${roundSays(cost.was ?? o.round)}`;
  }

  return `drafted in the ${roundSays(o.round)}`;
}

/** the rules in one plain paragraph */
function RuleSays({ rule }: { rule: KeeperRule }) {
  const pickups = rule.pickupStep > 0
    ? `a ${roundSays(rule.pickupRound)} for the first pickup, a round earlier for each one after`
    : `a ${roundSays(rule.pickupRound)} for every pickup`;

  return (
    <p class="hint">
      Costs: the round he was drafted in; {pickups}; kept again,{" "}
      {KEPT_AGAIN_SAYS[rule.keptAgain]}
      {rule.timesKept > 0 ? `; kept ${rule.timesKept} seasons in a row, he goes back in the draft` : ""}.
      {rule.freezeWeek !== null && ` Only players on the roster after week ${rule.freezeWeek} can be kept.`}
      {rule.keptAgain === "earlierOfAdp" &&
        " His ADP is where we rank him next season, until Sleeper has one."}
      {" "}Change these in league settings.
    </p>
  );
}

const pointsSays = (points: number, signed = false) =>
  (signed && points > 0.5 ? "+" : "") + (Math.round(points) === 0 ? "0" : Math.round(points).toString());

function Unread({ now }: { now: KeeperPlansNow }) {
  if (now.loading) {
    return <Reading>reading the league's draft and every move since</Reading>;
  }

  return (
    <p class="hint">
      {now.failed
        ? "Couldn't read the league's draft and moves. Try again in a minute."
        : "Keeper costs need the league's draft and moves, which only Sleeper gives."}
    </p>
  );
}

/** every team's best keepers, graded against the league's */
export function KeeperGrades({ league, now, rule }: {
  league: League;
  now: KeeperPlansNow;
  rule: KeeperRule;
}) {
  if (!now.plans) {
    return <Unread now={now} />;
  }

  return (
    <>
      <p class="hint">
        Each team's best keepers for next season. Gain is what they should score over a
        replacement starter next season, less what the picks they cost usually get you.
      </p>
      <table class="rating keepgrades">
        <thead>
          <tr><th>#</th><th>team</th><th>grade</th><th class="num">gain</th></tr>
        </thead>
        <tbody>
          {now.plans.map((t, i) => (
            <tr key={t.owner} class={t.owner === league.team ? "on" : ""}>
              <td>{i + 1}</td>
              <td>
                {t.owner}
                <span class="sub">
                  {t.best.length
                    ? t.best.map((o) => `${o.name} (${roundSays(o.round)})`).join(", ")
                    : "nobody worth keeping"}
                </span>
              </td>
              <td>{t.grade}</td>
              <td class="num">{pointsSays(t.gain, true)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <RuleSays rule={rule} />
    </>
  );
}

/** the most of your pool shown before the rest fold away */
const SHOWN = 8;

/** your own keepers: the best set, then everyone else you could keep */
export function MyKeepers({ league, now, rule }: {
  league: League;
  now: KeeperPlansNow;
  rule: KeeperRule;
}) {
  const [all, setAll] = useState(false);
  const mine = now.plans?.find((t) => t.owner === league.team);

  if (!now.plans || !mine) {
    return (
      <section class="mykeep">
        <h2>your keepers</h2>
        <Unread now={now} />
      </section>
    );
  }

  const kept = new Map(mine.best.map((o) => [o.key, o]));
  // the keepers first, at what they cost in the set, then the rest of the pool
  const rows = [...mine.best, ...mine.pool.filter((o) => !kept.has(o.key) && o.value > 0)];
  const shown = all ? rows : rows.slice(0, SHOWN);
  const place = now.plans.indexOf(mine) + 1;
  const worthBarred = mine.barred.filter((b) => b.value > 0);
  const names = mine.best.map((o) => o.name);
  const listed = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];

  return (
    <section class="mykeep">
      <h2>your keepers</h2>
      <p class="hint">
        {mine.best.length
          ? <>Keep {listed}. Together they gain {pointsSays(mine.gain)} points next season over the
            picks they cost, {ordinal(place)} in the league (grade {mine.grade}).</>
          : "Nobody on your roster is worth more next season than the pick he costs."}
      </p>
      <table class="rating keepmine">
        <thead>
          <tr>
            <th>player</th><th class="num">costs</th>
            <th class="num" title="points over a replacement starter next season">next season</th>
            <th class="num" title="next season's points over a replacement, less what the pick usually gets you">gain</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((o) => (
            <tr key={o.key} class={kept.has(o.key) ? "on" : ""}>
              <td>
                {o.name} <span class="pos">{o.position}</span>
                {kept.has(o.key) && <b class="keepit">keep</b>}
                <span class="sub">{costSays(o)}</span>
              </td>
              <td class="num">{roundSays(o.round)}</td>
              <td class="num">{pointsSays(o.value)}</td>
              <td class="num">{pointsSays(o.gain, true)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > SHOWN && (
        <button class="textbtn" onClick={() => setAll((on) => !on)}>
          {all ? "show fewer" : `show all ${rows.length}`}
        </button>
      )}
      {worthBarred.length > 0 && (
        <p class="hint">
          Can't be kept: {worthBarred.map((b) => `${b.name} (${b.why})`).join(", ")}.
        </p>
      )}
      <RuleSays rule={rule} />
    </section>
  );
}
