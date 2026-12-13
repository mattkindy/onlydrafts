/**
 * The week in review for one league: who won what, and which players beat
 * or missed their pregame numbers.
 *
 * The awards count only games where nobody is left to play, because a
 * side with three players still to come has not scored its week yet.
 * While any game is going the report says it is provisional and gives
 * what it has. A player is measured against his own spread, so forty
 * from a back projected twenty five and twenty from a receiver projected
 * ten land in the same terms. The best lineup a side could have started
 * is worked in points, not win chance, since the week is over and there
 * is nothing left to draw. A player nobody has a line on is left out of
 * both, which can only understate what a side left on its bench. The
 * waiver team is that same best lineup, picked from the players nobody
 * in the league had.
 */

import { PASS_CATCHERS } from "./copula.ts";
import {
  lineFor, lineOf, standingFor, starterState,
  type Lines, type GameState, type Line,
} from "./matchups.ts";
import type { Matchup, PlayerWeek, Side } from "./providers.ts";
import { scoredSays, slotTakes } from "./scoring.ts";
import type { SlateRow } from "./slate.ts";
import { quantileOf, type Spread } from "./spread.ts";

/** the positions the report splits its over and under performers by */
export const POSITIONS = ["QB", "RB", "WR", "TE", "K", "DEF"];

/** what a league starts when it has not said, the same as the scoring does */
const DEFAULT_SLOTS = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"];

/** how many draws a pregame win chance is read off, once per game */
export const PREGAME_DRAWS = 800;

export type Award =
  | "highest" | "lowest" | "blowout" | "closest"
  | "lucky" | "unlucky" | "stolen" | "choke"
  | "beater" | "shortfall" | "bench" | "manager" | "swap";

export const AWARD_SAYS: Record<Award, string> = {
  highest: "top score",
  lowest: "low score",
  blowout: "blowout",
  closest: "nail biter",
  lucky: "lucky win",
  unlucky: "tough loss",
  stolen: "steal",
  choke: "choke",
  beater: "most over projection",
  shortfall: "most under projection",
  bench: "most points benched",
  manager: "best lineup call",
  swap: "worst lineup call",
};

/**
 * The ones given out, in the order the card reads them. A lucky win and a
 * tough loss say much what a steal and a choke do, and the best lineup
 * call is nearly always "nothing left on the bench", so those stay in
 * the picks and out of the card.
 */
export const AWARDS: Award[] = [
  "highest", "lowest", "blowout", "closest", "stolen", "choke",
  "beater", "bench", "swap",
];

export interface Superlative {
  award: Award;
  /** the team the award goes to */
  owner: string;
  /** the number it is given for */
  figure: string;
  /** what makes it the award, where the figure alone does not say */
  note: string | null;
  /** a share to fill a small bar with, where one says anything */
  fill?: number;
  /** whether the team it belongs to won, for the tick on that bar */
  won?: boolean;
}

/** one player's week, however he came by it */
export interface Scorer {
  key: string;
  name: string;
  position: string;
  /** the team that started him, or had him on the bench */
  owner: string;
  points: number;
}

/** one starter against his pregame line */
export interface PlayerNote extends Scorer {
  /** the middle of his pregame spread */
  line: number;
  /** and the whole of it, for the range bar drawn beside him */
  spread: Spread;
  /** where his points fall on that spread, 0 to 1 */
  quantile: number;
}

export interface PositionPick {
  position: string;
  over: PlayerNote | null;
  under: PlayerNote | null;
}

/** what one side scored, against the best it could have started */
export interface SideScore {
  owner: string;
  points: number;
  best: number;
  won: boolean;
}

/** a quarterback and one of his receivers, both over their lines */
export interface Stack {
  owner: string;
  /** the pro team the two of them play for */
  team: string;
  names: [string, string];
  points: number;
}

/** one slot of the best lineup nobody in the league had */
export interface WaiverStarter extends Scorer {
  slot: string;
}

/** a side's week, by the team that had it */
export interface SideTotal {
  owner: string;
  points: number;
}

/**
 * The best lineup a team could have put out from the waiver wire alone,
 * worked the way each side's own best lineup is: in points, once the
 * week is played. It is set against the week's finished sides, and
 * against yours and the side you played.
 */
export interface WaiverTeam {
  points: number;
  /** in the order the league lists its slots */
  starters: WaiverStarter[];
  /** where it would have finished among the week's finished sides, 1 the top */
  place: number;
  /** and how many sides finished, so a place past them all is the lowest */
  sides: number;
  /** your side, where the report knows which is yours and its game is over */
  you: (SideTotal & { against: SideTotal }) | null;
}

