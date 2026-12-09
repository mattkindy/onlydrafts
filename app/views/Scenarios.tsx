/**
 * What each team needs to clinch, a card a team, laid out the way a
 * league app's scenarios screen does it: what the team has settled, then
 * each goal still open with its ways to clinch it, a numbered list where
 * any one will do and "Win · Plus any one of these" where every way
 * takes a win, then the games that matter with each side's chance to win
 * and projected points.
 *
 * Your team's card comes first, then the teams with the most at stake.
 * Working out a team's ways can take a moment with one week left, since
 * every order the points can finish in is tried, so the cards fill in
 * one at a time, yours first, and the page never stops for them.
 */

import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import {
  GOAL_HEADS, settledSays, type Clinching, type Goal, type GoalPaths, type Run, type TeamPaths,
} from "../lib/clinching.ts";
import type { LiveGame } from "../lib/seasonSim.ts";
import type { PlayoffOdds, Strength } from "../lib/seasonStats.ts";
import {
  gameLine, layoutScenarios, leadSays, shareScenarios, sideSays, wayRuns, type GameLine,
} from "../lib/shareScenarios.ts";
import { pct } from "./Advice.tsx";
import { ShareButton } from "./ShareButton.tsx";
import { ordinal, recordSays } from "./Standings.tsx";

/** the ways a goal shows before "show all" */
const SHOWN_WAYS = 6;

/** where a team's card is, so its row in the table can take you there */
export const cardId = (owner: string) => "scen-" + owner.replace(/[^A-Za-z0-9_-]/g, "_");

/** a small mark for each goal, drawn in the text colour */
const GOAL_MARKS: Record<Goal, string> = { bye: "»", division: "★", playoffs: "✓" };

export interface ScenariosProps {
  clinches: Clinching | null;
  /** each team's chances as things stand, which order the cards */
  odds: PlayoffOdds[];
  records: Map<string, { wins: number; losses: number; ties: number }>;
  /** the table now, top first, for each team's place */
  order: string[] | null;
  /** this week's games as the matchup tab has them, where the week on screen is the coming one */
  live: LiveGame[] | undefined;
  /** each team's projected scoring for the coming week, where the games are not live */
  strength: Map<string, Strength> | undefined;
  mine: string;
  coming: number;
  league: string;
}

/** how much a team has riding on the week: the more open its goals, the more */
function stakeOf(o: PlayoffOdds | undefined): number {
  return o
    ? [o.playoffs, o.division, o.bye].reduce<number>((sum, p) => sum + (p === undefined ? 0 : p * (1 - p)), 0)
    : 0;
}

