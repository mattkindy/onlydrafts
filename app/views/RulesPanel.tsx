/**
 * How the league decides its playoffs, set by hand where the provider
 * did not say or said it differently: how many get in, what ranks the
 * table, whether division winners get in first, and the tiebreakers in
 * the order they are tried. Tapping a tiebreaker adds it to the end of
 * the order, and tapping it again takes it out. Where division winners
 * get in, the wild cards can have tiebreakers of their own.
 */

import {
  leagueRules, SEED_SAYS, TIE_SAYS,
  type PlayoffRules, type SeedBy, type Tiebreak,
} from "../lib/playoffRules.ts";

/**
 * The NFL's tiebreakers as a fantasy league can use them, which is how
 * leagues with divisions most often write theirs: a division by
 * head-to-head among the tied teams, then the division record, then
 * points; a wild card by head-to-head that splits three or more only
 * with a sweep, then points. Most points against comes last in both,
 * since the team that drew the harder schedule is owed the place.
 */
export const NFL_DIVISION: Tiebreak[] = ["h2h", "division", "pf", "paMost"];
export const NFL_WILD: Tiebreak[] = ["sweep", "pf", "paMost"];
const same = (a: Tiebreak[], b: Tiebreak[]) =>
  a.length === b.length && a.every((tie, k) => tie === b[k]);

/** whether rules break ties the NFL's way */
export const isNflStyle = (rules: PlayoffRules) =>
  same(rules.ties, NFL_DIVISION) && same(rules.wildTies ?? [], NFL_WILD);

/** the NFL's tiebreakers in a sentence, under the button that sets them */
export const NFL_SAYS = "Division: head-to-head, division record, points for, most points against. " +
  "Wild card: head-to-head (three or more teams only with a sweep), points for, most points against.";

interface LeagueSays {
  provider: string;
  leagueId: string;
  size: number;
  playoffTeams?: number | null;
  divisions?: { id: number; name: string }[] | null;
  medianGame?: boolean | null;
  seedTiebreak?: Tiebreak | null;
  reseed?: boolean | null;
}

