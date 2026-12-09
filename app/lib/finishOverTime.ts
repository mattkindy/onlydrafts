/**
 * Where a player is projected to finish the season at his position, and
 * how that has moved week by week: "WR14, 182 points" before week 9.
 *
 * A finish is the season's total at the time: what he had scored in the
 * weeks already played, plus his points per game times the games he was
 * expected to play in the weeks left, injury report included. The weeks
 * left are counted to the end of the usual fantasy season, week 17.
 *
 * The weeks gone by are rebuilt from the board as it stood before each
 * week's first kickoff (`scripts/backfillFinish.ts`), and every build adds
 * the coming week (`scripts/buildSite.ts`), so the file grows a column a
 * week. Quarterbacks, backs, receivers and tight ends only: a kicker's or a
 * defence's finish moves with week-to-week luck more than anything a
 * projection knows.
 */

import { gamesNow, playsByWeek } from "./availability.ts";
import { payFor, scoredHere, type Pays, type Player } from "./scoring.ts";

/** the positions a finish is worked out for */
export const FINISH_POSITIONS = ["QB", "RB", "WR", "TE"];

/**
 * How deep each position's finish is kept: about three starters a team
 * in a twelve-team league at each. A player who never ranks this high in
 * any week is left out of the file, which keeps it small.
 */
export const FINISH_DEPTH: Record<string, number> = { QB: 36, RB: 72, WR: 96, TE: 36 };

/** the last week a fantasy season usually counts */
export const FANTASY_WEEKS = 17;

/** the three ways a catch is usually paid, which move a receiver's finish most */
export const ROOMS = { standard: 0, half: 0.5, ppr: 1 } as const;
export type Room = keyof typeof ROOMS;

/** a player's finish in each week the file has, null before he was on the board */
export interface FinishLine {
  rank: (number | null)[];
  points: (number | null)[];
}

export interface FinishFile {
  season: number;
  /** each column is the season as it looked before this week's first kickoff */
  weeks: number[];
  rooms: Record<Room, Record<string, FinishLine>>;
}

/** what he has scored in the weeks before `from`, from the lines the board kept */
export function scoredBefore(p: Player, from: number, pays: Pays): number {
  return (p.weeks ?? [])
    .filter((w) => w.w < from && w.played)
    .reduce((sum, w) => sum + payFor(w.played!, pays), 0);
}

/**
 * The games he is expected to play from `from` to the end of the fantasy
 * season: his bye left out, a listing on the injury report taking its
 * weeks, and the rest at the share of games his season says he plays.
 */
export function gamesAhead(p: Player, from: number, status: string | undefined): number {
  if (from > FANTASY_WEEKS) {
    return 0;
  }

  const games = gamesNow(p.sim?.games ?? p.games ?? 17, p.weeks, from, p.position);

  return playsByWeek(games, status, from, p.bye)
    .slice(0, FANTASY_WEEKS - from + 1)
    .reduce((sum, n) => sum + n, 0);
}

/** his season's total as it looked before `from`: banked plus expected */
export function seasonTotal(
  p: Player, from: number, status: string | undefined, pays: Pays,
): number {
  return scoredBefore(p, from, pays) + scoredHere(p, pays) * gamesAhead(p, from, status);
}

/**
 * Every player's finish at his position before `from`: the rank of his
 * season total among the players at his position, the best first.
 */
export function finishOf(
  players: Player[], from: number, statuses: Record<string, string>, pays: Pays,
): Map<string, { rank: number; points: number }> {
  const out = new Map<string, { rank: number; points: number }>();

  for (const position of FINISH_POSITIONS) {
    players
      .filter((p) => p.position === position)
      .map((p) => ({ key: p.key, points: seasonTotal(p, from, statuses[p.key], pays) }))
      .sort((a, b) => b.points - a.points || a.key.localeCompare(b.key))
      .forEach((p, i) => out.set(p.key, { rank: i + 1, points: p.points }));
  }

  return out;
}

/**
 * A room's scoring: the usual points for yards and touchdowns, which the
 * scoring falls back on for anything a league does not say, and a catch
 * paid what the room pays.
 */
export const paysIn = (room: Room): Pays => ({ rec: ROOMS[room] });

/** the room a league's scoring is nearest, by what it pays a catch */
export function roomOf(pays: Pays | null | undefined): Room {
  const each = pays?.["rec"] ?? 0;

  return each >= 0.75 ? "ppr" : each >= 0.25 ? "half" : "standard";
}

export const emptyFinish = (season: number): FinishFile =>
  ({ season, weeks: [], rooms: { standard: {}, half: {}, ppr: {} } });

/**
 * The file with the column for `week` worked out from the board as it
 * stands, put in its place or over the one already there. A player who
 * reaches nowhere near the top at his position in any column is dropped.
 */
export function withWeek(
  file: FinishFile, week: number, players: Player[], statuses: Record<string, string>,
): FinishFile {
  const had = file.weeks.indexOf(week);
  const weeks = had >= 0 ? file.weeks : [...file.weeks, week].sort((a, b) => a - b);
  const at = weeks.indexOf(week);
  const rooms = {} as FinishFile["rooms"];

  for (const room of Object.keys(ROOMS) as Room[]) {
    const now = finishOf(players, week, statuses, paysIn(room));
    const old = file.rooms[room] ?? {};
    const keys = new Set([...Object.keys(old), ...now.keys()]);
    const lines: Record<string, FinishLine> = {};

    for (const key of keys) {
      const before = old[key];
      // a column slots in where its week goes, everyone else's line widened to match
      const widen = (xs: (number | null)[] | undefined) => {
        const line = weeks.map((w) => {
          const was = file.weeks.indexOf(w);

          return was >= 0 ? xs?.[was] ?? null : null;
        });

        return line;
      };
      const rank = widen(before?.rank);
      const points = widen(before?.points);
      const here = now.get(key);

      rank[at] = here ? here.rank : null;
      points[at] = here ? Math.round(here.points) : null;
      lines[key] = { rank, points };
    }

    rooms[room] = lines;
  }

  return { season: file.season, weeks, rooms: pruned(rooms, players) };
}

/** only the players who ranked within their position's depth in some column of some room */
function pruned(rooms: FinishFile["rooms"], players: Player[]): FinishFile["rooms"] {
  const positionOf = new Map(players.map((p) => [p.key, p.position]));
  const kept = new Set<string>();

  for (const lines of Object.values(rooms)) {
    for (const [key, line] of Object.entries(lines)) {
      const depth = FINISH_DEPTH[positionOf.get(key) ?? ""] ?? 0;

      if (line.rank.some((r) => r !== null && r <= depth)) {
        kept.add(key);
      }
    }
  }

  // a player no longer on the board keeps whatever lines he earned
  for (const lines of Object.values(rooms)) {
    for (const [key, line] of Object.entries(lines)) {
      if (!positionOf.has(key) && line.rank.some((r) => r !== null)) {
        kept.add(key);
      }
    }
  }

  return Object.fromEntries(Object.entries(rooms).map(([room, lines]) => [
    room,
    Object.fromEntries(Object.entries(lines).filter(([key]) => kept.has(key))),
  ])) as FinishFile["rooms"];
}

/** a finish as the page says it: "WR14" */
export const finishSays = (position: string, rank: number) => `${position}${rank}`;