export function Scenarios(props: ScenariosProps) {
  const { clinches, mine } = props;
  const owners = useMemo(() => {
    const odds = new Map(props.odds.map((o) => [o.owner, o]));

    return (clinches?.teams ?? []).map((t) => t.owner).sort((x, y) =>
      Number(y === mine) - Number(x === mine)
      || stakeOf(odds.get(y)) - stakeOf(odds.get(x))
      || (odds.get(y)?.playoffs ?? 0) - (odds.get(x)?.playoffs ?? 0));
  }, [clinches, props.odds, mine]);
  const [found, setFound] = useState<Map<string, TeamPaths | null>>(new Map());
  // the order to work them out in, read when the clinches arrive
  const queue = useRef(owners);

  queue.current = owners;

  useEffect(() => {
    setFound(new Map());

    const pathsFor = clinches?.pathsFor;

    if (!pathsFor) {
      return;
    }

    const todo = [...queue.current];
    let timer = 0;
    const next = () => {
      const owner = todo.shift();

      if (owner === undefined) {
        return;
      }

      const paths = pathsFor(owner);

      setFound((was) => new Map(was).set(owner, paths));
      timer = window.setTimeout(next, 0);
    };

    timer = window.setTimeout(next, 0);
    return () => window.clearTimeout(timer);
  }, [clinches]);

  if (!clinches) {
    return (
      <section class="clinch">
        <ScenariosHead />
        <p class="hint">Working out what each team needs to clinch.</p>
      </section>
    );
  }

  if (!clinches.worked || !clinches.pathsFor) {
    return (
      <section class="clinch">
        <ScenariosHead />
        <p class="hint">Too many games are left to work out the ways to clinch yet.</p>
      </section>
    );
  }

  const odds = new Map(props.odds.map((o) => [o.owner, o]));
  // a goal still open can be missed or reached however the simulations
  // went, so it never reads as certain either way
  const openChance = (chance: number) =>
    chance >= 0.999 ? "over 99.9%" : chance <= 0.001 ? "under 0.1%" : pct(chance);
  const done = owners.filter((o) => {
    const paths = found.get(o);

    return paths && !paths.open.length && o !== mine;
  });
  const metaOf = (owner: string) => {
    const record = props.records.get(owner);
    const place = props.order?.indexOf(owner) ?? -1;
    const chance = odds.get(owner)?.playoffs;
    const paths = found.get(owner);
    const settled = paths?.settled.some((s) => s.goal === "playoffs");

    return [
      record ? recordSays(record) : "",
      place >= 0 ? `${ordinal(place + 1)} now` : "",
      chance !== undefined && !settled ? `${openChance(chance)} to make the playoffs` : "",
    ].filter(Boolean).join(" · ");
  };

  return (
    <section class="clinch">
      <ScenariosHead />
      <p class="hint">
        What each team needs to clinch, from the table now and the games left. Your team
        comes first, then the teams with the most at stake.
      </p>
      {owners.filter((o) => !done.includes(o)).map((owner) => {
        const paths = found.get(owner);

        if (paths === null) {
          return null;
        }

        return (
          <TeamCard
            key={owner} owner={owner} paths={paths} meta={metaOf(owner)} mine={mine}
            coming={props.coming} league={props.league}
            lineOf={(a, b) => gameLine(a, b, props.live, props.strength)}
          />
        );
      })}
      {done.length > 0 && (
        <article class="scard sdone">
          <h3 class="sgoalhead">already settled</h3>
          <ul>
            {done.map((owner) => (
              <li key={owner} id={cardId(owner)}>
                <b>{owner}</b>
                <span class="schips">
                  {settledSays(found.get(owner)!.settled).map((s) => (
                    <i key={s.text} class={"schip" + (s.won ? " won" : " lost")}>{s.text}</i>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </article>
      )}
    </section>
  );
}

function ScenariosHead() {
  return (
    <div class="sectionhead">
      <h2>ways to clinch</h2>
    </div>
  );
}

/** one team's card: its settled goals, its open ones and the games that matter to it */
function TeamCard(props: {
  owner: string;
  /** undefined while it is still being worked out */
  paths: TeamPaths | undefined;
  meta: string;
  mine: string;
  coming: number;
  league: string;
  lineOf: (a: string, b: string) => GameLine | null;
}) {
  const { owner, paths } = props;
  const isMine = owner === props.mine;
  // each game once, in the order its goals name them, its own first
  const seen = new Set<string>();
  const games = (paths?.open ?? []).flatMap((g) => g.games).flatMap(([a, b]) => {
    const line = seen.has(a + "|" + b) ? null : props.lineOf(a, b);

    seen.add(a + "|" + b);
    return line ? [line] : [];
  });

  return (
    <article id={cardId(owner)} class={"scard" + (isMine ? " mine" : "")}>
      <header class="shead">
        <div class="swho">
          <h3>
            {owner}
            {isMine && <i class="syou">you</i>}
          </h3>
          {props.meta && <p class="smeta">{props.meta}</p>}
        </div>
        {paths && (
          <ShareButton
            label="share" only
            onShare={() => shareScenarios(layoutScenarios({
              league: props.league, week: props.coming, team: owner, mine: props.mine,
              paths, worked: true, games,
            }))}
          />
        )}
      </header>
      {!paths && <p class="swait">Working it out.</p>}
      {paths && paths.settled.length > 0 && (
        <p class="schips">
          {settledSays(paths.settled).map((s) => (
            <i key={s.text} class={"schip" + (s.won ? " won" : " lost")}>{s.text}</i>
          ))}
        </p>
      )}
      {paths && !paths.open.length && <p class="swait">Nothing left to clinch this week.</p>}
      {paths?.open.map((goal) => (
        <GoalWays key={goal.goal} goal={goal} owner={owner} mine={props.mine} coming={props.coming} />
      ))}
      {paths?.open.some((g) => !g.exact) && (
        <p class="snote">
          Where it comes down to total points, the points it takes are not worked out.
        </p>
      )}
      {paths && paths.open.length > 0 && games.length > 0 && (
        <Games games={games} owner={owner} mine={props.mine} />
      )}
    </article>
  );
}

/** one goal's ways to clinch, the first few and the rest behind a tap */
function GoalWays(props: { goal: GoalPaths; owner: string; mine: string; coming: number }) {
  const { goal } = props;
  const [all, setAll] = useState(false);
  const lead = leadSays(goal);
  const numbered = goal.chains.length > 1;
  const shown = all ? goal.chains : goal.chains.slice(0, SHOWN_WAYS);

  return (
    <section class="sgoal">
      <h4 class="sgoalhead">
        <span class={"smark " + goal.goal} aria-hidden="true">{GOAL_MARKS[goal.goal]}</span>
        {GOAL_HEADS[goal.goal]}
      </h4>
      {lead && <p class="slead"><Runs runs={lead} mine={props.mine} /></p>}
      {numbered
        ? (
          <ol class="sways">
            {shown.map((chain, k) => (
              <li key={k}><Runs runs={wayRuns(props.owner, chain, props.coming)} mine={props.mine} /></li>
            ))}
          </ol>
        )
        : goal.chains[0] && (
          <p class="sway"><Runs runs={wayRuns(props.owner, goal.chains[0], props.coming)} mine={props.mine} /></p>
        )}
      {goal.chains.length > SHOWN_WAYS && (
        <button class="pill smore" onClick={() => setAll(!all)}>
          {all ? "show fewer" : `show all ${goal.chains.length} ways`}
        </button>
      )}
    </section>
  );
}

/** words in their tones: team names bold, your team marked, a win in green */
function Runs(props: { runs: Run[]; mine: string }) {
  return (
    <>
      {props.runs.map((run, k) => run.tone === "team"
        ? <b key={k} class={run.text === props.mine ? "smine" : ""}>{run.text}</b>
        : run.tone === "win"
          ? <b key={k} class="swin">{run.text}</b>
          : <span key={k}>{run.text}</span>)}
    </>
  );
}

/** the games a team's ways turn on, a row a side: its chance to win and projected points */
function Games(props: { games: GameLine[]; owner: string; mine: string }) {
  return (
    <section class="sgames">
      <h4 class="sgoalhead">games that matter</h4>
      <div class="sgrow sghead" aria-hidden="true">
        <span />
        <span>to win</span>
        <span />
        <span>projected</span>
      </div>
      {props.games.map((game) => (
        <div key={game.a + "|" + game.b} class="sgame">
          {([0, 1] as const).map((side) => {
            const name = side === 0 ? game.a : game.b;
            const share = side === 0 ? game.odds : 1 - game.odds;
            const said = sideSays(game, side);

            return (
              <div
                key={side}
                class={"sgrow" + (name === props.owner ? " own" : name === props.mine ? " smine" : "")}
              >
                <span class="sgname">{name}</span>
                <b>{said.odds}</b>
                <span class="sbar" aria-hidden="true">
                  <i class={share >= 0.5 ? "fav" : "dog"} style={{ width: `${Math.round(share * 100)}%` }} />
                </span>
                <span>{said.points}</span>
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}