export function RulesPanel({ league, rules, onRules, onDone }: {
  league: LeagueSays;
  rules: PlayoffRules;
  onRules: (rules: PlayoffRules) => void;
  /** where the panel sits open on its own page, there is nothing to close */
  onDone?: () => void;
}) {
  const divisions = league.divisions?.length ?? 0;
  const nflStyle = isNflStyle(rules);
  const own = leagueRules(league);
  const isOwn = JSON.stringify(own) === JSON.stringify(rules);
  // a tiebreaker that says the same as the ranking is no use
  const pointless = (tie: Tiebreak, seedBy: SeedBy) =>
    (tie === "wins" && (seedBy === "wins" || seedBy === "median")) ||
    (tie === "pf" && seedBy === "pf") ||
    (tie === "allplay" && seedBy === "allplay");
  // the chosen ones lead, in their order, and the pointless are left off
  const offered = (chosen: Tiebreak[]) => [
    ...chosen,
    ...(Object.keys(TIE_SAYS) as Tiebreak[]).filter((tie) => !chosen.includes(tie)),
  ].filter((tie) => !(tie === "division" && divisions < 2) && !pointless(tie, rules.seedBy));
  const set = (change: Partial<PlayoffRules>) => {
    const next = { ...rules, ...change };

    // a tiebreaker the new ranking makes pointless goes
    next.ties = next.ties.filter((tie) => !pointless(tie, next.seedBy));

    // and wild cards left with none go back to the same as everybody
    next.wildTies = next.wildTies?.filter((tie) => !pointless(tie, next.seedBy));

    if (!next.wildTies?.length) {
      delete next.wildTies;
    }

    // a fixed bracket is the rules without the field, as the league's own are
    if (!next.reseed) {
      delete next.reseed;
    }

    onRules(next);
  };
  const toggled = (list: Tiebreak[], tie: Tiebreak) =>
    list.includes(tie) ? list.filter((t) => t !== tie) : [...list, tie];
  const wild = rules.teams - divisions;
  // the wild cards' own tiebreakers, where division winners get in
  const ownWild = rules.divisions && divisions > 1;
  const chips = (chosen: Tiebreak[], toggle: (tie: Tiebreak) => void) =>
    offered(chosen).map((tie) => {
      const at = chosen.indexOf(tie);

      return (
        <button
          key={tie} class={at >= 0 ? "on" : ""} aria-pressed={at >= 0}
          onClick={() => toggle(tie)}
        >
          {at >= 0 && <span class="nth">{at + 1}</span>}
          {TIE_SAYS[tie]}
        </button>
      );
    });

  return (
    <section class="rules" aria-label="playoff rules">
      {divisions > 1 && (
        <div class="rpreset">
          {nflStyle
            ? <p><b>NFL-style tiebreakers are on.</b> {NFL_SAYS}</p>
            : (
              <>
                <button
                  class="act"
                  onClick={() => set({ divisions: true, ties: [...NFL_DIVISION], wildTies: [...NFL_WILD] })}
                >
                  Use NFL-style tiebreakers
                </button>
                <p>{NFL_SAYS}</p>
              </>
            )}
        </div>
      )}
      <div class="rrow">
        <i>make it</i>
        <div class="stepper">
          <button
            aria-label="one fewer team" disabled={rules.teams <= 1}
            onClick={() => set({ teams: rules.teams - 1 })}
          >−</button>
          <b>{rules.teams}</b>
          <button
            aria-label="one more team" disabled={rules.teams >= league.size}
            onClick={() => set({ teams: rules.teams + 1 })}
          >+</button>
        </div>
      </div>
      <div class="rrow">
        <i>seeded by</i>
        <div class="chips flow">
          {(Object.keys(SEED_SAYS) as SeedBy[]).map((seed) => (
            <button
              key={seed} class={rules.seedBy === seed ? "on" : ""}
              aria-pressed={rules.seedBy === seed} onClick={() => set({ seedBy: seed })}
            >
              {SEED_SAYS[seed]}
            </button>
          ))}
        </div>
      </div>
      {divisions > 1 && (
        <div class="rrow">
          <i>divisions</i>
          <div class="chips flow">
            <button
              class={rules.divisions ? "on" : ""} aria-pressed={rules.divisions}
              onClick={() => set({ divisions: !rules.divisions })}
            >
              {divisions} winners in{rules.divisions && wild >= 0
                ? ` · ${wild} wild card${wild === 1 ? "" : "s"}` : ""}
            </button>
          </div>
        </div>
      )}
      <div class="rrow">
        <i>bracket</i>
        <div class="chips flow">
          <button
            class={rules.reseed ? "" : "on"} aria-pressed={!rules.reseed}
            onClick={() => set({ reseed: undefined })}
          >
            fixed
          </button>
          <button
            class={rules.reseed ? "on" : ""} aria-pressed={Boolean(rules.reseed)}
            onClick={() => set({ reseed: true })}
          >
            reseeded each round
          </button>
        </div>
      </div>
      <div class="rrow">
        <i>{ownWild && rules.wildTies ? "tiebreakers in a division" : "tiebreakers"}</i>
        <div class="chips flow">
          {chips(rules.ties, (tie) => set({ ties: toggled(rules.ties, tie) }))}
        </div>
      </div>
      {ownWild && (
        <div class="rrow">
          <i>wild card tiebreakers</i>
          <div class="chips flow">
            <button
              class={rules.wildTies ? "" : "on"} aria-pressed={!rules.wildTies}
              onClick={() => set({ wildTies: undefined })}
            >
              same as above
            </button>
            {chips(rules.wildTies ?? [], (tie) =>
              set({ wildTies: toggled(rules.wildTies ?? [], tie) }))}
          </div>
          {rules.wildTies && (
            <p class="rsrc">
              Of the tied teams only each division's best is compared, and once one
              is placed the rest start over, as the NFL does. An h2h sweep splits three
              or more teams only where one beat, or lost to, all the others.
            </p>
          )}
        </div>
      )}
      <div class="rfoot">
        {!isOwn && (
          <button class="textbtn" onClick={() => onRules(own)}>league's settings</button>
        )}
        {onDone && <button class="textbtn" onClick={onDone}>done</button>}
      </div>
    </section>
  );
}
