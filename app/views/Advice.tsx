/**
 * Your lineup against the best one you could put out.
 *
 * Both are drawn against the same opponent, so the gap between the two
 * is the lineup rather than the drawing. The matchup card and the start
 * view both show this, so it lives on its own.
 */

import { useMemo } from "preact/hooks";

import {
  bestLineupFor, hasLineup, standingFor, type GameState, type Lines,
} from "../lib/matchups.ts";
import { wholePair } from "../lib/pctPair.ts";
import type { Side } from "../lib/providers.ts";
import type { SlateRow } from "../lib/slate.ts";

/**
 * A share as a whole percentage, except under 5% and over 95%. There a
 * point is a big share of what is left: 1% and 4% are four times apart,
 * and a game rounded to 100% or 0% reads as over when it is not. The
 * tenth says both.
 */
export function pct(share: number): string {
  const percent = 100 * share;

  if (percent === 0 || percent === 100 || (percent >= 5 && percent <= 95)) {
    return percent.toFixed(0) + "%";
  }

  // rounded toward the middle, so 99.97 says 99.9 and 0.04 says 0.1:
  // only a settled game prints as 100 or 0. The tenths are snapped first
  // because 0.001 * 1000 comes out a hair over 1 and ceiled to 0.2.
  const inTenths = Math.round(percent * 1e8) / 1e7;
  const tenths = percent > 95
    ? Math.floor(inTenths) / 10
    : Math.ceil(inTenths) / 10;

  // 4.96 rounds toward the middle to 5.0, which is whole territory
  return tenths >= 5 && tenths <= 95 ? tenths.toFixed(0) + "%" : tenths.toFixed(1) + "%";
}

const whole = (share: number) => share >= 0.05 && share <= 0.95;

/**
 * Both sides of one game. When both print whole they are made to add
 * up to 100; a side under 5% or over 95% keeps its tenths, and those
 * already add up.
 */
export function pctPair(odds: number): [string, string] {
  if (!whole(odds) || !whole(1 - odds)) {
    return [pct(odds), pct(1 - odds)];
  }

  return wholePair(odds).map((n) => n + "%") as [string, string];
}

/**
 * A gain, in whole points of win probability. Every percentage on the
 * page is whole, so a swap worth a third of a point says so in words
 * rather than rounding away to nothing.
 */
export const gainPct = (share: number) =>
  100 * share < 0.5 ? "<1%" : "+" + pct(share);

/**
 * The smallest gain the page will suggest acting on. Under a point of
 * win chance the simulation cannot tell a move from standing still, and
 * a list of moves worth "<1%" is a list of reasons to fiddle.
 */
export const WORTH_A_MOVE = 0.01;

/**
 * Whatever anybody calls this player: the week, the board, the provider, or
 * failing all three his key. The key is a name with its spaces taken out,
 * so falling straight to it printed "treysmack" on a kicker's row.
 */
export const nameOf = (
  key: string, rows: Map<string, SlateRow>, lines: Lines, said?: string,
) => rows.get(key)?.name ?? lines.get(key)?.name ?? said ?? key;

/** what the provider calls every player in a game, by the key a lineup uses */
export const namesIn = (sides: Side[]) => new Map(
  sides.flatMap((side) => [...side.starters, ...side.bench])
    .map((player) => [player.key, player.name] as const),
);

/** the starters whose team has no game this week */
export const onBye = (side: Side, rows: Map<string, SlateRow>) =>
  side.starters
    .filter((starter) => rows.get(starter.key)?.bye)
    .map((starter) => starter.key);

interface Props {
  side: Side;
  against: Side;
  slots: string[] | null;
  rows: Map<string, SlateRow>;
  states: Map<string, GameState>;
  lines: Lines;
  /** how often you win with the lineup you have, where the caller has it */
  odds?: number;
  /** what the remainder engine says a player in a live game still has to come */
  remainder?: Map<string, number[]> | null;
  /** opens a player's sheet, where the page has one to open */
  onMore?: (key: string) => void;
  /**
   * Under the matchup tab's scoreline, which already says the win chance
   * and lists who is on bye, so the advice is only the swaps.
   */
  lean?: boolean;
}

/**
 * A player's name where tapping it opens his sheet. Every name on the page
 * opens the same sheet, so they all have to look alike and none of them
 * can be a bare span some readers learn is dead.
 */
export function Who(
  { name, onOpen }: { name: string; onOpen?: (() => void) | undefined },
) {
  if (!onOpen) {
    return <>{name}</>;
  }

  return (
    <button
      class="who link"
      onClick={(e) => { e.stopPropagation(); onOpen(); }}
    >
      {name}
    </button>
  );
}

export function Advice(
  { side, against, slots, rows, states, lines, odds, remainder, onMore, lean }: Props,
) {
  const said = useMemo(() => namesIn([side, against]), [side, against]);
  const best = useMemo(
    () => bestLineupFor(side, against, slots, { rows, states, lines, remainder }),
    [side, against, slots, rows, states, lines, remainder],
  );
  const standing = useMemo(
    () => odds === undefined
      ? standingFor(
          { sides: [side, against] }, { rows, states, lines, remainder },
        ).odds[0]
      : odds,
    [odds, side, against, rows, states, lines, remainder],
  );

  if (!hasLineup(side)) {
    return (
      <div class="advice">
        <b>No lineup set.</b> Set your starters to see advice.
      </div>
    );
  }

  const idle = lean ? [] : onBye(side, rows);
  const byes = idle.length > 0 && (
    <p class="bye">
      {idle.map((key, at) => (
        <span key={key}>
          {at > 0 && ", "}
          <Who
            name={nameOf(key, rows, lines, said.get(key))}
            onOpen={onMore ? () => onMore(key) : undefined}
          />
        </span>
      ))}{" "}
      {idle.length === 1 ? "is" : "are"} on bye this week.
    </p>
  );

  // only the swaps worth a point or more are said, here and everywhere
  const swaps = best.swaps.filter((swap) => swap.gains >= WORTH_A_MOVE);

  if (!swaps.length && lean) {
    // nothing to do says nothing: the scoreline above already has the odds
    return null;
  }

  if (!swaps.length) {
    return (
      <div class="advice">
        <b>Your lineup wins {pct(standing)}.</b> No swap would raise it.
        {byes}
      </div>
    );
  }

  return (
    <div class="advice">
      {lean
        ? <b>Swaps that win you more: {pct(standing)} to {pct(best.odds)}.</b>
        : <><b>Your lineup wins {pct(standing)}.</b> With these swaps,{" "}
          {pct(best.odds)}.</>}
      {byes}
      <ul>
        {swaps.map((swap) => (
          <li key={swap.starts + swap.benches}>
            Start{" "}
            <Who
              name={nameOf(swap.starts, rows, lines, said.get(swap.starts))}
              onOpen={onMore ? () => onMore(swap.starts) : undefined}
            />{" "}
            over{" "}
            <Who
              name={nameOf(swap.benches, rows, lines, said.get(swap.benches))}
              onOpen={onMore ? () => onMore(swap.benches) : undefined}
            />{" "}
            at {swap.slot}{" "}
            <span class="gain">
              ({gainPct(swap.gains)} to win, outscores him{" "}
              {pct(swap.outscores)} of the time)
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