/**
 * A player a team added this week and started, who let it down: he
 * scored well under his line, or a player left on the bench who could
 * have taken his slot scored far more.
 */
export interface PickupNote extends PlayerNote {
  /** the bench player who could have had his slot, where he outscored him by a lot */
  benched: { name: string; points: number } | null;
}

/** everybody a manager started who scored nothing, with why where it is known */
export interface Zeroes {
  owner: string;
  names: string[];
}

export interface Report {
  league: string;
  week: number;
  games: number;
  /** how many of them have nobody left to play */
  finished: number;
  /** a game is still going, so the awards may yet change */
  provisional: boolean;
  /** the two the report leads with */
  player: PlayerNote | null;
  manager: Superlative | null;
  awards: Superlative[];
  /** every side's points, biggest first, with the league's middle */
  scores: SideScore[];
  median: number;
  positions: PositionPick[];
  /** the three biggest weeks against the line, and the three worst */
  best: PlayerNote[];
  worst: PlayerNote[];
  /** the highest scoring benched player at each position */
  benched: Scorer[];
  /** a starter who scored nothing at all, by the manager who started him */
  zeroes: Zeroes[];
  stack: Stack | null;
  /** the best lineup off the waiver wire, where the provider says who scored what */
  waiverTeam: WaiverTeam | null;
  /** pickups started this week who flopped, or kept a big week on the bench */
  pickups: PickupNote[];
}

/** how a game looked before anybody kicked off */
export interface Pregame {
  odds: [number, number];
  projected: [number, number];
}

export interface ReportInput {
  league: string;
  week: number;
  games: Matchup[];
  rows: Map<string, SlateRow>;
  states: Map<string, GameState>;
  /** the board in this league's terms, for the players the slate leaves out */
  lines?: Lines;
  /** the slots the league starts, for the lineup a side could have put out */
  slots?: string[] | null;
  /** each game as it looked pregame, in the order the games came in */
  pregame?: (Pregame | null)[];
  /** every player's week, for the free agents nobody started */
  weeks?: PlayerWeek[];
  /** the keys of every player somebody in the league has */
  rostered?: Set<string>;
  /** your own team's name, for the waiver team set against yours */
  mine?: string | undefined;
  /**
   * The week is known to be over, as every week before the one being
   * played is, so every game counts as final whatever the scoreboard
   * says. A feed that has moved on to this week, or lost a game, would
   * otherwise leave an old week's recap saying its numbers will move.
   */
  over?: boolean;
  /** players added off waivers or free agency, by the team and the week */
  pickups?: { owner: string; key: string; week: number }[];
}

type Starter = Side["starters"][number];

/** whatever anybody calls this player, and failing everybody his key */
const namedAs = (
  key: string, said: string | undefined, rows: Map<string, SlateRow>,
  lines?: Lines,
) => rows.get(key)?.name ?? lines?.get(key)?.name ?? said ?? key;

/** his own game has run out of clock, so what he has is what he gets */
function played(
  starter: Starter, rows: Map<string, SlateRow>,
  states: Map<string, GameState>, lines?: Lines,
): boolean {
  const state = starterState(starter, rows, states, lines);

  return !state || state.left <= 0;
}

const finishedGame = (
  game: Matchup, rows: Map<string, SlateRow>,
  states: Map<string, GameState>, lines?: Lines,
) => game.sides.every(
  (side) => side.starters.every((s) => played(s, rows, states, lines)));

/**
 * Every game as it looked before kickoff.
 *
 * Each team is put back to pre and each starter to no points. A side that
 * kept its points would read as a full week stacked on what it already has.
 */
export function pregameOf(
  games: Matchup[], rows: Map<string, SlateRow>, lines?: Lines,
  draws = PREGAME_DRAWS,
): Pregame[] {
  const before = new Map<string, GameState>();

  for (const game of games) {
    for (const side of game.sides) {
      for (const starter of side.starters) {
        const line = lineFor(starter, rows, lines);

        if (line?.team) {
          before.set(line.team, { where: "pre", left: 1 });
        }
      }
    }
  }

  return games.map((game) => {
    const { odds, projected } = standingFor(
      beforeKickoff(game), { rows, states: before, lines, draws });

    return { odds, projected };
  });
}

/** a side with nobody having scored yet */
const scoreless = (side: Side): Side => ({
  ...side,
  points: 0,
  starters: side.starters.map((starter) => ({ ...starter, points: 0 })),
  bench: side.bench.map((player) => ({ ...player, points: 0 })),
});

