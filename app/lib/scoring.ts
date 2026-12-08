/**
 * What a league pays, applied to what a player does.
 *
 * The board ships what each player does in a game and leaves the scoring
 * to whoever reads it, so one board serves every league. Sleeper and
 * ESPN both name their categories, and those names are what a stat
 * line is kept under.
 */

import { extrasExpected } from "./defenceExtras.ts";

export type Parts = Record<string, number>;
export type Pays = Record<string, number>;

/** one term of the sleeper claim, and what it is worth in points a game */
export interface SleeperReason {
  term: string;
  points: number;
}

/**
 * What the model makes of a player against what he cost on draft day,
 * as of a week already played. `score` is the gap: the points a game he
 * is worth over a player bought at the same price whose form is average
 * for his position.
 */
export interface Sleeper {
  week: number;
  price: number;
  score: number;
  modelPpg: number;
  pricePpg: number;
  /** the terms behind the gap, biggest first */
  reasons: SleeperReason[];
  /**
   * What he would average a game with the job in front of him, and the
   * chance from nought to one that it opens before the season ends. A
   * different claim from `score`, which is about what he is doing now.
   * Absent for a player with no club or no rank at his position.
   */
  wouldAverage?: number | null;
  roleChance?: number | null;
}

export interface Player {
  name: string;
  key: string;
  position: string;
  team?: string | null;
  /**
   * What the model says he does in a game. This is his line: the points
   * a game beside it are this line scored, and every spread on his card
   * hangs off it.
   */
  projected?: Parts | null;
  /**
   * What the August walk handed him in a game. A different question
   * from `projected`, and still not his rate: the walk throws about a
   * quarter more at the men it likes most than they get. It is one
   * voice in where the board places him and nothing else reads it.
   */
  walked?: Parts | null;
  /** a kicker's and a defence's line, who have no `projected` */
  simulated?: Parts | null;
  /**
   * how his weeks vary against his own average, one per week, and what
   * he actually did in a week already played, under the same categories
   * `projected` uses.
   *
   * A week still to come also has `blend`, the line a slate for that week
   * would give him, and the `catches` behind it so another catch price can
   * move it. Both are in the board's own scoring.
   */
  weeks?: {
    w: number;
    opp: string;
    of: number;
    played?: Parts | null;
    /**
     * His work in a week already played: percent of the snaps, carries,
     * targets, and targets and carries inside the 20.
     */
    use?: [snaps: number, carries: number, targets: number, redZone: number];
    blend?: number;
    catches?: number;
  }[];
  /** the spread of a game of his, as the file scored it */
  game?: Record<string, number> | null;
  /** and of a season, with the games he is expected to play */
  sim?: (Record<string, number> & { games: number }) | null;
  adp?: number | null;
  adpLow?: number | null;
  adpHigh?: number | null;
  adpBy?: Record<string, { adp: number; low: number; high: number }> | null;
  bye?: number | null;
  touches?: number | null;
  rookie?: boolean;
  /** absent before a week has been played, and on a player nobody counted */
  sleeper?: Sleeper | null;
  games?: number;
  /**
   * The part of the season still to play, for a page pricing him from
   * the coming week: the first week drawn, and his chance of playing
   * each week from there with the injury report laid over `games`. With
   * none, his weeks are drawn over the whole season at `games` in 17.
   */
  weeksLeft?: { from: number; plays: number[] };
  /**
   * His next seasons, the coming one first: his points a game when he
   * plays, against his `ppg` now, and the games he is expected to play
   * in 17, where out of the league counts as none. What a keeper or a
   * dynasty league is buying when it trades for him.
   */
  ahead?: { of: number; games: number }[];
  /** his age on the first of September of the board's season */
  age?: number;
  /** where he was drafted; null is a player nobody drafted */
  drafted?: { season: number; round: number; overall: number } | null;
  /** worked out for the league in front of you */
  ppg?: number;
  vor?: number;
  perGameVor?: number;
  /**
   * What the last player his league starts at his position scores a game,
   * the line every value over a replacement is drawn from. Kept on him
   * because `perGameVor` is read off the board's curve and is no longer
   * his own points less this.
   */
  replacementPpg?: number;
  /**
   * What his own projection says he is worth over a season, which is
   * not what the card leads with. The board leads with what a pick at
   * his place is worth, and the two disagree whenever the room and the
   * projection do.
   */
  ownVor?: number;
  /**
   * What he beats the last player his league starts by, over the middle
   * ninety of his simulated seasons. Two players on the same average are
   * not the same bet and this is where that shows.
   */
  par?: { low: number; mid: number; high: number };
  /** the regression's game on its own, one voice of the blend */
  regressionPpg?: number;
  rank?: number;
  adpRank?: number;
  ownPpg?: number;
  blend?: number;
}

