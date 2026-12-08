/**
 * A week after the coming one, priced before anybody has built it.
 *
 * Only the coming week gets a slate: the build needs this week's snaps,
 * the injury report and a forecast, and none of those exist for a game a
 * month away. The board does carry a line for every week still to come,
 * each player's week blended with Sleeper's in the board's own scoring,
 * and that is what a week ahead is priced from. Laid out as a slate, the
 * matchup pages read it the way they read a built week, so nothing past
 * this file has to know the week is a projection.
 *
 * A week that far out has nothing to say about a sore hamstring, so the
 * injury report counts only where it keeps a man out for weeks: a man on
 * reserve, ruled out, suspended or done for the season is priced at his
 * measured chance of being back by then.
 */

import { playsByWeek, SEASON_WEEKS, statusOf, type Listed } from "./availability.ts";
import { slotTakesIn, type Line } from "./matchups.ts";
import type { Matchup, Played, Side } from "./providers.ts";
import type { Player } from "./scoring.ts";
import { startingSlots } from "./seasonStats.ts";
import type { Slate, SlateRow, WeekRef } from "./slate.ts";

/**
 * The weeks after the newest one built, up to `last`, for the picker.
 * They have no file, and say so.
 */
export function weeksAhead(built: WeekRef[], last: number): WeekRef[] {
  const newest = built[built.length - 1];

  if (!newest) {
    return [];
  }

  const end = Math.min(last, SEASON_WEEKS);

  return Array.from(
    { length: Math.max(0, end - newest.week) },
    (_, i): WeekRef => ({
      season: newest.season, week: newest.week + 1 + i, file: "", ahead: true,
    }),
  );
}

/**
 * The last week a league plays: its regular season, then a round a week
 * for as many rounds as its bracket takes. Without a league, the end of
 * the NFL's regular season.
 */
export function lastWeekOf(
  league: { lastRegularWeek?: number | null; playoffTeams?: number | null } | null,
): number {
  if (!league?.lastRegularWeek) {
    return SEASON_WEEKS;
  }

  const teams = league.playoffTeams ?? 0;
  const rounds = teams < 2 ? 0 : Math.ceil(Math.log2(teams));

  return Math.min(SEASON_WEEKS, league.lastRegularWeek + rounds);
}

/** the players' statuses that still count a week or more out */
function chanceThen(
  p: Player, his: Listed | undefined, coming: number, week: number,
): number {
  if (!his) {
    return 1;
  }

  // a whole season's games, so a healthy week counts as a week played
  // and only the list takes anything off
  const plays = playsByWeek(SEASON_WEEKS - 1, statusOf(his), coming, p.bye);

  return plays[week - coming] ?? 1;
}

/**
 * A week ahead as a slate, off the board as it ships, before any league's
 * scoring is applied: `perCatch` is what the board paid a catch, so the
 * page moves the rows to the league's price the same way it moves a built
 * week. A player with no line for the week, a bye or a defence the board
 * does not price week by week, has no row, and the page falls back as it
 * does for a built week: a zero on a bye, the position's usual otherwise.
 */
