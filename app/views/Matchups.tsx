/**
 * Every head to head in the league this week, with a live win
 * probability.
 *
 * The points are whatever the league has scored so far. The probability
 * is drawn from the week's projections, counting only the part of each
 * game still to play, so a side behind with everybody done reads zero.
 *
 * A card pairs the two lineups slot by slot. A player who is done shows
 * bright points and no projection, one playing gets a green tint on his
 * half of the row, and one yet to kick off shows a faint one.
 *
 * Your own game comes first, so the shared picture of the week has it.
 */

import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import { statsSay } from "../lib/boxScore.ts";
import {
  hasLineup, lineFor, linesFor, settledGames, standingFor, starterState,
  type GameState, type InGameStatus, type Lines,
} from "../lib/matchups.ts";
import type {
  League, Matchup, Pickup, PlayerWeek, Roster, Side,
} from "../lib/providers.ts";
import { scoredSays, type Pays, type Player } from "../lib/scoring.ts";
import { layoutGame, layoutWeek, shareLayout } from "../lib/shareImage.ts";
import type { ShareGame } from "../lib/shareImage.ts";
import { catchShiftOf, type SlateRow, type WeekRef } from "../lib/slate.ts";
import type { RecapWeek } from "../lib/recapWeek.ts";
import { pregameOf, reportFor } from "../lib/weekReport.ts";
import { Advice, nameOf, pct, pctPair } from "./Advice.tsx";
import { useLastWeekReport } from "./lastWeekReport.ts";
import { PlayerName } from "./PlayerName.tsx";
import { Reading } from "./Reading.tsx";
import { NOTHING_KICKED_OFF, useLiveWeek, type WeekPoll } from "./scoreboard.ts";
import { ShareButton } from "./ShareButton.tsx";
import { WeekPicker } from "./WeekPicker.tsx";
import { WeekReport } from "./WeekReport.tsx";

interface Props {
  games: Matchup[];
  rows: Map<string, SlateRow>;
  /** the board in this league's terms, for the players the slate leaves out */
  players: Player[];
  /** your own team's name in the league, so your game can be told apart */
  mine: string;
  /** the slots the league starts, for the lineup it says you could put out */
  slots: string[] | null;
  /** what this league pays, since the remainder engine scores its own plays */
  pays: Pays;
  /** what the board paid a catch, so its week lines move to this league's */
  boardPerCatch?: number | undefined;
  /** whose scoreboard says where each game is, which is the league's own */
  provider?: League["provider"] | undefined;
  /** the page's scoreboard poll, which the league's points are read on too */
  scoreboard?: WeekPoll | null;
  season: number;
  week: number;
  /** the league's own name, which the shared picture is headed with */
  league?: string;
  status?: string;
  /** every team's players, so the review knows who was a free agent */
  rosters?: Roster[];
  /** players added off waivers or free agency, for the pickups that hurt */
  pickups?: Pickup[] | undefined;
  /** every player's week, where the provider will say */
  weekPointsFor?: (() => Promise<PlayerWeek[]>) | undefined;
  /** reads the week before, recapped while no game this week is over */
  lastWeek?: (() => Promise<RecapWeek>) | undefined;
  /** the week dropdown, so a past week's games and recap are a tap away */
  picker?: {
    weeks: WeekRef[]; picked: WeekRef | null; onWeek: (w: WeekRef) => void;
  } | undefined;
  /** opens a player's sheet, since every name on the page opens one */
  onMore?: (key: string) => void;
}

/** what the hover says about a player the sideline has */
const HURT_SAYS: Record<InGameStatus, string> = {
  out: "out for the game",
  doubtful: "doubtful to return",
  questionable: "questionable to return",
};

