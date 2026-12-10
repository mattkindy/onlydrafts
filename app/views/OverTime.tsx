/**
 * Every team's season week by week, in three charts on the stats tab's
 * season pane: the all-play record so far, recent scoring, and the
 * playoff chance after each week.
 *
 * Twelve teams are too many colours to tell apart, so up to four are
 * drawn in colour and named at the ends of their lines, yours to begin
 * with, and the rest are grey lines behind them. Tapping a name above
 * the charts follows that team in all three, or drops it; tapping a grey
 * line follows its team. Tapping or dragging across a chart reads its
 * week out under it, for every team followed. The share button makes a
 * picture of the charts as they stand, for the league chat.
 *
 * The power rankings draw their rank by week with the same lines and
 * team names, so the two read alike.
 */

import { Fragment } from "preact";
import { useMemo, useState } from "preact/hooks";

import {
  followTapped, MOST_FOLLOWED, readingSays, readoutSays, spreadLabels, type Followed, type Readout,
} from "../lib/following.ts";
import type { PlayoffRules } from "../lib/playoffRules.ts";
import type { League, Matchup } from "../lib/providers.ts";
import {
  allPlayByWeek, recentPoints, seasonsByWeek, RECENT_WEEKS, type ByWeek,
} from "../lib/seasonOverTime.ts";
import { REPLAY_DRAWS, replayAsks, useChanceByWeek } from "../lib/seasonReplay.ts";
import type { PlayoffOdds, Strength } from "../lib/seasonStats.ts";
import { layoutSeasonCharts, shareSeasonCharts } from "../lib/shareSeason.ts";
import { pct } from "./Advice.tsx";
import { CHART_MOST, useDrawnFrame } from "./drawnFrame.ts";
import { ShareButton } from "./ShareButton.tsx";
import { ordinal } from "./Standings.tsx";

/** the chart's box, in the units its drawing uses, and the room round the plot */
const FRAME = { w: 340, h: 178 };
const L = 32, R = 74, T = 18, B = 34;

/** how near a tap has to land to a line to follow its team, in the drawing's units */
const NEAR_A_LINE = 14;

/** the room at the end of a line for the name, past the gap after its last dot */
const NAME_ROOM = R - 8;

/** how far apart two names at the ends of lines sit, up and down, so neither covers the other */
const NAME_APART = 11;

/** one place along a chart: what its axis says, and what the readout calls it */
export interface Col {
  tick: string;
  say: string;
}

/** one of the charts: its words, its lines, and how its figures are said */
export interface Chart {
  title: string;
  /** the sentence under the title saying what it shows */
  hint: string;
  /** null while the weeks are still being played out */
  lines: ByWeek | null;
  cols: Col[];
  scale: { lo: number; hi: number; marks: number[] };
  /** a value as the axis prints it */
  mark: (value: number) => string;
  /** a value as the readout says it */
  say: (value: number) => string;
  /** what the axes are, in a word or two */
  up: string;
  across: string;
  /** anything more the readout says about the week where one team is followed */
  more?: (at: number, owner: string) => string | null;
  /**
   * Whether the figures are places themselves, 1st the best, so the
   * readout says the place alone rather than "1st · 1st".
   */
  places?: boolean;
}

/**
 * The span of an axis of points and its marks: the lines fill the plot
 * with a little room over and under, and the marks fall on round
 * numbers inside it, no more than four of them. Starting the axis at
 * nothing would squash a dozen lines between 80 and 140 into a third of
 * the height, where none could be told from another.
 */
export function pointsScale(values: number[]): { lo: number; hi: number; marks: number[] } {
  if (!values.length) {
    return { lo: 0, hi: 1, marks: [] };
  }

  const least = Math.min(...values);
  const most = Math.max(...values);
  const room = Math.max(2, (most - least) * 0.06);
  const lo = least - room;
  const hi = most + room;

  for (const step of [5, 10, 20, 25, 50, 100]) {
    const marks: number[] = [];

    for (let m = Math.ceil(lo / step) * step; m <= hi; m += step) {
      marks.push(m);
    }

    if (marks.length <= 4) {
      return { lo, hi, marks };
    }
  }

  return { lo, hi, marks: [] };
}

/**
 * About how wide a name is at the end of a line, in the drawing's units:
 * the system's bold sans at 10px, a letter at a time. Near enough to
 * keep a name inside the chart without asking the page to lay it out.
 */