const beforeKickoff = (game: Matchup): Matchup => ({
  ...game,
  sides: [scoreless(game.sides[0]), scoreless(game.sides[1])],
});

/** where a matchup stood going into the last group of games it had to play */
export interface Turn {
  odds: [number, number];
  /** the first kickoff in that last group, in epoch ms */
  kickoff: number;
}

/**
 * Kickoffs this close to the last one count as the same group, so the 4:05
 * and 4:25 games, or a Monday doubleheader, are one window. The early and
 * late Sunday games are three hours apart.
 */
export const GROUP_SPAN = 2 * 60 * 60 * 1000;

/**
 * The kickoff of every NFL team a starter in this matchup plays for, or
 * null when a team that played has no kickoff to go on. A team with no
 * game at all is on a bye and is left out.
 */
export function kickoffsOf(
  game: Matchup, rows: Map<string, SlateRow>,
  states: Map<string, GameState>, lines?: Lines,
): Map<string, number> | null {
  const out = new Map<string, number>();

  for (const side of game.sides) {
    for (const starter of side.starters) {
      const team = lineFor(starter, rows, lines)?.team;
      const state = team ? states.get(team) : undefined;

      if (!team || !state) {
        continue;
      }

      if (state.kickoff === undefined) {
        return null;
      }

      out.set(team, state.kickoff);
    }
  }

  return out;
}

/** a side with its starters in the last group of games put back to no points */
function beforeGroup(side: Side, inGroup: (starter: Starter) => boolean): Side {
  const starters = side.starters.map(
    (starter) => inGroup(starter) ? { ...starter, points: 0 } : starter);

  return {
    ...side,
    starters,
    points: starters.reduce((sum, starter) => sum + starter.points, 0),
  };
}

/**
 * The matchup priced right before its last group of games kicked off: the
 * starters already done keep what they scored, and the rest have a whole
 * week to come. Null when every starter played in that one group, since
 * the pregame chance is the same thing, or when a kickoff is missing.
 */
export function turnOf(
  game: Matchup, rows: Map<string, SlateRow>,
  states: Map<string, GameState>, lines?: Lines, draws = PREGAME_DRAWS,
): Turn | null {
  const kickoffs = kickoffsOf(game, rows, states, lines);

  if (!kickoffs?.size) {
    return null;
  }

  const times = [...kickoffs.values()];
  const last = Math.max(...times);
  const from = Math.min(...times.filter((at) => at >= last - GROUP_SPAN));

  if (times.every((at) => at >= from)) {
    return null;
  }

  const inGroup = (starter: Starter) => {
    const team = lineFor(starter, rows, lines)?.team;
    const at = team ? kickoffs.get(team) : undefined;

    return at !== undefined && at >= from;
  };
  const before = new Map<string, GameState>();

  for (const side of game.sides) {
    for (const starter of side.starters) {
      const team = lineFor(starter, rows, lines)?.team;

      if (team) {
        before.set(team, inGroup(starter)
          ? { where: "pre", left: 1 }
          : { where: "post", left: 0 });
      }
    }
  }

  const goingIn: Matchup = {
    ...game,
    sides: [
      beforeGroup(game.sides[0], inGroup), beforeGroup(game.sides[1], inGroup),
    ],
  };
  const { odds } = standingFor(goingIn, { rows, states: before, lines, draws });

  return { odds, kickoff: from };
}

const EASTERN = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", weekday: "long", hour: "numeric",
  hourCycle: "h23",
});

function sundayWindow(hour: number): string {
  if (hour >= 19) {
    return "Sunday night";
  }

  if (hour >= 15) {
    return "the late games";
  }

  if (hour >= 12) {
    return "the early games";
  }

  return "the morning game";
}

const WINDOW_BY_DAY: Record<string, (hour: number) => string> = {
  Sunday: sundayWindow,
  Monday: () => "Monday night",
  Thursday: () => "Thursday night",
};

/** which games a kickoff starts, as a fan would say it, on Eastern time */
export function windowSays(kickoff: number): string {
  const parts = EASTERN.formatToParts(kickoff);
  const day = parts.find((part) => part.type === "weekday")?.value ?? "";
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  const says = WINDOW_BY_DAY[day];

  return says ? says(hour) : `${day}'s games`;
}

/** a player in the pool a best lineup is picked from */
interface Scored {
  key: string;
  points: number;
  position: string;
}

