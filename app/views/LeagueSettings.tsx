/**
 * The league's settings as the app reads them, each one settable by hand
 * where the provider did not say or said it wrong: what kind of league it
 * is and how many each team keeps, when the regular season ends, when
 * trades close, and how the playoffs are decided. Beside anything you set is what the provider
 * says, and a tap puts it back.
 */

import { useState } from "preact/hooks";

import { KEPT_AGAIN_SAYS, type KeeperRule } from "../lib/keeperPool.ts";
import {
  KIND_SAYS, MOST_KEEPERS, keeperRuleOf, settingsSaid,
  type LeagueKind, type LeagueSettings, type Said,
} from "../lib/leagueSettings.ts";
import { readRules, rulesKey, type PlayoffRules } from "../lib/playoffRules.ts";
import type { League } from "../lib/providers.ts";
import { keep, stored } from "../lib/store.ts";
import { RulesPanel } from "./RulesPanel.tsx";
import { ordinal } from "./Card.tsx";

const PROVIDER_SAYS: Record<string, string> = { sleeper: "Sleeper", espn: "ESPN" };

/** the latest a regular season runs, a week short of the NFL's own */
const LAST_WEEK = 17;

export function LeagueSettingsPanel({ league, settings, onSettings }: {
  /** the league as the provider sent it, before any of your settings */
  league: League;
  settings: LeagueSettings;
  onSettings: (next: LeagueSettings) => void;
}) {
  const said = settingsSaid(league, settings);
  const who = PROVIDER_SAYS[league.provider] ?? league.provider;
  const set = (change: Partial<LeagueSettings>) => onSettings({ ...settings, ...change });
  const unset = (key: keyof LeagueSettings) => {
    const next = { ...settings };

    delete next[key];
    onSettings(next);
  };
  const [rules, setRulesNow] = useState<PlayoffRules>(() =>
    readRules(stored(rulesKey(league), null), league));
  const setRules = (next: PlayoffRules) => {
    setRulesNow(next);
    keep(rulesKey(league), next);
  };
  const last = said.lastRegularWeek.value;
  const deadline = said.tradeDeadline.value;
  const keepers = said.keepersPerTeam.value;
  const rule = keeperRuleOf(league, settings);
  const setRule = (change: Partial<KeeperRule>) =>
    set({ keeperRule: { ...settings.keeperRule, ...change } });

  return (
    <div class="lsettings rhythm">
      <section class="rules" aria-label="league settings">
        <div class="rrow">
          <i>league</i>
          <div class="chips flow">
            {(Object.keys(KIND_SAYS) as LeagueKind[]).map((kind) => (
              <button
                key={kind} class={said.kind.value === kind ? "on" : ""}
                aria-pressed={said.kind.value === kind} onClick={() => set({ kind })}
              >
                {KIND_SAYS[kind]}
              </button>
            ))}
          </div>
          <Source said={said.kind} who={who} says={(k) => KIND_SAYS[k]} onReset={() => unset("kind")} />
        </div>

        {said.kind.value === "keeper" && (
          <div class="rrow">
            <i>each team keeps</i>
            <div class="stepper">
              <button
                aria-label="one fewer keeper" disabled={keepers <= 1}
                onClick={() => set({ keepersPerTeam: keepers - 1 })}
              >−</button>
              <b>{keepers}</b>
              <button
                aria-label="one more keeper" disabled={keepers >= MOST_KEEPERS}
                onClick={() => set({ keepersPerTeam: keepers + 1 })}
              >+</button>
            </div>
            <Source
              said={said.keepersPerTeam} who={who} says={(n) => `${n}`}
              onReset={() => unset("keepersPerTeam")}
            />
          </div>
        )}

        {said.kind.value === "keeper" && (
          <KeeperRules rule={rule} onRule={setRule} yours={settings.keeperRule !== undefined}
            onReset={() => unset("keeperRule")} />
        )}

        <div class="rrow">
          <i>regular season ends</i>
          <div class="stepper">
            <button
              aria-label="a week earlier" disabled={last <= 8}
              onClick={() => set({ lastRegularWeek: last - 1 })}
            >−</button>
            <b>wk {last}</b>
            <button
              aria-label="a week later" disabled={last >= LAST_WEEK - 1}
              onClick={() => set({ lastRegularWeek: last + 1 })}
            >+</button>
          </div>
          <Source
            said={said.lastRegularWeek} who={who} says={(w) => `week ${w}`}
            onReset={() => unset("lastRegularWeek")}
          />
        </div>

        <div class="rrow">
          <i>trade deadline</i>
          <div class="rline">
            <div class="stepper">
              <button
                aria-label="a week earlier" disabled={deadline !== null && deadline <= 1}
                onClick={() => set({ tradeDeadline: Math.max(1, (deadline ?? last) - 1) })}
              >−</button>
              <b>{deadline === null ? "none" : `wk ${deadline}`}</b>
              <button
                aria-label="a week later" disabled={deadline !== null && deadline >= last}
                onClick={() => set({ tradeDeadline: deadline === null ? Math.max(1, last - 3) : deadline + 1 })}
              >+</button>
            </div>
            {deadline !== null && (
              <button class="textbtn" onClick={() => set({ tradeDeadline: null })}>no deadline</button>
            )}
          </div>
          <Source
            said={said.tradeDeadline} who={who}
            says={(w) => (w === null ? "no deadline" : `week ${w}`)}
            onReset={() => unset("tradeDeadline")}
          />
        </div>
      </section>

      <h3 class="lsub">playoffs</h3>
      <RulesPanel league={league} rules={rules} onRules={setRules} />
    </div>
  );
}

