/**
 * The season in numbers: how each team has scored, what its record
 * would be playing everybody, how well it has set its lineups, and how
 * often it makes the playoffs when the rest of the season is played out.
 *
 * Every played week is read once from the provider and kept for the
 * session, since a finished week does not change. The weeks still to
 * come are read for their pairings alone.
 */

import { Fragment } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import type { Listed } from "../lib/availability.ts";
import { tick } from "../lib/haptics.ts";
import { readRules, rulesKey, rulesSay, TIE_SAYS, type PlayoffRules } from "../lib/playoffRules.ts";
import { keep, stored } from "../lib/store.ts";
import type { GameState } from "../lib/matchups.ts";
import type { League, Matchup } from "../lib/providers.ts";
import {
  HOW_ODDS_WORK, HOW_ODDS_WORK_IN_FULL, ifScoresHold, leavingOut, liveWeek, splitAtPlayoffs, useSeasonSim,
} from "../lib/seasonSim.ts";
import type { Player } from "../lib/scoring.ts";
import { nudged, resultKey, resultsFrom, teamsIn, type Move } from "../lib/scenario.ts";
import {
  chanceAt, chanceOf, luckOf, pairKey, picksSignature, playoffOdds, playoffRounds, scenarioPath,
  standingsNow, withGames,
  TIE, weekOfPair, winShare,
  type PathOutcome, type PlayoffOdds, type PlayoffRun, type ScenarioPath,
  type Strength, type TeamSeason, type TieOdds,
} from "../lib/seasonStats.ts";
import type { SlateRow } from "../lib/slate.ts";
import { pct } from "./Advice.tsx";
import { Bracket } from "./Bracket.tsx";
import { Skeleton } from "./Reading.tsx";
import { isNflStyle, NFL_DIVISION, NFL_SAYS, NFL_WILD, RulesPanel } from "./RulesPanel.tsx";
import { deciderSays } from "../lib/tiebreaks.ts";
import { ShareButton } from "./ShareButton.tsx";
import {
  layoutPlayoffs, layoutSeasonTable, layoutWhatIf, sharePlayoffs, shareSeasonTable, shareWhatIf,
  whatIfTag,
} from "../lib/shareStats.ts";
import { SeasonCharts } from "./OverTime.tsx";
import { PowerRanks } from "./PowerRanks.tsx";
import { layoutBracket, layoutBracketGames, shareBracket } from "../lib/shareBracket.ts";
import { layoutScenarios, shareScenarios } from "../lib/shareScenarios.ts";
import { layoutStandings, shareStandings, type ClinchTag } from "../lib/shareStandings.ts";
import { ordinal, recordSays } from "./Standings.tsx";
import { asItStands, whatIfSays, WhatIfTrades, type WhatIfState } from "./WhatIf.tsx";
import {
  clinching, mostAGameFrom, type Clinching, type Result, type Standing, type TeamClinch,
} from "../lib/clinching.ts";

interface Props {
  league: League;
  /** the board in this league's terms, for each roster's projection */
  players: Player[];
  /** the week coming up, which is where the season left to play starts */
  coming: number;
  /** the week on screen elsewhere, and its games, if it is the coming one */
  thisWeek?: {
    games: Matchup[];
    rows: Map<string, SlateRow>;
    states: Map<string, GameState> | null;
  } | undefined;
  boardPerCatch?: number | undefined;
  listed: Map<string, Listed>;
  /**
   * The what-if this tab and the trade tab share: trades in it, the
   * league's under review and yours, results picked and your scoring.
   */
  whatIf: WhatIfState;
  /** opens the trade tab, with one of your trades in it to change where one is given */
  onWeighTrade?: ((move?: Move) => void) | undefined;
}

/** how often the season is played out */
const SEASONS = 5000;

/** how many weeks ahead the path runs at most, which is the rest of most seasons */
const PATH_WEEKS = 9;

/** a number of points, to one place */
const pts = (n: number) => n.toFixed(1);

/** where a team sits among the league on one measure, most first */
function rankOf(teams: TeamSeason[], owner: string, by: (t: TeamSeason) => number) {
  const order = [...teams].sort((a, b) => by(b) - by(a));

  return order.findIndex((t) => t.owner === owner) + 1;
}

function Tile(
  { label, value, note }: { label: string; value: string; note?: string },
) {
  return (
    <div class="tile">
      <i>{label}</i>
      <b>{value}</b>
      {/* a note in parts, each kept whole, so a narrow tile breaks it
          between them rather than cutting the last one off */}
      {note && (
        <span class="note">
          {note.split(" · ").flatMap((part, k, all) => k < all.length - 1
            ? [<span key={k} class="nw">{part} ·</span>, " "]
            : [<span key={k} class="nw">{part}</span>])}
        </span>
      )}
    </div>
  );
}

/**
 * Your score each week as a bar, the league's median as a dashed line
 * across them, and the result under each. One colour, since there is one
 * series; the result is written rather than coloured. Tapping a bar says
 * its week in full under the chart.
 */
function Weeks(
  { mine, medians, results, opponents }: {
    mine: (number | null)[];
    medians: number[];
    results: ("W" | "L" | "T" | null)[];
    opponents: (string | null)[];
  },
) {
  const [picked, setPicked] = useState<number | null>(null);
  const top = Math.max(1, ...mine.map((m) => m ?? 0), ...medians) * 1.08;
  const h = 120;
  const y = (v: number) => h - (v / top) * h;
  const at = picked ?? mine.length - 1;

  return (
    <div class="weeks">
      <div class="wchart" role="list">
        {mine.map((score, i) => (
          <button
            key={i}
            role="listitem"
            class={"wbar" + (i === at ? " on" : "")}
            aria-label={`week ${i + 1}: ${score === null ? "no game" : pts(score)}` +
              (results[i] ? `, ${results[i]}` : "")}
            onClick={() => setPicked(i)}
          >
            <span class="col">
              {score !== null && (
                <u style={{ height: `${(score / top) * 100}%` }} />
              )}
              <s style={{ bottom: `${((medians[i] ?? 0) / top) * 100}%` }} />
            </span>
            <em>{results[i] ?? "–"}</em>
            <small>{i + 1}</small>
          </button>
        ))}
        <span class="wgrid" aria-hidden="true" style={{ top: `${y(top / 1.08)}px` }} />
      </div>
      {mine[at] !== undefined && (
        <p class="wsay">
          <b>week {at + 1}</b>
          {mine[at] === null
            ? " no game"
            : <>
                {" "}{pts(mine[at]!)}
                {opponents[at] && <> vs {opponents[at]}</>}
                {results[at] && <> · {results[at] === "W" ? "won" : results[at] === "L" ? "lost" : "tied"}</>}
                {" "}· league median {pts(medians[at] ?? 0)}
              </>}
        </p>
      )}
      <p class="pkey">
        <span><i class="kbar" />you</span>
        <span><i class="kline median" />league median</span>
      </p>
    </div>
  );
}