/** one player on one side of a row, mirrored when he is the away side */
function StarterCell(
  { starter, rows, states, lines, at, remainder, stillToCome, onMore }: {
    starter: Side["starters"][number] | undefined;
    rows: Map<string, SlateRow>;
    states: Map<string, GameState>;
    lines: Lines;
    at: 0 | 1;
    remainder: Map<string, number[]> | null;
    /** what each starter still adds on average, from the card's own draws */
    stillToCome: Map<string, number>;
    onMore?: ((key: string) => void) | undefined;
  },
) {
  if (!starter) {
    return <div class={"player " + (at ? "away" : "home")} />;
  }

  const line = lineFor(starter, rows, lines);
  const state = starterState(starter, rows, states, lines);
  const playing = state?.where === "in";
  const hurt = state?.hurt?.get(starter.key);
  const done = !state || state.left <= 0 || hurt === "out";
  const simmed = !done && remainder?.has(starter.key);
  const toCome = done ? null : stillToCome.get(starter.key) ?? null;
  // what he is on course to finish with, since the bare remainder
  // read like a second projection nobody could place
  const onCourse = toCome === null ? null : starter.points + toCome;
  // against his pregame number, once his game has started
  const swing = onCourse !== null && line && playing
    ? onCourse - line.blend : 0;
  const tone = swing > 0 ? " up" : swing < 0 ? " below" : "";
  const hurtSays = hurt ? HURT_SAYS[hurt] : "";
  const reading = toCome === null
    ? hurtSays || undefined
    : `projected ${scoredSays(onCourse!)}` +
      (line && playing ? ` against ${line.blend.toFixed(1)} pregame` : "") +
      `, ${toCome.toFixed(1)} still to come` +
      (simmed ? ", from the simulation" : line?.stock ? ", no projection so a typical week at his position" : "") +
      (hurtSays ? `, ${hurtSays}` : "");

  return (
    <div
      class={"player " + (at ? "away" : "home") + (playing ? " live" : "") +
        (done ? " done" : "")}
    >
      <PlayerName
        name={nameOf(starter.key, rows, lines, starter.name)}
        team={line?.team}
        stats={statsSay(starter.stats, line?.position)}
        onOpen={onMore ? () => onMore(starter.key) : undefined}
      />
      <span class="num">
        <b>{scoredSays(starter.points)}</b>
        <i class={tone} title={reading}>
          {onCourse === null ? "" : scoredSays(onCourse)}
        </i>
      </span>
    </div>
  );
}

type Starter = Side["starters"][number];

/** where the league name and week come from, for a picture to share */
export interface ShareOf {
  league: string;
  week: number;
  /** a week still to come, which the picture shows as projected */
  ahead?: boolean | undefined;
}

/** one card's worth of the picture: the two sides as the card reads them */
export function shareGameOf(
  game: Matchup, odds: [number, number], projected: [number, number],
): ShareGame {
  return {
    sides: [0, 1].map((at) => ({
      name: game.sides[at]!.owner,
      points: game.sides[at]!.points,
      projected: projected[at]!,
      odds: odds[at]!,
    })) as ShareGame["sides"],
  };
}

/**
 * The rows of one card: a slot, and the player each side has in it.
 *
 * Pairing the two lists by position put one side's kicker opposite the
 * other side's defence whenever the two were set in different orders,
 * and the chip between them then named neither. So each row takes the
 * slot from the first side and fills the other half with that side's
 * first unused starter in the same slot.
 */
export function pairedRows(game: Matchup): {
  slot: string; home?: Starter; away?: Starter;
}[] {
  const left = [...game.sides[0].starters];
  const right = [...game.sides[1].starters];
  const rows: { slot: string; home?: Starter; away?: Starter }[] = [];

  for (const home of left) {
    const at = right.findIndex((s) => s.slot === home.slot);
    const away = at >= 0 ? right.splice(at, 1)[0] : undefined;

    rows.push({ slot: home.slot, home, ...(away ? { away } : {}) });
  }

  for (const away of right) {
    rows.push({ slot: away.slot, away });
  }

  return rows;
}

/** a slot's name short enough for the chip's column, which is one width on every row */
const SLOT_CHIP: Record<string, string> = {
  SUPER_FLEX: "SFLX", WRRB_FLEX: "W/R", REC_FLEX: "W/T",
};

function Lineups(
  { game, rows, states, lines, remainder, stillToCome, onMore }: {
    game: Matchup;
    rows: Map<string, SlateRow>;
    states: Map<string, GameState>;
    lines: Lines;
    remainder: Map<string, number[]> | null;
    /** what each starter still adds on average, from the card's own draws */
    stillToCome: Map<string, number>;
    onMore?: ((key: string) => void) | undefined;
  },
) {
  return (
    <div class="lineups">
      {pairedRows(game).map((row, i) => (
        <div class="slot" key={row.slot + i}>
          <StarterCell
            starter={row.home} rows={rows} states={states} lines={lines} at={0}
            remainder={remainder} stillToCome={stillToCome} onMore={onMore}
          />
          <span class="chip" title={row.slot}>{SLOT_CHIP[row.slot] ?? row.slot}</span>
          <StarterCell
            starter={row.away} rows={rows} states={states} lines={lines} at={1}
            remainder={remainder} stillToCome={stillToCome} onMore={onMore}
          />
        </div>
      ))}
    </div>
  );
}