/** what a keeper costs and who can be kept, row by row */
function KeeperRules({ rule, onRule, yours, onReset }: {
  rule: KeeperRule;
  onRule: (change: Partial<KeeperRule>) => void;
  yours: boolean;
  onReset: () => void;
}) {
  const chips = <T,>(options: [T, string][], on: T, pick: (value: T) => void) => (
    <div class="chips flow">
      {options.map(([value, says]) => (
        <button key={says} class={on === value ? "on" : ""} aria-pressed={on === value} onClick={() => pick(value)}>
          {says}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <div class="rrow">
        <i>a pickup costs</i>
        <div class="stepper">
          <button aria-label="a round earlier" disabled={rule.pickupRound <= 1}
            onClick={() => onRule({ pickupRound: rule.pickupRound - 1 })}>−</button>
          <b>{ordinal(rule.pickupRound)}</b>
          <button aria-label="a round later" disabled={rule.pickupRound >= 30}
            onClick={() => onRule({ pickupRound: rule.pickupRound + 1 })}>+</button>
        </div>
      </div>
      <div class="rrow">
        <i>each further pickup</i>
        {chips<number>([[1, "a round earlier"], [0, "the same round"]], rule.pickupStep > 0 ? 1 : 0,
          (pickupStep) => onRule({ pickupStep }))}
      </div>
      <div class="rrow">
        <i>kept again, he costs</i>
        {chips<KeeperRule["keptAgain"]>(
          [["earlierOfAdp", KEPT_AGAIN_SAYS.earlierOfAdp], ["same", KEPT_AGAIN_SAYS.same]],
          rule.keptAgain, (keptAgain) => onRule({ keptAgain }))}
      </div>
      <div class="rrow">
        <i>kept at most</i>
        <div class="stepper">
          <button aria-label="one season fewer" disabled={rule.timesKept <= 0}
            onClick={() => onRule({ timesKept: rule.timesKept - 1 })}>−</button>
          <b>{rule.timesKept === 0 ? "no limit" : `${rule.timesKept}×`}</b>
          <button aria-label="one season more" disabled={rule.timesKept >= 10}
            onClick={() => onRule({ timesKept: rule.timesKept + 1 })}>+</button>
        </div>
      </div>
      <div class="rrow">
        <i>keepers fit one lineup</i>
        {chips<boolean>([[true, "yes"], [false, "no"]], rule.fitLineup, (fitLineup) => onRule({ fitLineup }))}
      </div>
      <div class="rrow">
        <i>keeper pool freezes</i>
        <div class="rline">
          <div class="stepper">
            <button aria-label="a week earlier" disabled={rule.freezeWeek !== null && rule.freezeWeek <= 1}
              onClick={() => onRule({ freezeWeek: Math.max(1, (rule.freezeWeek ?? 12) - 1) })}>−</button>
            <b>{rule.freezeWeek === null ? "never" : `after wk ${rule.freezeWeek}`}</b>
            <button aria-label="a week later" disabled={rule.freezeWeek !== null && rule.freezeWeek >= 17}
              onClick={() => onRule({ freezeWeek: rule.freezeWeek === null ? 11 : rule.freezeWeek + 1 })}>+</button>
          </div>
          {rule.freezeWeek !== null && (
            <button class="textbtn" onClick={() => onRule({ freezeWeek: null })}>never</button>
          )}
        </div>
        {yours && (
          <p class="rsrc">
            your keeper rules <button class="textbtn" onClick={onReset}>put back the usual</button>
          </p>
        )}
      </div>
    </>
  );
}

/**
 * Where a setting comes from: nothing to say when it is the provider's,
 * a way back to the provider's where you changed it, and a word where the
 * provider says nothing, so a guess is not mistaken for the league's.
 */
function Source<T>({ said, who, says, onReset }: {
  said: Said<T>;
  who: string;
  says: (value: T) => string;
  onReset: () => void;
}) {
  if (said.yours && said.known) {
    return (
      <p class="rsrc">
        yours · {who} says {says(said.provider as T)}{" "}
        <button class="textbtn" onClick={onReset}>use it</button>
      </p>
    );
  }

  if (said.yours) {
    return (
      <p class="rsrc">
        yours · {who} doesn't say{" "}
        <button class="textbtn" onClick={onReset}>clear</button>
      </p>
    );
  }

  return said.known ? null : <p class="rsrc">{who} doesn't say; set it if this is wrong</p>;
}