const scoredOf = (
  key: string, points: number, line: Line | null,
): Scored | null => line ? { key, points, position: line.position } : null;

function poolOf(
  side: Side, rows: Map<string, SlateRow>, lines?: Lines,
): Scored[] {
  const starters = side.starters.map(
    (s) => scoredOf(s.key, s.points, lineFor(s, rows, lines)));
  const bench = side.bench.map(
    (s) => scoredOf(s.key, s.points, lineOf(s.key, rows, lines)));

  return [...starters, ...bench].filter((his): his is Scored => his !== null);
}

/** how many positions a slot would take, so the narrowest one picks first */
const takesCount = (slot: string) =>
  POSITIONS.filter((position) => slotTakes(slot, position)).length;

const slotsOf = (slots: string[] | null | undefined) =>
  (slots?.length ? slots : DEFAULT_SLOTS)
    .map((slot, at) => ({ slot, at, takes: takesCount(slot) }))
    .filter((its) => its.takes > 0)
    .sort((a, b) => a.takes - b.takes);

/** a player picked for a slot, with where the league lists that slot */
interface Pick<T> {
  slot: string;
  at: number;
  his: T;
}

/**
 * The best lineup these players make, a slot at a time.
 *
 * Slots are filled narrowest first, so a superflex is not spent on the
 * quarterback the quarterback slot needed. A slot nobody here can fill is
 * left empty, which is what a manager with nobody for it would score.
 */
function bestLineupOf<T extends Scored>(
  pool: T[], slots: string[] | null | undefined,
): Pick<T>[] {
  const ranked = [...pool].sort((a, b) => b.points - a.points);
  const taken = new Set<string>();
  const picked: Pick<T>[] = [];

  for (const { slot, at } of slotsOf(slots)) {
    const his = ranked.find(
      (p) => !taken.has(p.key) && slotTakes(slot, p.position));

    if (!his) {
      continue;
    }

    taken.add(his.key);
    picked.push({ slot, at, his });
  }

  return picked;
}

const totalOf = (picked: Pick<Scored>[]) =>
  picked.reduce((sum, { his }) => sum + his.points, 0);

/** the most points this side could have started */
export function bestPointsFor(
  side: Side, slots: string[] | null | undefined,
  rows: Map<string, SlateRow>, lines?: Lines,
): number {
  return totalOf(bestLineupOf(poolOf(side, rows, lines), slots));
}

/** the one change that would have won the game */
export interface Swap {
  starts: string;
  benches: string;
  /** what the side would have won by after it */
  by: number;
}

/**
 * The single swap that turns this loss into a win, where there is one.
 *
 * Only the slot a bench player could have filled counts, so a kicker
 * standing in for a running back is not offered, and the best of them is
 * the one that wins by most.
 */
export function winningSwapOf(
  side: Side, against: number, slots: string[] | null | undefined,
  rows: Map<string, SlateRow>, lines?: Lines,
): Swap | null {
  const bench = side.bench
    .map((b) => ({ b, line: lineOf(b.key, rows, lines) }))
    .filter((his): his is { b: Side["bench"][number]; line: Line } =>
      his.line !== null);
  let best: Swap | null = null;

  for (const { b, line } of bench) {
    for (const starter of side.starters) {
      if (!slotTakes(starter.slot, line.position)) {
        continue;
      }

      const by = side.points - starter.points + b.points - against;

      if (by > 0 && (!best || by > best.by)) {
        best = {
          starts: namedAs(b.key, b.name, rows, lines),
          benches: namedAs(starter.key, starter.name, rows, lines),
          by,
        };
      }
    }
  }

  return best;
}

/** one side of one finished game, in the terms the awards are read off */
interface SideLine {
  owner: string;
  points: number;
  against: string;
  /** what he won by, negative when he lost */
  margin: number;
  /** the most he could have started, and how much of it he left out */
  best: number;
  left: number;
  /** how often he was winning this going into his last games, where known */
  chance: Chance | null;
  /** what he was projected to score, and what he beat it by */
  expected: number | null;
  over: number | null;
  swap: Swap | null;
}

/** a win chance, and the point in the week it was read at */
interface Chance {
  share: number;
  /** "going into Monday night", or "before kickoff" */
  when: string;
}

function chanceOf(
  turn: Turn | null, pregame: Pregame | null, which: 0 | 1,
): Chance | null {
  if (turn) {
    return {
      share: turn.odds[which], when: "going into " + windowSays(turn.kickoff),
    };
  }

  if (pregame) {
    return { share: pregame.odds[which], when: "before kickoff" };
  }

  return null;
}

