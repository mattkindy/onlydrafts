/**
 * Power rankings on the stats tab's standings pane: each team's rank on
 * eight measures of its season, blended, with how far it moved since the
 * week before, its record, its luck and its playoff chance beside it.
 * Tapping a team opens its eight ranks and how much each counts this
 * week. Under the table, every team's power rank week by week, drawn
 * like the season pane's charts and followed the same way.
 *
 * The rankings come off the weeks already played, so a what-if changes
 * nothing here but the playoff chances.
 */

import { Fragment } from "preact";
import { useMemo, useState } from "preact/hooks";

import {
  movedSince, PARTS, powerByWeek, RECENT_SPAN, sharesOf, weightsAt, type Part, type PowerRow,
} from "../lib/powerRank.ts";
import type { League, Matchup } from "../lib/providers.ts";
import type { ByWeek } from "../lib/seasonOverTime.ts";
import { luckOf, winShare, type PlayoffOdds, type TeamSeason } from "../lib/seasonStats.ts";
import { pct } from "./Advice.tsx";
import { FollowChips, readoutAt, TeamLines, useFollowed, type Chart } from "./OverTime.tsx";
import { ordinal, recordSays } from "./Standings.tsx";

interface Props {
  league: League;
  /** the weeks of the regular season played so far */
  played: { week: number; games: Matchup[] }[];
  /** every week's games, the weeks to come for their pairings */
  weeks: Map<number, Matchup[]>;
  lastRegular: number;
  /** each player's position, for the best lineup each team had each week */
  positionOf: (key: string) => string | undefined;
  /** the season table through the same weeks, for the records */
  season: TeamSeason[];
  /** the pane's playoff chances */
  odds: PlayoffOdds[];
  /** whether those chances have a what-if in them */
  whatIf: boolean;
}

/** each measure's name, as a team's breakdown lists it; the recent weeks say how many */
const LABEL: Record<Exclude<Part, "recent">, string> = {
  record: "record",
  allPlay: "all-play",
  steady: "consistency",
  possible: "points possible",
  scored: "points for",
  coach: "coach",
  schedule: "schedule left",
};

/** a number of points, to one place */
const pts = (n: number) => n.toFixed(1);

/** how much a measure counts, to the whole percent, since a tenth of a weight means nothing */
const share = (n: number) => `${Math.round(n * 100)}%`;

/** a measure's place as the breakdown says it: "2nd", "tied 2nd", or a dash for none */
const placeSays = (shown: number | null, tied: boolean) =>
  shown === null ? "–" : `${tied ? "tied " : ""}${ordinal(shown)}`;

/** the marks up a chart of places: 1st, the last, and two between */
function placeMarks(teams: number): number[] {
  return [...new Set([1, Math.round(teams / 3), Math.round((2 * teams) / 3), teams])]
    .filter((m) => m >= 1);
}

/** a move up or down the table since the week before, as an arrow and how far */
function Move({ moved, since }: { moved: number | null; since: number | undefined }) {
  if (moved === null || since === undefined) {
    return <span class="pwmove" />;
  }

  return (
    <span
      class={"pwmove" + (moved > 0 ? " up" : moved < 0 ? " down" : "")}
      aria-label={moved === 0 ? `no change since week ${since}`
        : `${moved > 0 ? "up" : "down"} ${Math.abs(moved)} since week ${since}`}
    >
      {moved > 0 ? `▲${moved}` : moved < 0 ? `▼${-moved}` : "–"}
    </span>
  );
}

/**
 * One team's eight ranks: each measure with its figure, its place and
 * how much it counts this week, then the blend they come to.
 */
function Breakdown(props: {
  row: PowerRow;
  team: TeamSeason | undefined;
  week: number;
  lastRegular: number;
  /** the games it has left in the regular season */
  left: number;
}) {
  const { row, team } = props;
  const shares = sharesOf(weightsAt(props.week, props.lastRegular));
  // a season younger than the span averages the weeks it has, and says so
  const span = Math.min(RECENT_SPAN, team?.weekly.filter((w) => w !== null).length ?? 0);
  const labelOf = (part: Part) => part !== "recent" ? LABEL[part]
    : span === 1 ? "last week" : `last ${span} weeks`;
  const figure = (part: Part): string => {
    const value = row.parts[part].value;

    if (value === null) {
      return part === "schedule" ? "none left" : "–";
    }

    switch (part) {
      case "record":
        return team ? recordSays(team) : String(value);
      case "allPlay":
        return team
          ? `${recordSays({ wins: team.allWins, losses: team.allLosses, ties: team.allTies })} ` +
            `(${pct(winShare(team.allWins, team.allLosses, team.allTies))})`
          : String(value);
      case "steady":
        return `±${pts(value)} per game`;
      case "recent":
        return `${pts(value)} per game`;
      case "coach":
        return `${pct(value)} of points possible`;
      case "schedule":
        return props.left === 1
          ? `opponent scores ${pts(value)} per game`
          : `${props.left} opponents score ${pts(value)} per game`;
      default:
        return pts(value);
    }
  };

  return (
    <div class="dwhy pwwhy">
      <div class="pwpart pwhead">
        <span>measure</span><span>rank</span><span>weight</span>
      </div>
      {PARTS.map((part) => (
        <div key={part} class="pwpart">
          <span class="pwwhat">
            <b>{labelOf(part)}</b>
            {" "}{figure(part)}
          </span>
          <span>{placeSays(row.parts[part].shown, row.parts[part].tied)}</span>
          <span>{share(shares[part])}</span>
        </div>
      ))}
      <p class="pwnote">1st is best on every measure: the steadiest scoring, the easiest schedule left.</p>
      <p class="pwnote">Weighted average rank {row.score.toFixed(1)}. Lower is better.</p>
    </div>
  );
}