/** the skill categories, under the names a league already uses */
const SKILL: Record<string, string> = {
  // a quarterback throwing one and a defence catching one are priced
  // apart, and both sites call them different things. Sharing the one
  // name paid a quarterback two for a pick instead of docking him two.
  passYds: "pass_yd", passTd: "pass_td", interceptions: "pass_int",
  rushYds: "rush_yd", rushTd: "rush_td",
  receptions: "rec", recYds: "rec_yd", recTd: "rec_td",
  fumblesLost: "fum_lost",
  // the board counts a player's two point plays together; a league prices
  // running one in and catching one the same, so either rate serves
  twoPointConversions: "rush_2pt",
};

const SKILL_FALLBACK: Pays = {
  pass_yd: 0.04, pass_td: 4, pass_int: -2, rush_yd: 0.1, rush_td: 6,
  rec: 0, rec_yd: 0.1, rec_td: 6, fum_lost: -2, rush_2pt: 2,
};

/**
 * A kicker and a defence are paid by their own categories, kept under
 * the names the leagues use for them so nothing has to be translated.
 */
const THEIR_OWN_FALLBACK: Pays = {
  // a league that does not name a rate for field goal yardage does not
  // pay for it. A tenth a yard paid Cameron Dicker 15.7 a game where his
  // own league scores him 8.6.
  fgm_yds: 0, xpm: 1, xpmiss: -1,
  fgm_0_19: 0, fgm_20_29: 0, fgm_30_39: 0, fgm_40_49: 0, fgm_50_59: 0,
  fgm_60p: 0,
  fgmiss_0_19: -3, fgmiss_20_29: -2, fgmiss_30_39: -2, fgmiss_40_49: -1,
  fgmiss_50_59: -1, fgmiss_60p: 0,
  // the same kicks as a league that does not count them by band sees
  // them. Nothing by default, so a league using the bands is unchanged.
  fgm: 0, fgmiss: 0, fgm_50p: 0, fgmiss_50p: 0,
  sack: 1, int: 2, fum_rec: 2, def_td: 6, safe: 2, blk_kick: 2,
  pts_allow_0: 10, pts_allow_1_6: 7, pts_allow_7_13: 4, pts_allow_14_20: 1,
  pts_allow_21_27: 0, pts_allow_28_34: -1, pts_allow_35p: -4,
};

/**
 * What the board calls a category against what a league calls it. The
 * translation happens before anything asks whether we pay for it, since
 * checking the board's spelling against the league's list silently
 * dropped every kicker's field goal yardage.
 */
const ALSO_CALLED: Record<string, string> = { fgmYds: "fgm_yds" };

/**
 * How often he got the ball. The board ships these so a reader can see
 * twenty carries behind a hundred yards, and no league pays for them,
 * so they are known here and worth nothing rather than unrecognised.
 */
const COUNTED_ONLY = new Set(["passAtt", "passCmp", "carries", "targets"]);

/** every category the scorer understands, whatever it pays for it */
export const scorable = (category: string) =>
  category in SKILL || COUNTED_ONLY.has(category) ||
  (ALSO_CALLED[category] ?? category) in THEIR_OWN_FALLBACK;

/**
 * Points already scored, to the hundredth. A league keeps them that way,
 * and 12.30 against 12.28 is a game still in the balance, which one
 * decimal would print as a tie.
 */
export const scoredSays = (points: number) => points.toFixed(2);