function sideLinesOf(input: ReportInput): SideLine[] {
  const out: SideLine[] = [];

  for (const [at, game] of input.games.entries()) {
    if (!input.over && !finishedGame(game, input.rows, input.states, input.lines)) {
      continue;
    }

    const pregame = input.pregame?.[at] ?? null;
    const turn = turnOf(game, input.rows, input.states, input.lines);

    for (const which of [0, 1] as const) {
      const side = game.sides[which];
      const other = game.sides[1 - which]!;
      const best = bestPointsFor(side, input.slots, input.rows, input.lines);
      const expected = pregame?.projected[which] ?? null;
      const margin = side.points - other.points;

      out.push({
        owner: side.owner,
        points: side.points,
        against: other.owner,
        margin,
        best,
        left: Math.max(0, best - side.points),
        chance: chanceOf(turn, pregame, which),
        expected,
        over: expected === null ? null : side.points - expected,
        swap: margin < 0
          ? winningSwapOf(
            side, other.points, input.slots, input.rows, input.lines)
          : null,
      });
    }
  }

  return out;
}

/** the entry the scoring function likes most, or null when there are none */
function pickBy<T>(its: T[], score: (it: T) => number): T | null {
  let best: T | null = null;
  let mark = -Infinity;

  for (const it of its) {
    const at = score(it);

    if (at > mark) {
      best = it;
      mark = at;
    }
  }

  return best;
}

const won = (side: SideLine) => side.margin > 0;

const lost = (side: SideLine) => side.margin < 0;

const beat = (side: SideLine) =>
  `beat ${side.against} by ${scoredSays(side.margin)}`;

const asPct = (share: number) => Math.round(share * 100) + "%";

/** the sides whose chance is known, which the two upsets need */
const withChance = (sides: SideLine[]) =>
  sides.filter((side): side is SideLine & { chance: Chance } =>
    side.chance !== null);

/** "12% to win going into Monday night", the chance a result came from */
const oddsSays = (chance: Chance) => `${asPct(chance.share)} to win ${chance.when}`;

const withProjection = (sides: SideLine[]) =>
  sides.filter((side): side is SideLine & { over: number; expected: number } =>
    side.over !== null && side.expected !== null);

/** how each award is chosen and what it says, one entry a piece */
const AWARD_PICKS: Record<Award, (sides: SideLine[]) => Superlative | null> = {
  highest: (sides) => {
    const top = pickBy(sides, (s) => s.points);

    return top && {
      award: "highest", owner: top.owner, figure: scoredSays(top.points),
      note: `vs ${top.against}`,
    };
  },
  lowest: (sides) => {
    const low = pickBy(sides, (s) => -s.points);

    return low && {
      award: "lowest", owner: low.owner, figure: scoredSays(low.points),
      note: `vs ${low.against}`,
    };
  },
  blowout: (sides) => {
    const big = pickBy(sides.filter(won), (s) => s.margin);

    return big && {
      award: "blowout", owner: big.owner, figure: scoredSays(big.margin),
      note: beat(big),
    };
  },
  closest: (sides) => {
    const tight = pickBy(sides.filter((s) => !lost(s)), (s) => -s.margin);

    return tight && {
      award: "closest", owner: tight.owner,
      figure: scoredSays(Math.abs(tight.margin)),
      note: won(tight) ? beat(tight) : `tied with ${tight.against}`,
    };
  },
  lucky: (sides) => {
    const fortunate = pickBy(sides.filter(won), (s) => -s.points);

    return fortunate && {
      award: "lucky", owner: fortunate.owner,
      figure: scoredSays(fortunate.points),
      note: beat(fortunate),
    };
  },
  unlucky: (sides) => {
    const robbed = pickBy(sides.filter(lost), (s) => s.points);

    return robbed && {
      award: "unlucky", owner: robbed.owner,
      figure: scoredSays(robbed.points),
      note: `lost to ${robbed.against} by ${scoredSays(-robbed.margin)}`,
    };
  },
  stolen: (sides) => {
    const thief = pickBy(
      withChance(sides).filter(won), (s) => -s.chance.share);

    // a favourite winning has stolen nothing
    if (!thief || thief.chance.share >= 0.5) {
      return null;
    }

    return {
      award: "stolen", owner: thief.owner, figure: asPct(thief.chance.share),
      note: `${oddsSays(thief.chance)}, ${beat(thief)}`,
      fill: thief.chance.share,
      won: true,
    };
  },
  choke: (sides) => {
    const gone = pickBy(
      withChance(sides).filter(lost), (s) => s.chance.share);

    if (!gone || gone.chance.share <= 0.5) {
      return null;
    }

    return {
      award: "choke", owner: gone.owner, figure: asPct(gone.chance.share),
      note: `${oddsSays(gone.chance)}, lost to ${gone.against}`,
      fill: gone.chance.share,
      won: false,
    };
  },
  beater: (sides) => {
    const over = pickBy(withProjection(sides), (s) => s.over);

    return over && over.over > 0
      ? {
        award: "beater", owner: over.owner,
        figure: "+" + scoredSays(over.over),
        note: `${scoredSays(over.points)}, projected ${scoredSays(over.expected)}`,
      }
      : null;
  },
  shortfall: (sides) => {
    const under = pickBy(withProjection(sides), (s) => -s.over);

    return under && under.over < 0
      ? {
        award: "shortfall", owner: under.owner,
        figure: scoredSays(under.over),
        note: `${scoredSays(under.points)}, projected ${scoredSays(under.expected)}`,
      }
      : null;
  },
  bench: (sides) => {
    const waster = pickBy(sides, (s) => s.left);

    if (!waster || waster.left <= 0) {
      return null;
    }

    return {
      award: "bench", owner: waster.owner, figure: scoredSays(waster.left),
      // the scores strip already draws what every side left out
      note: `could have had ${scoredSays(waster.best)}`,
    };
  },
  manager: (sides) => {
    const sharp = pickBy(sides, (s) => -s.left);

    return sharp && {
      award: "manager", owner: sharp.owner, figure: scoredSays(sharp.left),
      note: sharp.left <= 0
        ? "nothing left on the bench"
        : `could have had ${scoredSays(sharp.best)}`,
    };
  },
  swap: (sides) => {
    const had = sides.filter(
      (side): side is SideLine & { swap: Swap } => side.swap !== null);
    const worst = pickBy(had, (s) => s.swap.by);

    return worst && {
      award: "swap", owner: worst.owner, figure: scoredSays(worst.swap.by),
      // short enough for two lines of a column in the picture
      note: `starting ${worst.swap.starts} instead of ${worst.swap.benches} would have won it`,
    };
  },
};