/** the playoff chance the what-if comes to, and its change from today's */
function WhatNow({ chance, today }: { chance: number; today: number | null }) {
  // from the figures as shown, so two that read the same are level
  const move = today === null ? null : Math.round(chance * 100) - Math.round(today * 100);

  return (
    <p class="whatnow">
      <b>{pct(chance)}</b>
      <span>playoffs</span>
      {today !== null && move !== null && (
        <span class="moved">
          {move === 0 ? "=" : move > 0 ? `+${move}` : `−${-move}`} from {pct(today)}
        </span>
      )}
    </p>
  );
}

/** the shares of seasons the two bands span: the 80% range, and the 50% */
const BANDS = [[0.1, 0.9], [0.25, 0.75]] as const;

/** a way a week can leave you, worth a row only if 1 season in 100 goes that way */
const WORTH_A_ROW = 0.01;

/**
 * Where your playoff chance is likely to go, a week at a time, as this
 * tab would tell it each week. The solid line is the chance itself,
 * which only moves when a picked game is played and ends on the chance
 * with every pick in. The dashed line is the median of the seasons
 * played out, with a darker band where half of them sit and a lighter
 * one for the 80% range. Your own picked games are marked under their week.
 * Tapping a week lists the records you can have by then, how often each
 * happens and what each leaves your chance at.
 */