export function PowerRanks(props: Props) {
  const { league, played, lastRegular } = props;
  const byWeek = useMemo(() => powerByWeek({
    played,
    slots: league.slots,
    positionOf: props.positionOf,
    lastRegular,
    pairsOf: (week) => (props.weeks.get(week) ?? []).map((g) => [g.sides[0].owner, g.sides[1].owner]),
  }), [played, league.slots, props.positionOf, lastRegular, props.weeks]);
  const now = byWeek[byWeek.length - 1];
  const before = byWeek[byWeek.length - 2];
  const order = useMemo(() => (now?.rows ?? []).map((r) => r.owner), [now]);
  const [open, setOpen] = useState<string | null>(league.team);
  const { followed, tap, full } = useFollowed(order, league.team);
  // the week the chart reads out; the latest until one is picked
  const [picked, setPicked] = useState<number | null>(null);
  const lines = useMemo(() => {
    const out: ByWeek = new Map();

    byWeek.forEach((w, at) => {
      for (const row of w.rows) {
        const line = out.get(row.owner) ?? byWeek.map(() => null);

        line[at] = row.rank;
        out.set(row.owner, line);
      }
    });

    return out;
  }, [byWeek]);

  if (!now) {
    return null;
  }

  const teams = now.rows.length;
  const teamOf = new Map(props.season.map((t) => [t.owner, t]));
  const chanceOf = new Map(props.odds.map((o) => [o.owner, o.playoffs]));
  // the games each team has left in the regular season, for its schedule's figure
  const leftOf = (owner: string) => {
    let games = 0;

    for (let week = now.week + 1; week <= lastRegular; week++) {
      games += (props.weeks.get(week) ?? []).filter((g) => g.sides.some((s) => s.owner === owner)).length;
    }

    return games;
  };
  const cols = byWeek.map((w) => ({ tick: String(w.week), say: `wk ${w.week}` }));
  const chart: Chart = {
    title: "rank by week",
    hint: "Each team's power rank after each week, 1st at the top.",
    lines,
    cols,
    // upside down, so 1st is at the top
    scale: { lo: teams + 0.5, hi: 0.5, marks: placeMarks(teams) },
    mark: ordinal,
    say: ordinal,
    up: "rank",
    across: "week",
    places: true,
    more: (at, owner) => {
      const was = lines.get(owner)?.[at - 1];
      const is = lines.get(owner)?.[at];

      if (was == null || is == null) {
        return null;
      }

      return was === is ? ` · same as wk ${cols[at - 1]!.tick}`
        : ` · ${was > is ? "up" : "down"} ${Math.abs(was - is)} from wk ${cols[at - 1]!.tick}`;
    },
  };
  const at = Math.min(picked ?? cols.length - 1, cols.length - 1);
  const readout = readoutAt(chart, lines, at, followed);

  return (
    <section class="power" aria-label="power rankings">
      <h2>power rankings</h2>
      <p class="hint">
        After week {now.week}, from eight measures of each team's season. Tap a team for its ranks.
      </p>
      {props.whatIf && <p class="hint scenario">Playoff chances include the what-if.</p>}
      <div class="pwtable">
        <div class="drow dhead">
          <span class="pwrk">rank</span><span>team</span><span>record</span><span>luck</span>
          <span>playoffs</span>
        </div>
        {now.rows.map((row) => {
          const team = teamOf.get(row.owner);
          const luck = team ? luckOf(team) : null;
          const chance = chanceOf.get(row.owner);
          const isOpen = open === row.owner;

          return (
            <Fragment key={row.owner}>
              <button
                class={"drow" + (row.owner === league.team ? " on" : "") + (isOpen ? " open" : "")}
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : row.owner)}
              >
                <b class="pwrank">{row.rank}</b>
                <Move moved={movedSince(before, row)} since={before?.week} />
                <span class="dname">{row.owner}</span>
                <span>{team ? recordSays(team) : "–"}</span>
                <span>{luck === null ? "–" : (luck >= 0 ? "+" : "") + luck.toFixed(1)}</span>
                <b>{chance === undefined ? "–" : pct(chance)}</b>
              </button>
              {isOpen && (
                <Breakdown
                  row={row} team={team} week={now.week} lastRegular={lastRegular} left={leftOf(row.owner)}
                />
              )}
            </Fragment>
          );
        })}
      </div>
      <p class="pkey pwkey">
        {before && <span>▲▼ places moved since week {before.week}</span>}
        <span>luck: wins above what its scoring earned</span>
        <span>playoffs: chance to make them</span>
      </p>

      <h3 class="ottitle">{chart.title}</h3>
      <p class="hint">{chart.hint}</p>
      <FollowChips order={order} mine={league.team} followed={followed} full={full} onTap={tap} />
      <TeamLines
        chart={chart} lines={lines} followed={followed} onFollow={tap}
        at={at} onPick={setPicked} readout={readout}
      />
    </section>
  );
}