function awardsOf(sides: SideLine[]): Superlative[] {
  const out: Superlative[] = [];

  for (const award of AWARDS) {
    const given = AWARD_PICKS[award](sides);

    if (given) {
      out.push(given);
    }
  }

  return out;
}

const scoresOf = (sides: SideLine[]): SideScore[] =>
  sides
    .map((side) => ({
      owner: side.owner, points: side.points, best: side.best,
      won: side.margin > 0,
    }))
    .sort((a, b) => b.points - a.points);

/** the middle of the week, for the line down the scores strip */
function medianOf(scores: SideScore[]): number {
  if (!scores.length) {
    return 0;
  }

  const points = scores.map((s) => s.points).sort((a, b) => a - b);
  const at = Math.floor(points.length / 2);

  if (points.length % 2) {
    return points[at]!;
  }

  return (points[at - 1]! + points[at]!) / 2;
}

const noteOf = (
  starter: Starter, owner: string, line: Line, input: ReportInput,
): PlayerNote => ({
  key: starter.key,
  name: namedAs(starter.key, starter.name, input.rows, input.lines),
  position: line.position,
  owner,
  points: starter.points ?? 0,
  line: line.blend,
  spread: line.spread,
  quantile: quantileOf(line.spread, starter.points ?? 0),
});

/** a pickup's week as a flop, at or under this far up his spread */
const PICKUP_FLOP = 0.25;

/** and a bench player outscoring him by this much is a big week kept out */
const BENCH_BURN = 8;

/** the most pickups a recap names */
const PICKUPS_SHOWN = 4;

/**
 * Pickups started this week who let their team down. A waiver claim is
 * the one lineup call a manager made fresh that week, so how it went is
 * the part of a recap a league argues about.
 */