/** what one game of his is worth here */
export function payFor(parts: Parts, pays: Pays): number {
  let points = 0;

  for (const [part, category] of Object.entries(SKILL)) {
    points += (parts[part] ?? 0) *
      (pays[category] ?? SKILL_FALLBACK[category] ?? 0);
  }

  for (const [part, value] of Object.entries(parts)) {
    const named = ALSO_CALLED[part] ?? part;

    if (part in SKILL || !(named in THEIR_OWN_FALLBACK)) {
      continue;
    }

    points += value * (pays[named] ?? THEIR_OWN_FALLBACK[named] ?? 0);
  }

  return points;
}

/**
 * What a week of counted stats is worth here, where the fields already
 * spelt the way a league spells what it prices. Sleeper's weekly stats
 * are, so its own scoring settings run straight over them. A field nobody
 * prices and no fallback knows is left out rather than guessed at.
 */
export function paidFor(stats: Record<string, number>, pays: Pays): number {
  let points = 0;

  for (const [category, count] of Object.entries(stats)) {
    const rate = pays[category] ?? SKILL_FALLBACK[category] ??
      THEIR_OWN_FALLBACK[category];

    if (rate === undefined || typeof count !== "number") {
      continue;
    }

    points += count * rate;
  }

  return points;
}

/**
 * What he scores in a game here, which is his own line scored by this
 * league. Kickers and defences have no projected line and ship what the
 * walk kicked and what the defence gave up instead.
 */
export function scoredHere(p: Player, pays: Pays): number {
  if (p.projected) {
    return payFor(p.projected, pays);
  }

  // a defence's line is what the standard ladder pays for, so whatever
  // else this league pays a defence comes on top
  if (p.simulated && p.position === "DEF") {
    return payFor(p.simulated, pays) + extrasExpected(p.simulated, pays);
  }

  if (p.simulated) {
    return payFor(p.simulated, pays);
  }

  return p.ppg ?? 0;
}

export interface Lineup {
  named: Record<string, number>;
  flex: number;
}

/** the positions a flex takes, which is what lets one back displace another */
export const FLEX_POSITIONS = ["RB", "WR", "TE"];

/** who each kind of flex takes, in Sleeper's names for them */
const FLEX_TAKES: Record<string, string[]> = {
  FLEX: FLEX_POSITIONS,
  WRRB_FLEX: ["RB", "WR"],
  REC_FLEX: ["WR", "TE"],
  SUPER_FLEX: ["QB", ...FLEX_POSITIONS],
};

const FLEX_SLOTS = Object.keys(FLEX_TAKES);

/** whether a lineup is counted under this slot at all */
export const knownSlot = (slot: string): boolean =>
  slot in { QB: 0, RB: 0, WR: 0, TE: 0, K: 0, DEF: 0 } ||
  FLEX_SLOTS.includes(slot);

/** whether a starting slot takes a player of this position */
export function slotTakes(slot: string, position: string): boolean {
  const takes = FLEX_TAKES[slot];

  return takes ? takes.includes(position) : slot === position;
}

/** the lineup a league starts, split into named slots and flexes */
export function lineupOf(slots: string[] | null | undefined): Lineup {
  const named: Record<string, number> = { QB: 0, RB: 0, WR: 0, TE: 0, K: 0, DEF: 0 };
  let flex = 0;

  for (const slot of slots ?? ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"]) {
    if (slot in named) {
      named[slot] = (named[slot] ?? 0) + 1;
    } else if (FLEX_SLOTS.includes(slot)) {
      flex++;
    }
  }

  return { named, flex };
}

/**
 * How many of each position the league starts once flexes are shared
 * out, which is what makes one scarce and another not.
 */
export function startedHere(slots: string[] | null | undefined, teams: number) {
  const { named, flex } = lineupOf(slots);
  const share: Record<string, number> = { RB: 0.45, WR: 0.4, TE: 0.15 };
  const out: Record<string, number> = {};

  for (const [where, count] of Object.entries(named)) {
    const extra = where in share ? (share[where] ?? 0) * flex : 0;
    out[where] = Math.max(1, Math.round((count + extra) * teams));
  }

  return out;
}