export function Game(
  {
    game, rows, states, slots, lines, mine, remainder, onMore, share,
    withAdvice = true, folds = false,
  }: {
    game: Matchup;
    rows: Map<string, SlateRow>;
    states: Map<string, GameState>;
    slots: string[] | null;
    lines: Lines;
    mine: number;
    remainder: Map<string, number[]> | null;
    onMore?: ((key: string) => void) | undefined;
    /** with a league and a week, the card can be shared as a picture */
    share?: ShareOf | undefined;
    /** the matchup tab says this above the lineup, so its card leaves it out */
    withAdvice?: boolean;
    /**
     * Whether the lineups wait behind a tap. Six games of nine rows each
     * made the league tab ten phone screens long, with the standings and
     * the recap either end of it; the score and the odds are what a
     * reader scans the other games for.
     */
    folds?: boolean;
  },
) {
  const [open, setOpen] = useState(!folds);
  const { odds, projected, toCome } = useMemo(
    () => standingFor(game, { rows, states, lines, remainder }),
    [game, rows, states, lines, remainder],
  );

  const said = pctPair(odds[0]);

  return (
    <div
      class={"card plain matchup" + (mine >= 0 ? " on" : "") +
        (withAdvice ? "" : " alone")}
    >
      {game.sides.map((side, at) => (
        <div class={"team" + (at ? " away" : "")} key={side.owner + at}>
          <span class="nm">{side.owner}</span>
          <span class="big">{scoredSays(side.points)}</span>
          {hasLineup(side)
            ? (
              <>
                <span class="val" title="projected">
                  {scoredSays(projected[at]!)}
                </span>
                <span class="val win">{said[at]}</span>
              </>
            )
            : <span class="val hint">no lineup set</span>}
        </div>
      ))}
      <div
        class="odds"
        title={`${game.sides[0].owner} ${said[0]}, ` +
          `${game.sides[1].owner} ${said[1]}`}
      >
        <u style={{ width: pct(odds[0]) }} />
      </div>
      {share && open && (
        <ShareButton
          only
          label="share"
          onShare={() => shareLayout(layoutGame(
            share.league, share.week, shareGameOf(game, odds, projected),
            share.ahead))}
        />
      )}
      {folds && (
        <button
          class="unfold"
          aria-expanded={open}
          onClick={() => setOpen((on) => !on)}
        >
          {open ? "hide lineups" : "show lineups"}
          <svg
            class={"chev" + (open ? " open" : "")}
            viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"
          >
            <path
              d="M4 6l4 4 4-4" fill="none" stroke="currentColor"
              stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
            />
          </svg>
        </button>
      )}
      {open && mine >= 0 && withAdvice && (
        <Advice
          side={game.sides[mine]!}
          against={game.sides[1 - mine]!}
          slots={slots}
          rows={rows}
          states={states}
          lines={lines}
          odds={odds[mine]!}
          remainder={remainder}
          onMore={onMore}
        />
      )}
      {open && (
        <Lineups
          game={game} rows={rows} states={states} lines={lines}
          remainder={remainder} stillToCome={toCome} onMore={onMore}
        />
      )}
    </div>
  );
}