function pickupsOf(input: ReportInput): PickupNote[] {
  const added = new Set((input.pickups ?? [])
    .filter((p) => p.week === input.week)
    .map((p) => `${p.owner}|${p.key}`));

  if (!added.size) {
    return [];
  }

  const out: (PickupNote & { by: number })[] = [];

  for (const game of input.games) {
    for (const side of game.sides) {
      for (const starter of side.starters) {
        if (!added.has(`${side.owner}|${starter.key}`)) {
          continue;
        }

        const line = lineFor(starter, input.rows, input.lines);

        if (!line || line.blend <= 0 || !played(starter, input.rows, input.states, input.lines)) {
          continue;
        }

        const note = noteOf(starter, side.owner, line, input);
        const bench = pickBy(
          side.bench.filter((b) => {
            const its = lineOf(b.key, input.rows, input.lines);

            return its && slotTakes(starter.slot, its.position);
          }),
          (b) => b.points,
        );
        const burned = bench && bench.points - note.points >= BENCH_BURN ? bench : null;

        if (!burned && note.quantile > PICKUP_FLOP) {
          continue;
        }

        out.push({
          ...note,
          benched: burned
            ? { name: namedAs(burned.key, burned.name, input.rows, input.lines), points: burned.points }
            : null,
          by: burned ? burned.points - note.points : note.line - note.points,
        });
      }
    }
  }

  return out
    .sort((a, b) => b.by - a.by || a.name.localeCompare(b.name))
    .slice(0, PICKUPS_SHOWN)
    .map(({ by: _, ...note }) => note);
}

/** every starter in the league whose game is over, against his own spread */
function notesOf(input: ReportInput): PlayerNote[] {
  const out: PlayerNote[] = [];

  for (const game of input.games) {
    for (const side of game.sides) {
      for (const starter of side.starters) {
        const line = lineFor(starter, input.rows, input.lines);

        if (!line || !played(starter, input.rows, input.states, input.lines)) {
          continue;
        }

        // with no line to beat, any points at all read as a one in a
        // million week, so a player nobody expected to play is left out
        if (line.blend <= 0) {
          continue;
        }

        out.push(noteOf(starter, side.owner, line, input));
      }
    }
  }

  // a tie on the quantile breaks by name, so the same week reads the same
  // way twice
  return out.sort((a, b) =>
    b.quantile - a.quantile || a.name.localeCompare(b.name));
}

const positionsOf = (notes: PlayerNote[]): PositionPick[] =>
  POSITIONS.map((position) => {
    const his = notes.filter((note) => note.position === position);

    return {
      position,
      over: his[0] ?? null,
      under: his.length > 1 ? his[his.length - 1] ?? null : null,
    };
  });

/** the highest scoring benched player at each position */
function benchedOf(input: ReportInput): Scorer[] {
  const all: Scorer[] = [];

  for (const game of input.games) {
    for (const side of game.sides) {
      for (const player of side.bench) {
        const line = lineOf(player.key, input.rows, input.lines);

        if (!line) {
          continue;
        }

        all.push({
          key: player.key,
          name: namedAs(player.key, player.name, input.rows, input.lines),
          position: line.position,
          owner: side.owner,
          points: player.points,
        });
      }
    }
  }

  return POSITIONS
    .map((position) => pickBy(
      all.filter((his) => his.position === position), (his) => his.points))
    .filter((his): his is Scorer => his !== null && his.points > 0);
}

/** under a point, which for a starter is the same as not having played */
const ZERO = 1;

function zeroesOf(input: ReportInput): Zeroes[] {
  const by = new Map<string, string[]>();

  for (const game of input.games) {
    for (const side of game.sides) {
      for (const starter of side.starters) {
        const line = lineFor(starter, input.rows, input.lines);
        const over = played(starter, input.rows, input.states, input.lines);

        if (starter.points >= ZERO || (line && !over)) {
          continue;
        }

        by.set(side.owner, [
          ...by.get(side.owner) ?? [],
          namedAs(starter.key, starter.name, input.rows, input.lines),
        ]);
      }
    }
  }

  return [...by.entries()]
    .map(([owner, names]) => ({ owner, names }))
    .sort((a, b) => b.names.length - a.names.length);
}

/** a quarterback and one of his own receivers, both over their lines */
function stackOf(notes: PlayerNote[], input: ReportInput): Stack | null {
  const over = notes.filter(
    (note) => note.points > note.line && teamOf(note, input));
  let best: Stack | null = null;

  for (const passer of over.filter((note) => note.position === "QB")) {
    const team = teamOf(passer, input);

    for (const catcher of over) {
      if (
        catcher.owner !== passer.owner ||
        !PASS_CATCHERS.includes(catcher.position) ||
        teamOf(catcher, input) !== team
      ) {
        continue;
      }

      const points = passer.points + catcher.points;

      if (!best || points > best.points) {
        best = {
          owner: passer.owner,
          team: team ?? "",
          names: [passer.name, catcher.name],
          points,
        };
      }
    }
  }

  return best;
}