function PathChart(
  { now, path, coming, marks }: {
    now: number;
    path: PathOutcome[][];
    coming: number;
    /** under each week after now: your picked result, a dot for others' picks */
    marks: (string | null)[];
  },
) {
  const cols = [null, ...path];
  const [tapped, setAt] = useState<number | null>(null);
  const at = Math.min(tapped ?? cols.length - 1, cols.length - 1);
  const W = 340, H = 180, L = 36, R = 58, T = 12, B = 38;
  const step = (W - L - R) / Math.max(1, cols.length - 1);
  const x = (i: number) => L + i * step;
  // with many weeks, every other one is named, counting back from the last
  const named = (i: number) => i === 0 || cols.length <= 7 || (cols.length - 1 - i) % 2 === 0;
  const y = (p: number) => T + (1 - p) * (H - T - B);
  const share = (i: number, s: number) => {
    const col = cols[i];

    return col ? chanceAt(col, s) : now;
  };
  const chance = (i: number) => {
    const col = cols[i];

    return col ? chanceOf(col) : now;
  };
  const line = (at: (i: number) => number) =>
    cols.map((_, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(at(i)).toFixed(1)}`).join("");
  const median = (i: number) => share(i, 0.5);
  const band = ([lo, hi]: readonly [number, number]) => {
    const top = cols.map((_, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(share(i, hi)).toFixed(1)}`);
    const bottom = cols.map((_, i) => `L${x(i).toFixed(1)},${y(share(i, lo)).toFixed(1)}`).reverse();

    return top.join("") + bottom.join("") + "Z";
  };
  const last = cols.length - 1;
  const weekOf = (i: number) => (i === 0 ? "now" : `wk ${coming + i - 1}`);
  const picked = cols[at];
  const ways = (picked ?? [])
    .filter((o) => o.share >= WORTH_A_ROW)
    .sort((a, b) => b.won - a.won);
  const most = Math.max(...ways.map((o) => o.share), 0);

  return (
    <div class="path">
      <svg viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={`your playoff chance after week ${coming + last - 1}: ` +
          `${pct(chance(last))}, median ${pct(median(last))}, 80% range ` +
          `${pct(share(last, 0.1))} to ${pct(share(last, 0.9))}`}>
        {[0, 0.5, 1].map((g) => (
          <g key={g}>
            <line class="pgrid" x1={L} x2={W - R} y1={y(g)} y2={y(g)} />
            <text class="paxis" x={L - 6} y={y(g) + 4} text-anchor="end">{g * 100}%</text>
          </g>
        ))}
        <path class="pband wide" d={band(BANDS[0])} />
        <path class="pband" d={band(BANDS[1])} />
        <line class="pnow" x1={x(at)} x2={x(at)} y1={T} y2={H - B} />
        <path class="pline median" d={line(median)} />
        <path class="pline" d={line(chance)} />
        {cols.map((_, i) => (
          <circle key={"m" + i} class={"pdot" + (i === at ? " on" : "")}
            cx={x(i)} cy={y(chance(i))} r={i === at ? 5 : 4} />
        ))}
        <text class="plabel" x={x(last) + 8} y={y(chance(last)) + 4}>
          {pct(chance(last))}
        </text>
        {cols.map((_, i) => named(i) && (
          <text key={"x" + i} class="paxis" x={x(i)} y={H - 20} text-anchor="middle">
            {weekOf(i)}
          </text>
        ))}
        {marks.map((mark, i) => mark && (
          <text key={"k" + i} class={"pmark" + (mark === "L" ? " lost" : "")}
            x={x(i + 1)} y={H - 4} text-anchor="middle">
            {mark}
          </text>
        ))}
        {/* each week's whole column takes the tap, not just its dot */}
        {cols.map((_, i) => (
          <rect
            key={"t" + i} class="ptap" x={x(i) - Math.min(18, step / 2)} y={0}
            width={Math.min(36, step)} height={H}
            onClick={() => setAt(i)}
          />
        ))}
      </svg>
      <p class="pkey">
        <span><i class="kline" />chance</span>
        <span><i class="kline median" />median</span>
        <span><i class="kband" />50% range</span>
        <span><i class="kband wide" />80% range</span>
      </p>
      <p class="wsay">
        {picked
          ? <>
            <b>wk {coming + at - 1}</b> {pct(chance(at))}
            {" "}· median {pct(median(at))}
            {" "}· 80% range {pct(share(at, 0.1))}–{pct(share(at, 0.9))}
          </>
          : <><b>now</b> {pct(now)}</>}
      </p>
      {ways.length > 0 && (
        <table class="ways">
          <thead>
            <tr><th>from here</th><th>how likely</th><th>playoffs</th></tr>
          </thead>
          <tbody>
            {ways.map((o) => (
              <tr key={o.won}>
                <td>
                  {o.won}–{o.played - o.won - o.tied}{o.tied ? `–${o.tied}` : ""}
                </td>
                <td>
                  <span class="wlik">
                    <span class="obar"><u style={{ width: `${(o.share / most) * 100}%` }} /></span>
                    {pct(o.share)}
                  </span>
                </td>
                <td><b>{pct(o.playoffs)}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/**
 * The games still to come, a week at a time, where tapping a side says
 * it wins. Tapping it again takes the pick back. Every chance on the tab
 * is played out again with the picks in place.
 */
function Picker(
  { toCome, coming, mine, forced, onPick, standing, onHold }: {
    toCome: [string, string][][];
    coming: number;
    mine: string;
    forced: Map<string, string>;
    onPick: (week: number, a: string, b: string, winner: string) => void;
    /** this week's games under way, each to whoever leads now, once any has kicked off */
    standing: Map<string, string>;
    /** picks this week's games as they stand, or takes those picks back */
    onHold: (hold: boolean) => void;
  },
) {
  const [w, setW] = useState(0);
  const pairs = toCome[w] ?? [];
  // held when every game under way is picked for whoever leads it now
  const held = standing.size > 0 &&
    [...standing].every(([key, winner]) => forced.get(key) === winner);
  const picksIn = (week: number) =>
    (toCome[week] ?? []).filter(([a, b]) => forced.has(pairKey(week, a, b))).length;

  return (
    <div class="picker">
      <div class="chips" role="tablist">
        {toCome.map((_, i) => (
          <button
            key={i} role="tab" aria-selected={i === w}
            class={i === w ? "on" : ""} onClick={() => setW(i)}
          >
            wk {coming + i}{picksIn(i) ? ` · ${picksIn(i)}` : ""}
          </button>
        ))}
      </div>
      {w === 0 && standing.size > 0 && (
        <button
          class={"hold" + (held ? " on" : "")} aria-pressed={held}
          onClick={() => onHold(!held)}
        >
          {held ? "✓ " : ""}if current scores hold
          <span class="hint">
            {" "}· {standing.size === pairs.length
              ? "every game"
              : `${standing.size} of ${pairs.length} games under way`} to whoever leads now
          </span>
        </button>
      )}
      <ul class="picks">
        {pairs.map(([a, b]) => {
          const key = pairKey(w, a, b);
          const won = forced.get(key);
          const tied = won === TIE;
          const side = (who: string) => (
            <button
              class={"side" + (won === who ? " on" : "") + (won && won !== who ? " off" : "") +
                (who === mine ? " mine" : "")}
              aria-pressed={won === who}
              onClick={() => onPick(w, a, b, who)}
            >
              {who}
            </button>
          );

          return (
            <li key={key} class={a === mine || b === mine ? "yours" : ""}>
              {side(a)}
              {/* the v between them calls it a tie, and takes the tie back */}
              <button
                class={"v" + (tied ? " on" : "")}
                aria-pressed={tied}
                aria-label={`${a} and ${b} tie`}
                onClick={() => onPick(w, a, b, TIE)}
              >
                {tied ? "tie" : "v"}
              </button>
              {side(b)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * What is settled and what the coming week can settle: the teams that
 * have clinched or are out, then each team's result that would do it.
 */
/** the tab's panes, in the order a swipe moves through them */
type Pane = "chances" | "standings" | "bracket" | "whatif" | "teams";

const PANES: { id: Pane; label: string }[] = [
  { id: "chances", label: "chances" },
  { id: "standings", label: "standings" },
  { id: "bracket", label: "bracket" },
  { id: "whatif", label: "what if" },
  { id: "teams", label: "season" },
];

/** the row of panes, held at the top while the pane under it scrolls */
function PaneTabs(props: { pane: Pane; onPane: (pane: Pane) => void; hasBracket: boolean }) {
  return (
    <div class="stabs">
      <div class="seg" role="tablist" aria-label="stats">
        {PANES.filter((p) => p.id !== "bracket" || props.hasBracket).map((p) => (
          <button
            key={p.id} role="tab" aria-selected={p.id === props.pane}
            class={p.id === props.pane ? "on" : ""}
            onClick={() => {
              tick();
              props.onPane(p.id);
            }}
          >
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** a team's clinch so far, in a word, the best it has */
function clinchTag(t: TeamClinch | undefined): ClinchTag | null {
  if (!t) {
    return null;
  }

  return t.bye === "clinched" ? "bye"
    : t.division === "clinched" ? "div"
    : t.playoffs === "clinched" ? "in"
    : t.playoffs === "out" ? "out"
    : null;
}

/**
 * Each division's table: the record now, and across the simulated seasons
 * the wins each team ends on, how often it takes the division and how
 * often it makes the playoffs. A team opens to how its ties went and what
 * this week can settle for it.
 */
function DivisionTables(props: {
  odds: PlayoffOdds[];
  divisions: { id: number; name: string }[];
  divisionOf: Map<string, number> | undefined;
  records: Map<string, { wins: number; losses: number; ties: number }>;
  pf: Map<string, number>;
  clinches: Clinching | null;
  mine: string;
  playoffTeams: number;
  rule: string;
  /** the coming week, so a scenario can say which week a result is in */
  coming: number;
  /** the league's name and the what-if, for the pictures for the league chat */
  league: string;
  whatIf: string | undefined;
}) {
  const [open, setOpen] = useState<string | null>(props.mine);
  const byDivision = props.divisions.length > 1 && props.divisionOf;
  const groups = byDivision
    ? props.divisions.map((d) => ({
      name: d.name,
      teams: props.odds.filter((o) => props.divisionOf!.get(o.owner) === d.id),
    }))
    : [{ name: "the league", teams: props.odds }];
  const clinchOf = new Map((props.clinches?.teams ?? []).map((t) => [t.owner, t]));

  return (
    <>
      <div class="sectionhead">
        <h2>standings</h2>
        <ShareButton
          label="share"
          onShare={() => shareStandings(layoutStandings({
            league: props.league, week: props.coming, whatIf: props.whatIf, rule: props.rule,
            seasons: SEASONS, byDivision: Boolean(byDivision),
            groups: groups.map((g) => ({
              name: g.name,
              teams: g.teams.map((o) => {
                const record = props.records.get(o.owner);

                return {
                  name: o.owner, record: record ? recordSays(record) : "–",
                  wins: o.wins, division: o.division, playoffs: o.playoffs,
                  tag: clinchTag(clinchOf.get(o.owner)), mine: o.owner === props.mine,
                };
              }),
            })),
          }))}
        />
      </div>
      <p class="hint">
        {props.rule}. Projected wins and chances from the simulated seasons. Tags: clinched a
        bye, the division or a spot; out. Tap a team for how it gets in.
      </p>
      {groups.map((g) => (
        <section key={g.name} class="dtable">
          <div class="drow dhead">
            <span>{g.name}</span><span>now</span><span>proj W</span>
            {byDivision && <span>div</span>}
            <span>playoffs</span>
          </div>
          {[...g.teams]
            .sort((x, y) => (y.division ?? 0) - (x.division ?? 0) || y.playoffs - x.playoffs
              || y.wins - x.wins)
            .map((o) => {
              const record = props.records.get(o.owner);
              const clinch = clinchOf.get(o.owner);
              const tag = clinchTag(clinch);
              const isOpen = open === o.owner;

              return (
                <Fragment key={o.owner}>
                  <button
                    class={"drow" + (o.owner === props.mine ? " on" : "") + (isOpen ? " open" : "")}
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : o.owner)}
                  >
                    <span class="dname">
                      {o.owner}
                      {tag && <i class={"dtag " + tag}>{tag}</i>}
                    </span>
                    <span>{record ? recordSays(record) : ""}</span>
                    <span>{o.wins.toFixed(1)}</span>
                    {byDivision && <span>{pct(o.division ?? 0)}</span>}
                    <b>{pct(o.playoffs)}</b>
                  </button>
                  {isOpen && (
                    <TeamScenarios
                      owner={o.owner}
                      clinch={clinch}
                      clinches={props.clinches}
                      ties={o.ties}
                      coming={props.coming}
                      pf={props.pf}
                      league={props.league}
                      mine={props.mine}
                      whatIf={props.whatIf}
                    />
                  )}
                </Fragment>
              );
            })}
        </section>
      ))}
    </>
  );
}

/**
 * Every team's chance with the what-if in place, and how far each moved
 * from things as they stand, so a pick shows what it does to everybody.
 */
function Moves(props: { odds: PlayoffOdds[]; baseline: PlayoffRun | null; mine: string; picked: boolean }) {
  const before = new Map((props.baseline?.odds ?? []).map((o) => [o.owner, o.playoffs]));

  return (
    <div class="moves">
      <h3 class="wisub">{props.picked ? "playoff chances with this what-if" : "playoff chances as it stands"}</h3>
      <div class="mgrid">
        {[...props.odds].sort((a, b) => b.playoffs - a.playoffs || b.wins - a.wins).map((o) => {
          const was = before.get(o.owner);
          const moved = props.picked && was !== undefined ? Math.round((o.playoffs - was) * 100) : 0;

          return (
            <div key={o.owner} class={"mrow" + (o.owner === props.mine ? " on" : "")}>
              <span class="mname">{o.owner}</span>
              <b>{pct(o.playoffs)}</b>
              <span class={"mmove" + (moved > 0 ? " up" : moved < 0 ? " down" : "")}>
                {moved ? `${moved > 0 ? "+" : "−"}${Math.abs(moved)}` : ""}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** the scenarios a team shows before "show all" */
const SHOWN_SCENARIOS = 3;

/** one result in a scenario: "Kaifeng beats Tarpstone", with its week where more than one is left */
function ResultChip({ result, coming, weeks, owner }: {
  result: Result; coming: number; weeks: boolean; owner: string;
}) {
  return (
    <span class={"res" + (result.winner === owner ? " own" : result.loser === owner ? " ownl" : "")}>
      <b>{result.winner}</b> beats {result.loser}
      {weeks && <small>wk {coming + result.week}</small>}
    </span>
  );
}

/**
 * How one team gets in: each scenario a row of the results it takes, the
 * ones that do it whatever the points first, then the ones that also need
 * points. Under it, a line on how often a tiebreaker settled its spot.
 */
function TeamScenarios(props: {
  owner: string;
  clinch: TeamClinch | undefined;
  clinches: Clinching | null;
  ties: TieOdds | undefined;
  coming: number;
  pf: Map<string, number>;
  league: string;
  mine: string;
  /** the what-if in place, under which the ties line is left off the picture */
  whatIf: string | undefined;
}) {
  const found = useMemo(
    () => props.clinches?.scenariosFor?.(props.owner) ?? null,
    [props.clinches, props.owner]);
  const [all, setAll] = useState(false);
  const weeks = found
    ? new Set([...found.sure, ...found.onPoints].flat().map((r) => r.week)).size > 1
    : false;
  const list = (scenarios: Result[][]) => (
    <ol class="scen">
      {scenarios.slice(0, all ? scenarios.length : SHOWN_SCENARIOS).map((results, k) => (
        <li key={k}>
          {results.map((r) => (
            <ResultChip key={r.winner + r.loser + r.week} result={r} coming={props.coming} weeks={weeks} owner={props.owner} />
          ))}
        </li>
      ))}
    </ol>
  );
  const hidden = found
    ? Math.max(0, found.sure.length - SHOWN_SCENARIOS) + found.onPoints.length
    : 0;
  const t = props.ties;

  return (
    <div class="dwhy">
      {props.clinch?.playoffs === "clinched" && <p class="scenhead">In the playoffs no matter what.</p>}
      {props.clinch?.playoffs === "out" && <p class="scenhead">Out of the playoffs no matter what.</p>}
      {found && found.sure.length > 0 && (
        <>
          <p class="scenhead">In if any of these happen</p>
          {list(found.sure)}
        </>
      )}
      {found && all && found.onPoints.length > 0 && (
        <>
          <p class="scenhead">In if these happen and you win on points</p>
          {list(found.onPoints)}
        </>
      )}
      {hidden > 0 && (
        <button class="pill scenmore" onClick={() => setAll(!all)}>
          {all ? "show fewer" : `show all ${found!.sure.length + found!.onPoints.length} ways in`}
        </button>
      )}
      {found && !found.sure.length && found.onPoints.length > 0 && !all && (
        <p class="scenhead">Only in by winning on points</p>
      )}
      {found && !found.sure.length && !found.onPoints.length && (
        <p class="scenhead">No way in.</p>
      )}
      {!props.clinches?.worked && <p class="scenhead">Too many games left to list every scenario.</p>}
      {found && found.onPoints.length > 0 && found.pointsWith.length > 0 && (
        <p class="scenpts">
          If it comes down to points, {props.owner}{" "}
          {found.pointsWith.slice(0, 3).map((rival, k) => {
            const gap = (props.pf.get(rival) ?? 0) - (props.pf.get(props.owner) ?? 0);

            return (
              <Fragment key={rival}>
                {k > 0 && (k === Math.min(found.pointsWith.length, 3) - 1 ? " and " : ", ")}
                {gap > 0 ? "trails " : "leads "}<b>{rival}</b> by {Math.abs(gap).toFixed(0)}
              </Fragment>
            );
          })}
          .
        </p>
      )}
      {t && (t.won >= 0.005 || t.lost >= 0.005) && (
        <p class="scentie">
          {t.won >= 0.005 && <>Won a tiebreak for a spot in {pct(t.won)} of seasons</>}
          {t.won >= 0.005 && t.lost >= 0.005 && ", "}
          {t.lost >= 0.005 && <>{t.won >= 0.005 ? "lost" : "Lost"} one in {pct(t.lost)}{t.won < 0.005 && " of seasons"}</>}
          {t.by[0] && <>, mostly on {deciderSays(t.by[0].by)}</>}.
        </p>
      )}
      <ShareButton
        label="share"
        onShare={() => shareScenarios(layoutScenarios({
          league: props.league, week: props.coming, team: props.owner, mine: props.mine,
          clinch: props.clinch, scenarios: found, worked: Boolean(props.clinches?.worked),
          pf: props.pf,
          // the ties come from the seasons played out, which a what-if changes
          ...(props.whatIf ? {} : { ties: props.ties }),
        }))}
      />
    </div>
  );
}

/**
 * The ties that settle playoff spots across the simulated seasons, a row
 * a team: how often it got in on one, how often it missed on one, and the
 * tiebreaker that settled it most.
 */
function TiesInSims(props: { odds: PlayoffOdds[]; mine: string; seasons: number }) {
  const shown = props.odds
    .filter((o) => o.ties && o.ties.won + o.ties.lost >= 0.005)
    .sort((x, y) => (y.ties!.won + y.ties!.lost) - (x.ties!.won + x.ties!.lost));

  if (!shown.length) {
    return null;
  }

  return (
    <section class="dtable tietable">
      <div class="drow dhead">
        <span>tiebreaks</span><span>won</span><span>lost</span><span>decided by</span>
      </div>
      {shown.map((o) => (
        <div key={o.owner} class={"drow" + (o.owner === props.mine ? " on" : "")}>
          <span class="dname">{o.owner}</span>
          <span>{o.ties!.won >= 0.005 ? pct(o.ties!.won) : "–"}</span>
          <span>{o.ties!.lost >= 0.005 ? pct(o.ties!.lost) : "–"}</span>
          <span class="dby">{o.ties!.by[0] ? deciderSays(o.ties!.by[0].by) : ""}</span>
        </div>
      ))}
      <p class="tiecap">
        How often each team tied for a playoff spot and won or lost the
        tiebreaker, over {props.seasons.toLocaleString()} simulated seasons.
      </p>
    </section>
  );
}

export function Stats(props: Props) {
  const { league, players, coming } = props;
  const { scenario, world, onScenario } = props.whatIf;
  // the rosters after the trades in the what-if, where any went in
  const moved = world.applied.length > 0;
  const {
    weeks, trouble, played, season, strength, weekly, setup, lastRegular, standing, decided, positionOf,
  } = useSeasonSim({
    league, players, coming, listed: props.listed,
    rosters: moved ? world.league.allRosters : undefined,
  });

  /** this week's games with their odds, where the week on screen is this one */
  const thisWeekAsItStands = useMemo(() => liveWeek({
    week: props.thisWeek, players, coming, pays: league.pays, boardPerCatch: props.boardPerCatch,
  }), [props.thisWeek, players, coming, league.pays, props.boardPerCatch]);

  /**
   * This week's odds come from the lineups as they stand, so a team a
   * trade in the what-if changes plays its week from its new roster
   * instead, like every week after it.
   */
  const thisWeek = useMemo(
    () => leavingOut(thisWeekAsItStands, world.applied.flatMap((m) => teamsIn(m))),
    [thisWeekAsItStands, world.applied]);

  /**
   * Results somebody has picked, by each week's place from the coming
   * one, and how you think your team will score. Both live in the
   * what-if, so the trade tab weighs a trade with them in place.
   */
  const forced = useMemo(
    () => resultsFrom(scenario.results, coming), [scenario.results, coming]);
  // this week's games under way, as they stand, for the picker's "if current scores hold"
  const leading = useMemo(() => ifScoresHold(thisWeek), [thisWeek]);
  const nudge = scenario.nudge;
  const setNudge = (next: number) => onScenario({ ...scenario, nudge: next });
  // whether anything here is other than as things stand
  const inWhatIf = forced.size > 0 || nudge !== 0 || moved;

  /** the pairings of every week left, this one first, and the table now */
  /**
   * How this league decides its playoffs, kept per league: the league's
   * own settings until the reader changes them.
   */
  const [rules, setRulesNow] = useState<PlayoffRules>(() =>
    readRules(stored(rulesKey(league), null), league));
  const [showRules, setShowRules] = useState(false);
  /**
   * The bracket, open on its own once the regular season is down to its
   * last three weeks, when who you are likely to meet is the question,
   * and behind a tap before that.
   */
  /** which of the tab's panes is showing, kept between visits */
  const [pane, setPaneTo] = useState<Pane>(() => stored<Pane>("statsPane", "chances"));
  const setPane = (next: Pane) => {
    setPaneTo(next);
    keep("statsPane", next);
  };
  /**
   * Where a touch began, so a sideways swipe moves to the next pane. A
   * touch on something that scrolls or slides sideways itself is left
   * to it.
   */
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swipeFrom = (e: TouchEvent) => {
    const on = e.target as HTMLElement | null;
    const touch = e.touches[0];

    swipe.current = touch && !on?.closest(".scroll, input, .picker, .wrows, .otpick, .otlines")
      ? { x: touch.clientX, y: touch.clientY }
      : null;
  };
  const swipeTo = (e: TouchEvent) => {
    const from = swipe.current;
    const touch = e.changedTouches[0];

    swipe.current = null;

    if (!from || !touch) {
      return;
    }

    const dx = touch.clientX - from.x;
    const dy = touch.clientY - from.y;

    if (Math.abs(dx) < 70 || Math.abs(dx) < 2 * Math.abs(dy)) {
      return;
    }

    const order = PANES.map((p) => p.id).filter((id) => id !== "bracket" || Boolean(run?.games && rounds > 0));
    const next = order[order.indexOf(pane) + (dx < 0 ? 1 : -1)];

    if (next) {
      tick();
      setPane(next);
    }
  };

  useEffect(() => {
    setRulesNow(readRules(stored(rulesKey(league), null), league));
  }, [league.provider, league.leagueId]);

  const setRules = (next: PlayoffRules) => {
    setRulesNow(next);
    keep(rulesKey(league), next);
  };
  const divisionOf = useMemo(() => new Map(league.allRosters
    .filter((r) => typeof r.division === "number")
    .map((r) => [r.owner, r.division!])), [league]);
  const divisionCount = league.divisions?.length ?? 0;

  /**
   * Each week still to play, with whoever is expected to be fit for it,
   * and the playoff rounds after them, which give the bye and the title.
   */
  const rounds = playoffRounds(rules.teams);

  /**
   * Who has clinched what, worked out once the games left are few enough
   * to try every way they can go. It takes the best part of a second on a
   * phone, so the page draws first and the clinches arrive after.
   */
  const [clinches, setClinches] = useState<Clinching | null>(null);
  // this week's games already over, which change a few times a week rather than every tick
  const overKey = (thisWeekAsItStands ?? []).filter((g) => g.final)
    .map((g) => `${g.a}|${g.b}|${g.points.join("|")}`).join(";");
  const over = useMemo(() => (thisWeekAsItStands ?? []).filter((g) => g.final), [overKey]);
  /**
   * For the ways in, a game under way that can no longer turn, by the
   * odds, counts as over too: one side up sixty with a player left is
   * not a result worth listing in every scenario.
   */
  const settledKey = (thisWeekAsItStands ?? [])
    .filter((g) => g.final || (g.started && (g.odds >= 0.999 || g.odds <= 0.001)))
    .map((g) => `${g.a}|${g.b}|${g.points.join("|")}|${(g.stillToCome ?? []).map(Math.round).join("|")}`)
    .join(";");
  const settledNow = useMemo(() => (thisWeekAsItStands ?? [])
    // as it stands: the side that can no longer lose is the side ahead
    .filter((g) => g.final || (g.started && (g.odds >= 0.999 || g.odds <= 0.001))),
  [settledKey]);

  useEffect(() => {
    setClinches(null);

    if (!setup) {
      return;
    }

    const soon = setTimeout(() => setClinches(clinching({
      table: setup.table, toCome: setup.toCome, playoffTeams: rules.teams,
      byes: rounds ? 2 ** rounds - Math.min(rules.teams, setup.table.length) : 0,
      rules, divisionOf, mostAGame: mostAGameFrom(season.map((t) => t.weekly)),
      over: settledNow,
    })), 50);

    return () => clearTimeout(soon);
  }, [setup, rules, divisionOf, rounds, season, settledNow]);

  const { byWeek, bracket } = useMemo(
    () => splitAtPlayoffs(weekly, coming, lastRegular, rounds),
    [weekly, coming, lastRegular, rounds]);

  /** your team scoring what you think it will, everybody else as projected */
  const adjusted = useMemo(() => {
    const mine = (s: Map<string, Strength>) => nudged(s, league.team, nudge);

    return nudge
      ? { strength: mine(strength), byWeek: byWeek.map(mine), bracket: bracket.map(mine) }
      : { strength, byWeek, bracket };
  }, [strength, byWeek, bracket, nudge, league.team]);
  /** the league as it stands, before any trade in the what-if */
  const asProjected = useMemo(() => {
    const split = splitAtPlayoffs(standing.weekly, coming, lastRegular, rounds);

    return { strength: standing.strength, byWeek: split.byWeek, bracket: split.bracket };
  }, [standing, coming, lastRegular, rounds]);

  const playOut = (
    picks: Map<string, string>, draws: number, using = adjusted, live = thisWeek,
  ) => setup
    ? playoffOdds({
      table: setup.table,
      weeks: setup.toCome,
      strength: using.strength,
      byWeek: using.byWeek,
      bracket: using.bracket,
      ...(rules.reseed ? { reseed: true } : {}),
      ...(decided.length ? { decided } : {}),
      playoffTeams: rules.teams,
      rules,
      divisionOf,
      ...(live ? { thisWeek: live } : {}),
      mine: league.team,
      draws,
      forced: picks,
    })
    : null;

  /**
   * Seasons already played out for the table as it stands, by their
   * picks, so taking a pick back, or picking a later week, does not play
   * again what is already known. A new table or new strengths start over.
   */
  const runs = useMemo(
    () => new Map<string, PlayoffRun>(),
    [setup, adjusted, league, thisWeek, rules, divisionOf, decided],
  );

  const run = useMemo(() => {
    const key = picksSignature(forced);
    const known = runs.get(key);

    if (known || !setup) {
      return known ?? null;
    }

    const fresh = playOut(forced, SEASONS)!;

    runs.set(key, fresh);
    return fresh;
  }, [runs, forced]);

  /**
   * Your chance as things stand: no trade, nothing picked and your
   * scoring as projected. A trade still under review is a what-if until
   * it goes through, so this is the figure it is measured against.
   */
  const baseline = useMemo(
    () => playOut(new Map(), SEASONS, asProjected, thisWeekAsItStands),
    [setup, asProjected, league, thisWeekAsItStands, rules, divisionOf, decided]);
  const today = baseline?.odds.find((o) => o.owner === league.team)?.playoffs ?? null;

  /**
   * Your chance week by week as the tab would tell it if the season goes
   * as picked. With nothing picked the run above already holds it; with
   * picks it is played again a week at a time just after the tap, so the
   * tap answers at once and the path follows.
   */
  const [path, setPath] = useState<ScenarioPath | null>(null);

  useEffect(() => {
    if (!setup || !run) {
      setPath(null);
      return;
    }

    const now = () => scenarioPath({
      forced,
      weeks: Math.min(setup.toCome.length, PATH_WEEKS),
      mine: league.team,
      // as many seasons as the run above, so today with nothing picked
      // is the same figure it shows before anything is
      playOut: (picks) => playOut(picks, SEASONS)!,
      runs,
    });

    if (!forced.size) {
      setPath(now());
      return;
    }

    const soon = setTimeout(() => setPath(now()), 0);

    return () => clearTimeout(soon);
  }, [setup, run, forced, league.team, runs]);

  /** under each week of the path, how your own game was picked */
  const marks = useMemo(() => {
    if (!setup || !path) {
      return [];
    }

    return path.cols.map((_, w) => {
      const pair = setup.toCome[w]?.find((p) => p.includes(league.team));
      const mine = pair && forced.get(pairKey(w, pair[0], pair[1]));

      if (mine) {
        return mine === TIE ? "T" : mine === league.team ? "W" : "L";
      }

      return [...forced.keys()].some((key) => weekOfPair(key) === w) ? "•" : null;
    });
  }, [setup, path, forced, league.team]);

  if (trouble) {
    return <p class="hint">{trouble}</p>;
  }

  if (!weeks) {
    return <Skeleton saying="reading every week of the season" cards={3} />;
  }

  const me = season.find((t) => t.owner === league.team);
  const myOdds = run?.odds.find((o) => o.owner === league.team);
  const playoffTeams = rules.teams;
  // the bracket is played where the playoff weeks fall inside the season
  const hasTitle = Boolean(run?.odds.some((o) => o.champion !== undefined));
  const hasBye = Boolean(run?.odds.some((o) => o.bye !== undefined));
  // the table as it stands, ranked by the league's own tiebreakers
  const now = setup
    ? standingsNow({
      // this week's games that are over count, as they finished
      table: withGames(setup.table, over), playoffTeams: rules.teams, rules, divisionOf,
      divisionNames: new Map((league.divisions ?? []).map((d) => [d.id, d.name])),
    })
    : null;
  const ranked = now?.order ?? null;
  // each team's record with this week's finished games in it
  const recordsNow = new Map(season.map((t) => {
    let { wins, losses, ties } = t;

    for (const g of over) {
      const at = g.a === t.owner ? 0 : g.b === t.owner ? 1 : -1;

      if (at >= 0) {
        const gap = at === 0 ? g.points[0] - g.points[1] : g.points[1] - g.points[0];

        if (gap > 0) {
          wins++;
        } else if (gap < 0) {
          losses++;
        } else {
          ties++;
        }
      }
    }

    return [t.owner, { wins, losses, ties }];
  }));
  // each team's points for with this week's games as they stand
  const pfNow = new Map(season.map((t) => {
    const g = (thisWeekAsItStands ?? []).find((x) => x.a === t.owner || x.b === t.owner);
    const extra = g ? g.points[g.a === t.owner ? 0 : 1] : 0;

    return [t.owner, t.pf + extra];
  }));
  const placed = ranked
    ? ranked.flatMap((owner) => season.filter((t) => t.owner === owner))
    : [...season].sort((a, b) => (b.wins + b.ties / 2) - (a.wins + a.ties / 2) || b.pf - a.pf);
  const medians = played.map(({ games }) => {
    const all = games.flatMap((g) => g.sides.map((s) => s.points)).sort((a, b) => a - b);
    const mid = Math.floor(all.length / 2);

    return all.length ? (all.length % 2 ? all[mid]! : (all[mid - 1]! + all[mid]!) / 2) : 0;
  });
  const mineOf = played.map(({ games }) => {
    for (const g of games) {
      const at = g.sides.findIndex((s) => s.owner === league.team);

      if (at >= 0) {
        const mine = g.sides[at]!;
        const them = g.sides[1 - at]!;

        return {
          score: mine.points,
          against: them.owner,
          result: mine.points > them.points ? "W" as const
            : mine.points < them.points ? "L" as const : "T" as const,
        };
      }
    }

    return null;
  });

  const shownPane: Pane = pane === "bracket" && !(run?.games && rounds > 0) ? "chances" : pane;

  // what a share picture says the what-if is, so it is never taken for the real odds
  const whatIfTagged = inWhatIf
    ? whatIfTag({ trades: world.applied.length, picks: forced.size, nudge })
    : undefined;
  // the bracket as its pictures take it: the pane's figures and today's seeds
  const bracketShare = run?.games && rounds > 0
    ? {
      league: league.name, week: coming, whatIf: whatIfTagged, odds: run.odds,
      games: run.games, rounds, playoffTeams, reseed: Boolean(rules.reseed),
      mine: league.team, seeds: now?.seeds, final: coming > lastRegular, seasons: SEASONS,
    }
    : null;

  return (
    <>

      {/* the headline: where you stand and your chances, above every pane */}
      {me && (
        <section class="statcard compact" aria-label="your season">
          <div class="shead">
            <b>{league.team}</b>
            <span>
              {recordSays(recordsNow.get(me.owner) ?? me)} · {ordinal(placed.findIndex((t) => t.owner === me.owner) + 1)}
            </span>
          </div>
          <div class="tiles key">
            {myOdds && (
              <Tile
                label="playoffs"
                value={pct(myOdds.playoffs)}
                {...(run?.ifWin != null && run.ifLose != null
                  ? { note: `win ${pct(run.ifWin)} · lose ${pct(run.ifLose)}` }
                  : {})}
              />
            )}
            {myOdds?.division !== undefined && (
              <Tile label="division" value={pct(myOdds.division)} />
            )}
            {myOdds?.champion !== undefined
              ? <Tile label="title" value={pct(myOdds.champion)} />
              : <Tile label="points for" value={pts(me.pf)} />}
          </div>
          {inWhatIf && <p class="hint whatifnote">with the what-if in place</p>}
        </section>
      )}

      {run && (
        <PaneTabs pane={shownPane} onPane={setPane} hasBracket={Boolean(run.games && rounds > 0)} />
      )}

      <div class="spanes" onTouchStart={swipeFrom} onTouchEnd={swipeTo}>
      {run && shownPane === "chances" && (
        <div class="srace rhythm">

          {/* every table here goes to the league chat as a picture, since
              the playoff race is the one thing the whole league argues over */}
          <div class="sectionhead">
            <h2>
              playoff chances
              {inWhatIf && <span class="tag">what if</span>}
            </h2>
            <div class="headbtns">
            <button
              class="pill" aria-expanded={showRules}
              onClick={() => setShowRules((was) => !was)}
            >
              playoff rules
            </button>
            <ShareButton
              label="share"
              onShare={() => sharePlayoffs(layoutPlayoffs({
                league: league.name,
                week: coming,
                playoffTeams,
                rule: rulesSay(rules, divisionCount),
                ...(whatIfTagged ? { whatIf: whatIfTagged } : {}),
                teams: run.odds.map((o) => {
                  const team = season.find((t) => t.owner === o.owner);

                  return {
                    name: o.owner,
                    record: team ? recordSays(team) : "0-0",
                    wins: o.wins,
                    odds: o.playoffs,
                    bye: hasBye ? o.bye : undefined,
                    champion: hasTitle ? o.champion : undefined,
                    division: o.division,
                    mine: o.owner === league.team,
                  };
                }),
              }))}
            />
            </div>
          </div>
          {showRules && (
            <RulesPanel
              league={league} rules={rules} onRules={setRules}
              onDone={() => setShowRules(false)}
            />
          )}
          {/* Sleeper does not say how a league breaks ties, so where nobody
              has set them the odds go by points for alone, which is seldom
              how a league with divisions does it: say so, with the fix a tap away */}
          {divisionCount > 1 && !isNflStyle(rules) && !rules.wildTies && !showRules && (
            <div class="tieprompt">
              <p>
                Ties are broken by <b>{rules.ties.map((t) => TIE_SAYS[t]).join(", ") || "a coin"}</b>.
                Sleeper doesn't share a league's tiebreakers, so set yours.
              </p>
              <div class="tiebtns">
                <button
                  class="act"
                  onClick={() => setRules({ ...rules, divisions: true, ties: [...NFL_DIVISION], wildTies: [...NFL_WILD] })}
                >
                  Use NFL-style tiebreakers
                </button>
                <button class="pill" onClick={() => setShowRules(true)}>Set them by hand</button>
              </div>
              <p class="rsrc">{NFL_SAYS}</p>
            </div>
          )}
          {/* a pending trade counts without anybody asking, so the table
              says what it includes and how to change it */}
          {inWhatIf && (
            <p class="hint scenario">
              includes {whatIfSays(league, props.whatIf)}{" "}
              <button
                class="textbtn"
                onClick={() => setPane("whatif")}
              >
                change
              </button>
            </p>
          )}
          <div class={"odds-list" + (hasTitle ? " with-title" : "") + (hasBye ? " with-bye" : "")}>
            {hasTitle && (
              <div class="orow ohead">
                <span /><span /><span class="ospace" />
                <b title="how often the team makes the playoffs">playoffs</b>
                {hasBye && <b title="how often the team is a top seed and sits out the first round">bye</b>}
                <b title="how often the team wins the title">title</b>
              </div>
            )}
            {[...run.odds].sort((a, b) => b.playoffs - a.playoffs || b.wins - a.wins)
              .map((o, i) => {
                const team = season.find((t) => t.owner === o.owner);

                return (
                  <Fragment key={o.owner}>
                  {i === playoffTeams && (
                    <div class="ocut">
                      <span>{rulesSay(rules, divisionCount)}</span>
                    </div>
                  )}
                  <div class={"orow" + (o.owner === league.team ? " on" : "")}>
                    <span class="onm">{o.owner}</span>
                    <span class="orec">
                      <span class="ow">{team ? recordSays(team) : "0-0"}</span>
                      <small>
                        {o.wins.toFixed(1)} proj W
                        {o.division !== undefined && ` · div ${pct(o.division)}`}
                      </small>
                    </span>
                    <span class="obar" aria-hidden="true">
                      <u style={{ width: `${o.playoffs * 100}%` }} />
                    </span>
                    <b>{pct(o.playoffs)}</b>
                    {hasBye && <span class="oodd">{pct(o.bye ?? 0)}</span>}
                    {hasTitle && <span class="oodd">{pct(o.champion ?? 0)}</span>}
                  </div>
                  </Fragment>
                );
              })}
          </div>
          <p class="hint onote" title={HOW_ODDS_WORK_IN_FULL}>
            {SEASONS.toLocaleString()} simulated seasons. {HOW_ODDS_WORK}
          </p>
        </div>
      )}

      {run && shownPane === "standings" && (
        <div class="sstand rhythm">
          {/* the power rankings head the pane, since the tab bar has no
              room on a phone for a pane of their own */}
          <PowerRanks
            league={league}
            played={played}
            weeks={weeks}
            lastRegular={lastRegular}
            positionOf={positionOf}
            season={season}
            odds={run.odds}
            whatIf={inWhatIf}
          />
          <DivisionTables
            odds={run.odds}
            divisions={league.divisions ?? []}
            divisionOf={divisionOf}
            records={recordsNow}
            pf={pfNow}
            clinches={clinches}
            mine={league.team}
            playoffTeams={playoffTeams}
            rule={rulesSay(rules, divisionCount)}
            coming={coming}
            league={league.name}
            whatIf={whatIfTagged}
          />
          {/* the ties that settled playoff spots in the simulated seasons,
              on their final records, picks included */}
          <TiesInSims odds={run.odds} mine={league.team} seasons={SEASONS} />
        </div>
      )}

      {run && shownPane === "bracket" && run.games && rounds > 0 && (
        <div class="sbracket rhythm">
          <div class="sectionhead">
            <h2>
              the bracket
              {inWhatIf && <span class="tag">what if</span>}
            </h2>
            <ShareButton
              label="share"
              onShare={() => bracketShare && shareBracket(layoutBracket(bracketShare))}
            />
          </div>
          <Bracket
                  odds={run.odds}
                  games={run.games}
                  rounds={rounds}
                  playoffTeams={playoffTeams}
                  reseed={Boolean(rules.reseed)}
                  mine={league.team}
                  seeds={now?.seeds}
                  final={coming > lastRegular}
                  onShareGames={() => bracketShare && shareBracket(layoutBracketGames(bracketShare))}
                />
        </div>
      )}

      {run && shownPane === "whatif" && (
        <>
          {setup && path && path.cols.length > 0 ? (
            <div class="swhatif rhythm" id="whatif">
              <div class="sectionhead">
                <h2>what if</h2>
                {inWhatIf && (
                  <div class="headbtns">
                  <button class="textbtn" onClick={() => onScenario(asItStands(league, scenario))}>
                    reset
                  </button>
                  <ShareButton
                    label="share"
                    onShare={() => shareWhatIf(layoutWhatIf({
                      league: league.name, week: coming, whatIf: whatIfTagged ?? "",
                      picks: forced, tie: TIE, trades: world.applied.map((m) => teamsIn(m)),
                      mine: league.team, nudge, seasons: SEASONS,
                      teams: run.odds.map((o) => ({
                        name: o.owner, after: o.playoffs, wins: o.wins,
                        before: baseline?.odds.find((b) => b.owner === o.owner)?.playoffs,
                      })),
                    }))}
                  />
                  </div>
                )}
              </div>
              {run && (
                <Moves odds={run.odds} baseline={baseline} mine={league.team} picked={inWhatIf} />
              )}
              <h3 class="wisub">pick results</h3>
              <Picker
                toCome={setup.toCome}
                coming={coming}
                mine={league.team}
                forced={forced}
                onPick={(w, a, b, winner) => {
                  const next = new Map(scenario.results);
                  const key = resultKey(w, coming, a, b);

                  if (next.get(key) === winner) {
                    next.delete(key);
                  } else {
                    next.set(key, winner);
                  }

                  onScenario({ ...scenario, results: next });
                }}
                standing={leading}
                onHold={(hold) => {
                  const next = new Map(scenario.results);

                  for (const [key, winner] of leading) {
                    // the coming week's key for the same pair: its place, 0, becomes its week
                    const at = coming + key.slice(key.indexOf(":"));

                    if (hold) {
                      next.set(at, winner);
                    } else if (next.get(at) === winner) {
                      next.delete(at);
                    }
                  }

                  onScenario({ ...scenario, results: next });
                }}
              />
              <PathChart
                now={path.now}
                path={path.cols}
                coming={coming}
                marks={marks}
              />
              <h3 class="wisub">trades</h3>
              <WhatIfTrades
                league={league}
                whatIf={props.whatIf}
                onEdit={props.onWeighTrade}
                onAdd={props.onWeighTrade ? () => props.onWeighTrade!() : undefined}
              />
              <h3 class="wisub">your scoring</h3>
              <label class="nudge">
                <span>
                  vs projection{" "}
                  <b>{nudge > 0 ? "+" : ""}{Math.round(nudge * 100)}%</b>
                </span>
                <input
                  type="range" min={-20} max={20} step={5}
                  value={Math.round(nudge * 100)}
                  onInput={(e) => {
                    tick();
                    setNudge(Number(e.currentTarget.value) / 100);
                  }}
                />
              </label>
            </div>
          ) : <p class="hint">Nothing left to pick.</p>}
        </>
      )}

      {shownPane === "teams" && (
        <>
      {me && (
        <section class="statcard" aria-label="your season">
          <div class="shead">
            <b>{league.team}</b>
            <span>
              {recordSays(me)} · {ordinal(placed.findIndex((t) => t.owner === me.owner) + 1)}
            </span>
          </div>
          <div class="tiles">
            {myOdds && (
              <Tile
                label="playoff chance"
                value={pct(myOdds.playoffs)}
                {...(run?.ifWin != null && run.ifLose != null
                  ? { note: `${inWhatIf ? "what if · " : ""}win ${pct(run.ifWin)} · lose ${pct(run.ifLose)}` }
                  : inWhatIf ? { note: "what if" } : {})}
              />
            )}
            {myOdds?.division !== undefined && (
              <Tile label="division title" value={pct(myOdds.division)} />
            )}
            <Tile
              label="all-play"
              value={pct(winShare(me.allWins, me.allLosses, me.allTies))}
              note={recordSays({ wins: me.allWins, losses: me.allLosses, ties: me.allTies })}
            />
            <Tile
              label="points for"
              value={pts(me.pf)}
              note={`${ordinal(rankOf(season, me.owner, (t) => t.pf))} most`}
            />
            <Tile
              label="points against"
              value={pts(me.pa)}
              note={`${ordinal(rankOf(season, me.owner, (t) => t.pa))} most`}
            />
            <Tile
              label="luck"
              value={(luckOf(me) >= 0 ? "+" : "") + luckOf(me).toFixed(1) + " wins"}
            />
            <Tile
              label="start efficiency"
              value={me.best > 0 ? pct(me.started / me.best) : "–"}
              note={`${pts(me.best - me.started)} pts benched`}
            />
          </div>
        </section>
      )}
      {mineOf.some(Boolean) && (
        <>
          <h2>your weeks</h2>
          <Weeks
            mine={mineOf.map((m) => m?.score ?? null)}
            medians={medians}
            results={mineOf.map((m) => m?.result ?? null)}
            opponents={mineOf.map((m) => m?.against ?? null)}
          />
        </>
      )}

      {/* every team's season a week at a time, as things stand: the
          what-if changes where the season goes, not where it has been */}
      <SeasonCharts
        league={league}
        weeks={weeks}
        played={played}
        coming={coming}
        lastRegular={lastRegular}
        strength={standing.strength}
        weekly={standing.weekly}
        rules={rules}
        divisionOf={divisionOf}
        order={placed.map((t) => t.owner)}
        today={baseline?.odds ?? null}
        underWay={(thisWeekAsItStands ?? []).some((g) => g.started)}
      />

      {season.length > 0 && (
        <>
          <div class="sectionhead">
            <h2>every team</h2>
            <ShareButton
              label="share"
              onShare={() => shareSeasonTable(layoutSeasonTable({
                league: league.name,
                week: coming - 1,
                teams: placed.map((t) => ({
                    name: t.owner,
                    record: recordSays(t),
                    pf: t.pf,
                    pa: t.pa,
                    allPlay: winShare(t.allWins, t.allLosses, t.allTies),
                    luck: luckOf(t),
                    efficiency: t.best > 0 ? t.started / t.best : null,
                    mine: t.owner === league.team,
                  })),
              }))}
            />
          </div>
          <div class="scroll">
            <table class="rating standings stats">
              <thead>
                <tr>
                  <th>team</th><th>pf</th><th>pa</th><th>all-play</th>
                  <th>luck</th><th>start eff</th>
                </tr>
              </thead>
              <tbody>
                {[...season].sort((a, b) => b.pf - a.pf).map((t) => (
                  <tr key={t.owner} class={t.owner === league.team ? "on" : ""}>
                    <td>{t.owner}</td>
                    <td>{pts(t.pf)}</td>
                    <td>{pts(t.pa)}</td>
                    <td>{pct(winShare(t.allWins, t.allLosses, t.allTies))}</td>
                    <td>{(luckOf(t) >= 0 ? "+" : "") + luckOf(t).toFixed(1)}</td>
                    <td>{t.best > 0 ? pct(t.started / t.best) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
        </>
      )}
      </div>
    </>
  );
}