export function Matchups(
  {
    games: asRead, rows, players, mine, slots, pays, boardPerCatch, provider,
    scoreboard, season, week, league, status, rosters, pickups, weekPointsFor, lastWeek,
    picker, onMore,
  }: Props,
) {
  const shift = catchShiftOf(pays, boardPerCatch);
  const lines = useMemo(
    () => linesFor(players, week, shift), [players, week, shift]);
  const live = useLiveWeek(season, week, pays, provider, scoreboard);
  // a week ahead is not polled, and every game in it is still to kick off
  const ahead = Boolean(picker?.picked?.ahead && picker.picked.week === week);
  const states = ahead ? NOTHING_KICKED_OFF : live.states;
  const { remainder, read, trouble } = live;
  const games = useMemo(
    () => settledGames(asRead, rows, states, lines),
    [asRead, rows, states, lines],
  );

  /** your own game first */
  const ordered = useMemo(() => {
    const isMine = (game: Matchup) =>
      game.sides.some((s) => s.owner === mine);

    return [...games].sort((a, b) => Number(isMine(b)) - Number(isMine(a)));
  }, [games, mine]);

  const [weeks, setWeeks] = useState<PlayerWeek[] | null>(null);
  const asksWeek = useRef(weekPointsFor);

  asksWeek.current = weekPointsFor;

  useEffect(() => {
    const asks = asksWeek.current;

    if (!asks) {
      setWeeks(null);

      return;
    }

    let stale = false;

    asks()
      .then((got) => { if (!stale) { setWeeks(got); } })
      // the review reads better without the free agents than not at all
      .catch(() => { if (!stale) { setWeeks(null); } });

    return () => { stale = true; };
  }, [season, week, Boolean(weekPointsFor)]);

  const rostered = useMemo(
    () => new Set((rosters ?? []).flatMap(
      (team) => team.keys.map((player) => player.key))),
    [rosters],
  );

  /** how every game looked before anybody kicked off */
  const pregame = useMemo(
    () => games.length ? pregameOf(games, rows, lines) : [],
    [games, rows, lines],
  );

  // a week before the newest one built is over, whatever the scoreboard says
  const built = picker?.weeks.filter((w) => !w.ahead);
  const newest = built?.[built.length - 1]?.week;
  const over = newest !== undefined && week < newest;
  const report = useMemo(
    () => states && league && games.length
      ? reportFor({
        league, week, games, rows, states, lines, slots, pregame,
        ...(weeks ? { weeks } : {}),
        rostered,
        mine,
        over,
        ...(pickups ? { pickups } : {}),
      })
      : null,
    [states, league, games, rows, lines, slots, week, pregame, weeks, rostered, mine, over, pickups],
  );

  // the newest week is the coming one from Tuesday on, so without this the
  // recap would only ever be up for a few hours on Monday night
  const thisWeekDone = Boolean(report && report.finished > 0);
  const before = useLastWeekReport(
    Boolean(report) && !thisWeekDone, lastWeek,
    { league, season, week, players, catchShift: shift, slots, rostered, mine, pickups },
  );
  // a week ahead has nothing to look back on, this week's or last
  const recap = ahead ? null : thisWeekDone ? report : before;

  const shareWeek = () => {
    if (!states || !league) {
      return;
    }

    shareLayout(layoutWeek({
      league,
      week,
      ahead,
      games: ordered.map((game) => {
        const { odds, projected } = standingFor(
          game, { rows, states, lines, remainder });

        return shareGameOf(game, odds, projected);
      }),
    }));
  };

  return (
    <>
      {picker && picker.weeks.length > 1 && (
        <div class="weekbar">
          <WeekPicker
            weeks={picker.weeks} picked={picker.picked} onWeek={picker.onWeek}
          />
        </div>
      )}

      <div class="sharebar">
        {ahead
          ? <p class="hint">projected: each roster's best lineup for week {week}</p>
          : read
          ? (
            <p class="hint">
              as of {read.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
            </p>
          )
          : <Reading>loading week {week}'s scoreboard...</Reading>}

        {league && states && ordered.length > 0 && (
          <ShareButton label="share week" onShare={shareWeek} />
        )}
      </div>

      {(status || trouble) && <p class="hint">{status || trouble}</p>}

      {!ordered.length && <p class="hint">No other games this week yet.</p>}

      <div class="cards wide">
        {states && ordered.map((game, at) => (
          <Game
            key={game.sides[0].owner + "/" + game.sides[1].owner + at}
            game={game}
            rows={rows}
            states={states}
            slots={slots}
            lines={lines}
            mine={game.sides.findIndex((s) => s.owner === mine)}
            remainder={remainder}
            onMore={onMore}
            share={league ? { league, week, ahead } : undefined}
            folds={!game.sides.some((s) => s.owner === mine)}
          />
        ))}
      </div>

      {recap && <WeekReport report={recap} />}
    </>
  );
}