const teamOf = (note: PlayerNote, input: ReportInput) =>
  lineOf(note.key, input.rows, input.lines)?.team ?? null;

/**
 * Everybody nobody in the league had that week, with what he scored.
 *
 * The rosters read are today's, so a player on any side that week counts
 * as had, and one added since counts as free: the recap of last week
 * would otherwise leave out the man picked up off it on Wednesday. A
 * player dropped since cannot be told from one nobody ever had.
 */
function looseOf(input: ReportInput): Scorer[] | null {
  const weeks = input.weeks;

  if (!weeks?.length) {
    return null;
  }

  const rostered = input.rostered ?? new Set<string>();
  const had = new Set(input.games.flatMap((game) => game.sides.flatMap(
    (side) => [...side.starters, ...side.bench].map((his) => his.key))));
  const since = new Set((input.pickups ?? [])
    .filter((pickup) => pickup.week > input.week)
    .map((pickup) => pickup.key));
  const free = (key: string) =>
    !had.has(key) && (!rostered.has(key) || since.has(key));

  return weeks
    .filter((his) => free(his.key) && his.points > 0)
    .map((his): Scorer => ({
      key: his.key,
      name: his.name,
      position: his.position,
      // nobody had him, which is the whole point of the section
      owner: "",
      points: his.points,
    }));
}

/** the best lineup off the waiver wire, against the week's sides and yours */
function waiverTeamOf(
  input: ReportInput, sides: SideLine[],
): WaiverTeam | null {
  const loose = looseOf(input);

  if (!loose?.length || !sides.length) {
    return null;
  }

  const picked = bestLineupOf(loose, input.slots);

  if (!picked.length) {
    return null;
  }

  const points = totalOf(picked);
  const yours = input.mine
    ? sides.find((side) => side.owner === input.mine)
    : undefined;
  const against = yours && sides.find((side) => side.owner === yours.against);

  return {
    points,
    starters: [...picked]
      .sort((a, b) => a.at - b.at)
      .map(({ slot, his }) => ({ ...his, slot })),
    place: 1 + sides.filter((side) => side.points > points).length,
    sides: sides.length,
    you: yours && against
      ? {
        owner: yours.owner,
        points: yours.points,
        against: { owner: against.owner, points: against.points },
      }
      : null,
  };
}

/** past this far into either tail, a week reads as a boom or a bust */
const TAIL = 0.05;

/** how near his projection a week has to land to read as just that */
const PAR = 0.1;

/** 1st, 2nd, 3rd, 11th, 21st */
export function ordinalOf(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const end = teen ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";

  return n + end;
}

/**
 * Where a week's points fall on his spread, as a percentile a newcomer
 * reads: near the middle, about what he was projected; out in either
 * tail, a boom or a bust. The percentile stops at the 1st and the 99th,
 * since the far tail is a fitted curve and "1 in 340" claimed more than
 * it knew.
 */
export function quantileSays(quantile: number): string {
  if (Math.abs(quantile - 0.5) <= PAR) {
    return "about his usual";
  }

  const at = quantile > 0.5
    ? Math.min(99, Math.floor(quantile * 100))
    : Math.max(1, Math.ceil(quantile * 100));
  const tail = Math.min(quantile, 1 - quantile) < TAIL;

  return `${ordinalOf(at)} percentile` + (tail ? (quantile > 0.5 ? " boom" : " bust") : "");
}

/** what one player's week reads as next to his line */
export const noteSays = (note: PlayerNote) =>
  `${scoredSays(note.points)} line ${note.line.toFixed(1)}, ` +
  quantileSays(note.quantile);

export function reportFor(input: ReportInput): Report {
  const sides = sideLinesOf(input);
  const notes = notesOf(input);
  const finished = sides.length / 2;
  const best = notes.slice(0, 3);
  const awards = awardsOf(sides);
  const scores = scoresOf(sides);

  return {
    league: input.league,
    week: input.week,
    games: input.games.length,
    finished,
    provisional: finished < input.games.length,
    player: best[0] ?? null,
    manager: awards.find((given) => given.award === "beater") ?? null,
    awards,
    scores,
    median: medianOf(scores),
    positions: positionsOf(notes),
    best,
    // the same player cannot be both, which a short week would otherwise do
    worst: notes.slice(-3).reverse().filter((note) => !best.includes(note)),
    benched: benchedOf(input),
    zeroes: zeroesOf(input),
    stack: stackOf(notes, input),
    waiverTeam: waiverTeamOf(input, sides),
    pickups: pickupsOf(input),
  };
}