export function slateAhead(input: {
  players: Player[];
  season: number;
  week: number;
  /** the week being played now, which the injury report speaks for */
  coming: number;
  perCatch: number;
  listed: Map<string, Listed>;
}): Slate {
  const { week, coming, listed } = input;
  const rows: SlateRow[] = [];

  for (const p of input.players) {
    const said = p.weeks?.find((w) => w.w === week);
    const game = p.game ?? {};
    const ev = game["ev"] ?? 0;

    if (!said || (said.blend === undefined && !ev)) {
      continue;
    }

    const line = said.blend ?? said.of * ev;
    const chance = chanceThen(p, listed.get(p.key), coming, week);
    // his season game's shape, laid around the week's line
    const at = (q: string) => (ev > 0 && game[q] !== undefined ? game[q]! * (line / ev) : line);
    const round = (v: number) => Number(v.toFixed(1));
    const blend = round(line * chance);
    const opp = said.opp ?? "";
    const his = listed.get(p.key);
    // a chance of missing the game takes the bottom off the week, the way
    // the coming week's markdown does; the top two bands are what he does
    // when he plays, and a man who will not play has nothing anywhere
    const band = (q: string, survives: number) =>
      chance === 0 || chance < survives ? 0 : round(at(q));

    rows.push({
      playerId: p.key,
      name: p.name,
      position: p.position,
      team: p.team ?? "",
      opponent: opp.replace(/^[v@]\s*/, ""),
      home: !opp.startsWith("@"),
      ours: blend,
      sleeper: null,
      blend,
      floor: band("low", 0.9),
      q1: band("q1", 0.75),
      q3: band("q3", 0),
      ceiling: band("high", 0),
      catches: (said.catches ?? 0) * chance,
      questionable: false,
      ruledOut: chance === 0,
      lineFrom: "board",
      ...(his ? { status: his.status } : {}),
      gamesMissedRecent: 0,
      absenceShare: 0,
      ...(chance < 1 ? { playChance: chance } : {}),
    });
  }

  return {
    season: input.season,
    week,
    generated: "",
    preseason: false,
    perCatch: input.perCatch,
    rows,
    ahead: true,
  };
}

/** the positions a lineup slot is ever asked to take */
const POSITIONS = ["QB", "RB", "WR", "TE", "K", "DEF"];

/**
 * The lineup a side would set for a week ahead: the most points its
 * roster can put out that week, by each player's line for it.
 *
 * Sleeper hands back today's lineup for a week nobody has set, which
 * starts a man on bye in the week of his bye and a man on reserve in every
 * week. Each player, best first, takes the narrowest open slot that takes
 * him, so a back fills the back's slot before the flex, which for the
 * nested slots every league uses is the best lineup there is.
 */
export function projectedSide(
  side: Side,
  slots: string[] | null,
  lineOf: (player: Played & { slot?: string }) => Line | null,
): Side {
  const open = side.starters.length
    ? side.starters.map((s) => s.slot)
    : startingSlots(slots);
  const width = (slot: string) =>
    POSITIONS.filter((pos) => slotTakesIn(slot, pos, slots)).length || POSITIONS.length;
  const order = open.map((slot, at) => ({ slot, at }))
    .sort((a, b) => width(a.slot) - width(b.slot) || a.at - b.at);
  const everyone = [...side.starters, ...side.bench].map((player) => {
    const line = lineOf(player);

    return { player, line, points: line?.blend ?? 0 };
  });
  const filled = new Array<(typeof everyone)[number] | null>(open.length).fill(null);
  const used = new Set<string>();

  for (const one of [...everyone].sort((a, b) => b.points - a.points)) {
    const position = one.line?.position;

    if (!position || used.has(one.player.key)) {
      continue;
    }

    const free = order.find(({ slot, at }) =>
      filled[at] === null && slotTakesIn(slot, position, slots));

    if (free) {
      filled[free.at] = one;
      used.add(one.player.key);
    }
  }

  const starters = filled.flatMap((one, at) => one
    ? [{ ...one.player, slot: open[at]!, points: 0 }]
    : []);
  const bench = everyone
    .filter((one) => !used.has(one.player.key))
    .map(({ player }) => {
      const { slot: _slot, ...rest } = player as Played & { slot?: string };

      return { ...rest, points: 0 };
    });

  return { ...side, starters, bench, points: 0, adjustment: 0 };
}

/** every game of a week ahead with both sides set the way that week would want */
export function projectedGames(
  games: Matchup[], slots: string[] | null,
  lineOf: (player: Played & { slot?: string }) => Line | null,
): Matchup[] {
  return games.map((game) => ({
    ...game,
    sides: [
      projectedSide(game.sides[0], slots, lineOf),
      projectedSide(game.sides[1], slots, lineOf),
    ],
  }));
}