export const nameWidth = (name: string) => [...name].reduce((w, c) =>
  w + (/[ijlI1.,'!|ft r]/.test(c) ? 3.4 : /[mwMW…]/.test(c) ? 8.8 : /[A-Z0-9]/.test(c) ? 6.9 : 6.2), 0);

/** a name cut short, where it must be, to fit the room at the end of a line */
export function shortName(name: string): string {
  if (nameWidth(name) <= NAME_ROOM) {
    return name;
  }

  let cut = name;

  while (cut.length > 1 && nameWidth(cut + "…") > NAME_ROOM) {
    cut = cut.slice(0, -1);
  }

  return cut + "…";
}

/** with many weeks every other one is named along the bottom, counting back from the last */
const namedCol = (n: number, i: number) => n <= 12 || (n - 1 - i) % 2 === 0;

/** the class that gives a followed team's marks its colour */
const colourOf = (slot: number) => `follow${slot + 1}`;

/**
 * What the line under a chart says for a week: each team followed, in
 * the order of its colour, with its figure and where that put it in the
 * league. The share picture reads the same words.
 */
export function readoutAt(chart: Chart, lines: ByWeek, at: number, followed: Followed): Readout {
  const field = [...lines.values()].map((line) => line[at]).filter((v): v is number => v != null);
  const readings = followed.flatMap((owner, slot) => {
    if (owner === null) {
      return [];
    }

    const value = lines.get(owner)?.[at] ?? null;

    return [{
      owner,
      slot,
      value: value === null ? null : chart.say(value),
      place: value === null || chart.places ? null : ordinal(1 + field.filter((v) => v > value).length),
    }];
  });
  const one = readings.length === 1 && readings[0]!.value !== null ? readings[0]! : null;

  return {
    week: chart.cols[at]?.say ?? "",
    readings,
    of: field.length,
    more: one && chart.more ? chart.more(at, one.owner) : null,
  };
}

/**
 * One chart of every team's line, the teams followed in their colours
 * over the rest in grey. The whole plot takes the tap: the week is the
 * nearest column, and a tap that lands on a grey line follows its team.
 * A tap on a coloured line only reads the week, since that is what a
 * thumb on a team's own line is after. A mouse reads a week out as it
 * moves; a finger reads them out as it drags sideways, and still
 * scrolls the page when it drags up or down.
 */
export function TeamLines(props: {
  chart: Chart;
  lines: ByWeek;
  followed: Followed;
  onFollow: (owner: string) => void;
  /** the column read out, and a new one picked */
  at: number;
  onPick: (at: number) => void;
  readout: Readout;
}) {
  const { chart, lines, followed, at, readout } = props;
  const { cols, scale } = chart;
  const n = cols.length;
  const { ref: drawn, node: svg, w: W, h: H, style } = useDrawnFrame(FRAME);
  const step = (W - L - R) / Math.max(1, n - 1);
  const x = (i: number) => L + i * step;
  const y = (v: number) => T + (1 - (v - scale.lo) / (scale.hi - scale.lo)) * (H - T - B);
  const pathOf = (values: (number | null)[]) => {
    let d = "";
    let pen = false;

    values.forEach((v, i) => {
      if (v === null) {
        pen = false;
        return;
      }

      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });

    return d;
  };
  const shown = followed.flatMap((owner, slot) => {
    const line = owner === null ? undefined : lines.get(owner);

    return owner !== null && line ? [{ owner, slot, line }] : [];
  });
  const others = [...lines].filter(([owner]) => !followed.includes(owner));
  // each followed line's last figure, where its name goes
  const ends = shown
    .map((team) => ({ ...team, last: team.line.reduce<number>((end, v, i) => (v === null ? end : i), -1) }))
    .filter((team) => team.last >= 0);
  // the names' middles, moved apart where two lines end close together
  const placed = spreadLabels(
    ends.map((team) => y(team.line[team.last]!)), NAME_APART, T + 0.5, H - B - 3.5);
  const pick = (col: number) => {
    if (col !== at) {
      props.onPick(col);
    }
  };

  /** where a pointer is, in the drawing's units */
  const spot = (e: MouseEvent) => {
    const box = svg.current!.getBoundingClientRect();

    return {
      px: ((e.clientX - box.left) / box.width) * W,
      py: ((e.clientY - box.top) / box.height) * H,
    };
  };
  const colAt = (px: number) => Math.max(0, Math.min(n - 1, Math.round((px - L) / step)));

  return (
    <div class="otchart">
      <svg
        ref={drawn} class="otlines" viewBox={`0 0 ${W} ${H}`} style={style} role="img" tabIndex={0}
        aria-label={`${chart.title} by week. ${readoutSays(readout)}`}
        onPointerMove={(e) => {
          if (e.pointerType === "mouse" || e.buttons) {
            pick(colAt(spot(e).px));
          }
        }}
        onClick={(e) => {
          const { px, py } = spot(e);
          const col = colAt(px);
          let near: string | null = null;
          let gap = NEAR_A_LINE;

          for (const [owner, line] of lines) {
            const v = line[col];

            if (v != null && Math.abs(y(v) - py) < gap) {
              gap = Math.abs(y(v) - py);
              near = owner;
            }
          }

          pick(col);

          if (near && !followed.includes(near)) {
            props.onFollow(near);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            pick(Math.max(0, Math.min(n - 1, at + (e.key === "ArrowLeft" ? -1 : 1))));
          }
        }}
      >
        <text class="otcap" x={0} y={8}>{chart.up}</text>
        {scale.marks.map((m) => (
          <g key={m}>
            <line class="pgrid" x1={L} x2={W - R} y1={y(m)} y2={y(m)} />
            <text class="paxis" x={L - 6} y={y(m) + 3.5} text-anchor="end">{chart.mark(m)}</text>
          </g>
        ))}
        {cols.map((c, i) => namedCol(n, i) && (
          <text key={"x" + i} class={"paxis" + (i === at ? " on" : "")} x={x(i)} y={H - B + 14} text-anchor="middle">
            {c.tick}
          </text>
        ))}
        <text class="otcap" x={L + (W - L - R) / 2} y={H - 3} text-anchor="middle">{chart.across}</text>
        <line class="otcross" x1={x(at)} x2={x(at)} y1={T} y2={H - B} />
        {others.map(([owner, line]) => (
          <path key={owner} class="otline" d={pathOf(line)} />
        ))}
        {/* the last colour first, so the first team picked is drawn on top */}
        {[...shown].reverse().map((team) => (
          <path key={team.owner} class={"otline on " + colourOf(team.slot)} d={pathOf(team.line)} />
        ))}
        {[...ends].reverse().map((team) => team.last !== at && (
          <circle
            key={"end" + team.owner} class={"otdot " + colourOf(team.slot)}
            cx={x(team.last)} cy={y(team.line[team.last]!)} r={3}
          />
        ))}
        {[...shown].reverse().map((team) => team.line[at] != null && (
          <circle
            key={"at" + team.owner} class={"otdot " + colourOf(team.slot)}
            cx={x(at)} cy={y(team.line[at]!)} r={4.5}
          />
        ))}
        {ends.map((team, k) => {
          const from = y(team.line[team.last]!);
          const middle = placed[k]!;

          return (
            <g key={"name" + team.owner} class={colourOf(team.slot)}>
              {/* a name moved off its line's end is tied back to it */}
              {Math.abs(middle - from) > 2 && (
                <line class="otlead" x1={x(team.last) + 3} y1={from} x2={x(team.last) + 7} y2={middle} />
              )}
              <text class="otname" x={x(team.last) + 8} y={middle + 3.5}>{shortName(team.owner)}</text>
            </g>
          );
        })}
      </svg>
      <p class="wsay" aria-live="polite">
        <b>{readout.week}</b>
        {" "}
        {readout.readings.length
          ? readout.readings.map((reading, i) => {
            const said = readingSays(readout, i);

            return (
              <Fragment key={reading.owner}>
                {i > 0 && " "}
                <span class={"otsay " + colourOf(reading.slot)}>
                  <i aria-hidden="true" />
                  {said.name}{" "}
                  {reading.value === null ? said.value : <b>{said.value}</b>}
                  {said.rest}
                </span>
              </Fragment>
            );
          })
          : "no team followed"}
        {readout.more}
      </p>
    </div>
  );
}

interface Props {
  league: League;
  /** every week's games, the weeks to come for their pairings */
  weeks: Map<number, Matchup[]>;
  /** the weeks of the regular season played so far */
  played: { week: number; games: Matchup[] }[];
  coming: number;
  lastRegular: number;
  /** today's strengths as the rosters stand, before any what-if */
  strength: Map<string, Strength>;
  weekly: Map<string, Strength>[];
  rules: PlayoffRules;
  divisionOf: Map<string, number>;
  /** the teams in the order the table has them */
  order: string[];
  /** every team's chance as things stand, the tab's own figure */
  today: PlayoffOdds[] | null;
  /** whether any of this week's games has kicked off */
  underWay: boolean;
}

/**
 * The teams a set of charts follows: yours to begin with, or the top of
 * the table where you have no team, and the teams tapped since. A tap
 * that asks for a fifth team changes nothing and says so in the hint.
 */
export function useFollowed(order: string[], mine: string) {
  const [chosen, choose] = useState<Followed | null>(null);
  // whether the last tap asked for a fifth team, which the hint then answers
  const [full, setFull] = useState(false);
  const yours = order.includes(mine) ? mine : order[0];
  const followed = chosen ?? (yours ? [yours] : []);
  const tap = (owner: string) => {
    const next = followTapped(followed, owner);

    setFull(next === null);

    if (next) {
      choose(next);
    }
  };

  return { followed, tap, full };
}

/**
 * The hint and the row of team names above a set of charts, yours first
 * where a thumb starts, then the table's order. A followed team's name
 * wears its colour, so the row doubles as the key.
 */
export function FollowChips(props: {
  order: string[]; mine: string; followed: Followed; full: boolean; onTap: (owner: string) => void;
}) {
  const names = [
    ...props.order.filter((o) => o === props.mine), ...props.order.filter((o) => o !== props.mine),
  ];

  return (
    <>
      <p class="hint" aria-live="polite">
        {props.full
          ? `That's ${MOST_FOLLOWED}. Tap one to remove it.`
          : `Tap teams to compare, up to ${MOST_FOLLOWED}.`}
      </p>
      <div class="chips otpick" role="group" aria-label="teams to follow">
        {names.map((owner) => {
          const slot = props.followed.indexOf(owner);

          return (
            <button
              key={owner} class={slot >= 0 ? "on " + colourOf(slot) : ""} aria-pressed={slot >= 0}
              onClick={() => props.onTap(owner)}
            >
              {slot >= 0 && <i aria-hidden="true" />}
              {owner}
            </button>
          );
        })}
      </div>
    </>
  );
}

export function SeasonCharts(props: Props) {
  const { league, played, coming, lastRegular } = props;
  const { followed, tap, full } = useFollowed(props.order, league.team);
  // the week each chart reads out, by its title; the latest until one is picked
  const [picks, setPicks] = useState<Record<string, number>>({});

  const seasons = useMemo(() => seasonsByWeek(played), [played]);
  const allPlay = useMemo(() => allPlayByWeek(seasons), [seasons]);
  const scored = useMemo(() => new Map(
    (seasons[seasons.length - 1] ?? []).map((t) => [t.owner, t.weekly])), [seasons]);
  const weekCols = played.map(({ week }) => ({ tick: String(week), say: `wk ${week}` }));
  // the points chart starts at the first week with a full average behind
  // it, and a season too young for one averages the weeks it has
  const span = Math.max(1, Math.min(RECENT_WEEKS, played.length));
  const recent = useMemo(() => new Map([...scored].map(([owner, weekly]) =>
    [owner, recentPoints(weekly, span).slice(span - 1)])), [scored, span]);

  const asks = useMemo(() => !seasons.length ? null : replayAsks({
    weeks: props.weeks, seasons, coming, lastRegular, owners: league.allRosters.map((r) => r.owner),
    strength: props.strength, weekly: props.weekly, playoffTeams: props.rules.teams,
    rules: props.rules, divisionOf: props.divisionOf,
  }), [props.weeks, seasons, coming, lastRegular, league, props.strength, props.weekly,
    props.rules, props.divisionOf]);
  const replayed = useChanceByWeek(league, asks);

  /**
   * The chance lines with today at their end. While the regular season
   * is on, the week just played stands where the tab's own odds stand:
   * the same table, played out five times as often with this week's
   * lineups as they are set. Once a game this week has kicked off, the
   * tab's figure has moved on from the week just played, so it goes
   * after it instead, as now.
   */
  const chances = useMemo(() => {
    if (!replayed) {
      return null;
    }

    const today = new Map((props.today ?? []).map((o) => [o.owner, o.playoffs]));
    const regular = coming <= lastRegular && today.size > 0;
    const out: ByWeek = new Map();

    for (const [owner, line] of replayed) {
      const now = today.get(owner);

      out.set(owner, !regular || now === undefined ? line
        : props.underWay ? [...line, now]
        : [...line.slice(0, -1), now]);
    }

    return out;
  }, [replayed, props.today, props.underWay, coming, lastRegular]);
  const chanceCols: Col[] = [
    { tick: "0", say: "before wk 1" },
    ...played.map(({ week }) => ({ tick: String(week), say: `after wk ${week}` })),
    ...(coming <= lastRegular && props.underWay && props.today?.length ? [{ tick: "now", say: "now" }] : []),
  ];

  const scale = useMemo(() => pointsScale(
    [...recent.values()].flat().filter((v): v is number => v !== null)), [recent]);
  const share = { lo: 0, hi: 1, marks: [0, 0.5, 1] };
  const percent = (v: number) => `${Math.round(v * 100)}%`;

  if (!played.length) {
    return null;
  }

  const charts: Chart[] = [
    {
      title: "all-play record",
      hint: "Share of games won if every team played all the others each week, over the season so far.",
      lines: allPlay, cols: weekCols, scale: share, mark: percent, say: pct, up: "games won", across: "week",
    },
    {
      title: "points per week",
      hint: span > 1 ? `Each team's average over its last ${span} weeks.` : "Each team's points each week.",
      lines: recent, cols: weekCols.slice(span - 1), scale, mark: (v) => String(v),
      say: (v) => v.toFixed(1), up: "points", across: "week",
      more: (at, owner) => {
        const week = span > 1 ? scored.get(owner)?.[at + span - 1] : null;

        return week == null ? null : ` · scored ${week.toFixed(1)}`;
      },
    },
    {
      title: "playoff chance",
      hint: "What each team's chance would have been after each week, with today's rosters.",
      lines: chances, cols: chanceCols, scale: share, mark: percent, say: pct, up: "chance",
      across: "after week",
    },
  ];
  const atOf = (chart: Chart) => Math.min(picks[chart.title] ?? chart.cols.length - 1, chart.cols.length - 1);
  // the charts with their lines drawn, each with the week it reads out
  const drawn = charts.flatMap((chart) => {
    const at = atOf(chart);

    return chart.lines ? [{ chart, lines: chart.lines, at, readout: readoutAt(chart, chart.lines, at, followed) }] : [];
  });

  /**
   * The charts as a picture for the league chat, from the lines already
   * drawn and the weeks already read out, so nothing is played out again
   * and the picture is ready at once.
   */
  const sharePicture = () => shareSeasonCharts(layoutSeasonCharts({
    league: league.name,
    week: played[played.length - 1]!.week,
    followed,
    charts: drawn.map(({ chart, lines, at, readout }) => ({
      title: chart.title,
      hint: chart.hint,
      up: chart.up,
      across: chart.across,
      ticks: chart.cols.map((c, i) => (namedCol(chart.cols.length, i) ? c.tick : "")),
      lines,
      lo: chart.scale.lo,
      hi: chart.scale.hi,
      marks: chart.scale.marks.map((m) => ({ at: m, text: chart.mark(m) })),
      at,
      readout,
    })),
  }));

  return (
    <section class="overtime" aria-label="every team, week by week">
      <div class="sectionhead">
        <h2>week by week</h2>
        <ShareButton label="share" onShare={sharePicture} />
      </div>
      <FollowChips order={props.order} mine={league.team} followed={followed} full={full} onTap={tap} />

      {charts.map((chart) => {
        const shown = drawn.find((d) => d.chart === chart);

        return (
          <Fragment key={chart.title}>
            <h3 class="ottitle">{chart.title}</h3>
            <p class="hint">{chart.hint}</p>
            {shown
              ? (
                <TeamLines
                  chart={chart} lines={shown.lines} followed={followed} onFollow={tap}
                  at={shown.at} onPick={(at) => setPicks((was) => ({ ...was, [chart.title]: at }))}
                  readout={shown.readout}
                />
              )
              : (
                <p class="otwait" style={{ aspectRatio: `${FRAME.w} / ${FRAME.h}`, maxWidth: `${CHART_MOST}px` }}>
                  Playing the season out {REPLAY_DRAWS.toLocaleString()} times from each week…
                </p>
              )}
          </Fragment>
        );
      })}
    </section>
  );
}
