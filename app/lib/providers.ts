/**
 * Where a league comes from.
 *
 * Sleeper and ESPN both describe a league differently, so each one is
 * read into the same shape and the rest of the page never asks which
 * site it came from.
 */

import { PLAYED_POSITIONS, SEASON_WEEKS, type Listed } from "./availability.ts";
import type { KeeperFacts } from "./keeperPool.ts";
import type { Tiebreak } from "./playoffRules.ts";
import {
  boardKeyOf, boardPositionOf, boardTeamOf, ESPN_TEAMS,
} from "./boardKeys.ts";
import {
  espnStatsOf, sleeperStatsOf, type PlayerStats, type StatRecord,
} from "./boxScore.ts";
import { stored, keep } from "./store.ts";
import { paidFor, type Pays } from "./scoring.ts";
import type { Move } from "./scenario.ts";
import { pickId } from "./trade.ts";

export interface RosterPlayer {
  name: string;
  key: string;
  pos?: string;
  /** his club, so a player the week has no line on still has a game */
  team?: string;
  /** what the injury report says, in Sleeper's words whoever said it */
  hurt?: string;
}

export interface Roster {
  owner: string;
  /** the rounds this team still holds */
  picks: number[];
  keys: RosterPlayer[];
  /** wins, losses and points for, where the provider says */
  record?: TeamRecord;
  /** the division it plays in, by the id in the league's divisions */
  division?: number | null;
}

export interface TeamRecord {
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
}

/**
 * A draft pick still to be made, and who holds it. Where it falls in its
 * round depends on how the team it came from finishes, which is not the
 * team holding it once it has been traded.
 */
export interface DraftPick {
  season: number;
  round: number;
  /** the team whose pick it was to begin with */
  from: string;
  /** the team holding it now */
  owner: string;
}

export interface League {
  provider: "sleeper" | "espn";
  leagueId: string;
  /** which season this is, since watching the draft has to ask again */
  season: number;
  /** when it was read, so a roster that has moved on can be read again */
  readAt?: number;
  name: string;
  size: number;
  pays: Pays;
  slots: string[] | null;
  userId: string;
  team: string;
  members: Record<string, string>;
  myRoster: RosterPlayer[];
  myPicks: number[];
  draftSlot: number | null;
  snake: boolean;
  allRosters: Roster[];
  /**
   * Whether this is a keeper league. Nothing means the provider did not
   * say, and then the page asks the reader.
   */
  keepers?: boolean | null;
  /** how many each team may keep, when the provider says */
  keepersPerTeam?: number | null;
  /** how many teams make the playoffs, when the provider says */
  playoffTeams?: number | null;
  /** the last week of the regular season, when the provider says */
  lastRegularWeek?: number | null;
  /** the league's divisions, when it has them */
  divisions?: { id: number; name: string }[] | null;
  /** whether every week also plays each team against the week's median */
  medianGame?: boolean | null;
  /** the first thing the provider says breaks a tie in the standings */
  seedTiebreak?: Tiebreak | null;
  /**
   * Whether the playoff bracket is drawn again after each round, so the
   * best seed left always meets the worst, when the provider says.
   */
  reseed?: boolean | null;
  /**
   * Every pick still to be made that a trade can move, with who holds
   * it: next season's, the two after in a dynasty league, and this
   * season's while its draft is still to come. Nothing where the league
   * does not trade picks or the provider does not say.
   */
  picks?: DraftPick[] | null;
  /** the last week a trade can be made, when the league has a deadline */
  tradeDeadline?: number | null;
  /** whether players carry over from season to season, all of them */
  dynasty?: boolean;
  /**
   * Trades the league has but has not processed yet, a trade both sides
   * accepted that is waiting out its review among them, as of `readAt`.
   * Nothing where the provider does not say.
   */
  pending?: Move[] | null;
  /**
   * Players added off waivers or free agency in the weeks read, by the
   * team that added them, so the recap can say how a pickup did.
   */
  pickups?: Pickup[];
}

export interface Provider {
  label: string;
  asks: string;
  wants: string;
  leaguesFor: (who: string, season: number) => Promise<League[]>;
  draftNow: ((league: League) => Promise<DraftNow | null>) | null;
  matchupsFor?: (league: League, week: number) => Promise<Matchup[]>;
  /** every player's week, for the ones nobody in the league had */
  weekPointsFor?: (league: League, week: number) => Promise<PlayerWeek[]>;
  /**
   * The playoff bracket as the provider has it, where it keeps one: the
   * games decided so far and the games whose two sides are known.
   */
  playoffBracket?: (league: League) => Promise<PlayoffBracket>;
  /** what the keeper rules need to price every player a team could keep */
  keeperFacts?: (league: League, freezeWeek: number | null) => Promise<KeeperFacts | null>;
}

/** one playoff game that has been played, by the round it was in */
export interface PlayoffResult {
  /** the first round 0 */
  round: number;
  winner: string;
  loser: string;
}

/** a playoff game whose two sides are known, played or not */
export interface PlayoffPair {
  /** the first round 0 */
  round: number;
  a: string;
  b: string;
}

export interface PlayoffBracket {
  results: PlayoffResult[];
  pairs: PlayoffPair[];
  /**
   * The playoff weeks' other games whose two sides are named: the
   * consolation bracket, and the winners bracket's games for third and
   * fifth. None of them decides the title, so the odds leave them be, but
   * they are still games, and the week shows them.
   */
  consolation: PlayoffPair[];
}

/** one game of a Sleeper bracket, winners or losers, as much of it as a result needs */
interface SleeperBracketGame {
  r: number;
  m: number;
  t1?: number | null;
  t2?: number | null;
  w?: number | null;
  l?: number | null;
  /** a placement game, such as the one for third, which is not on the road to the title */
  p?: number | null;
}

/**
 * The games of the winners bracket Sleeper has a result for, the teams
 * named the way the rest of the league is. A placement game is left out,
 * the one for first place apart, since it is the final: the game for third
 * sits in the last round beside it and is no part of who wins.
 */
export function sleeperResultsOf(
  bracket: SleeperBracketGame[], ownerOf: (rosterId: number) => string,
): PlayoffResult[] {
  return bracket
    .filter((g) => g.w != null && g.l != null && (g.p == null || g.p === 1))
    .map((g) => ({ round: g.r - 1, winner: ownerOf(g.w!), loser: ownerOf(g.l!) }));
}

/**
 * The games of the winners bracket whose two sides Sleeper has named,
 * played or not. Before the playoffs Sleeper fills the first round from
 * the standings as they are, so it reads as the bracket if the season
 * ended today; a later round fills in as the games feeding it finish.
 */
export function sleeperPairsOf(
  bracket: SleeperBracketGame[], ownerOf: (rosterId: number) => string,
): PlayoffPair[] {
  return bracket
    .filter((g) => g.t1 != null && g.t2 != null && (g.p == null || g.p === 1))
    .map((g) => ({ round: g.r - 1, a: ownerOf(g.t1!), b: ownerOf(g.t2!) }));
}

/**
 * The playoff games off the road to the title whose two sides Sleeper
 * has named: every game of the losers bracket, and the winners bracket's
 * placement games bar the final. The losers bracket counts its rounds
 * the same way, its first round played the week the playoffs start.
 */
export function sleeperConsolationOf(
  winners: SleeperBracketGame[], losers: SleeperBracketGame[],
  ownerOf: (rosterId: number) => string,
): PlayoffPair[] {
  const placed = winners.filter((g) => g.p != null && g.p !== 1);

  return [...placed, ...losers]
    .filter((g) => g.t1 != null && g.t2 != null)
    .map((g) => ({ round: g.r - 1, a: ownerOf(g.t1!), b: ownerOf(g.t2!) }));
}

async function sleeperPlayoffBracket(league: League): Promise<PlayoffBracket> {
  const [bracket, losing, rosters] = await Promise.all([
    askFresh("/league/" + league.leagueId + "/winners_bracket"),
    // a league can run without one, and the title chase does not need it
    askFresh("/league/" + league.leagueId + "/losers_bracket").catch(() => []),
    ask("/league/" + league.leagueId + "/rosters"),
  ]);
  const ownerOf = new Map((rosters as SleeperRoster[] ?? []).map((r) => [
    r.roster_id, league.members[r.owner_id] ?? r.owner_id,
  ]));
  const games = (bracket ?? []) as SleeperBracketGame[];
  const losers = (Array.isArray(losing) ? losing : []) as SleeperBracketGame[];
  const named = (id: number) => ownerOf.get(id) ?? String(id);

  return {
    results: sleeperResultsOf(games, named),
    pairs: sleeperPairsOf(games, named),
    consolation: sleeperConsolationOf(games, losers, named),
  };
}

/**
 * A playoff week's games, paired the way the bracket pairs them. A
 * provider's own pairing for a playoff week can be the schedule it drew
 * up in the summer, so each side is taken from that week and set against
 * the side a bracket names, the consolation bracket's included. A team
 * no game names that week has none: knocked out, on a bye, or waiting on
 * a game still to be played to learn who it meets.
 */
export function pairedByBracket(
  games: Matchup[], pairs: PlayoffPair[], round: number,
): Matchup[] {
  const sideOf = new Map(games.flatMap((g) => g.sides.map((side) => [side.owner, side] as const)));

  return pairs
    .filter((pair) => pair.round === round)
    .flatMap((pair): Matchup[] => {
      const a = sideOf.get(pair.a);
      const b = sideOf.get(pair.b);

      return a && b ? [{ sides: [a, b] }] : [];
    });
}

export interface Matchup {
  /** the two sides, home first when the provider says which */
  sides: [Side, Side];
}

/** one player in a week's lineup, starting or not */
export interface Played {
  key: string;
  /**
   * The provider's own spelling, kept because a player the board and the
   * week both miss would otherwise be drawn as his key, and "treysmack"
   * on a lineup row reads as somebody's username.
   */
  name?: string;
  /** what he has scored so far, off the same record as his stats */
  points: number;
  stats?: PlayerStats;
  /**
   * What the provider's matchup feed has him on. It can trail his stats
   * by a play or two while his game is on, and once the game is over it
   * is the result.
   */
  booked?: number;
}

export interface Side {
  owner: string;
  /**
   * The provider's own id for this team, where it gives one. A team name
   * is whatever its manager last felt like calling it, so finding your
   * own side by name breaks the week somebody renames theirs.
   */
  ownerId?: string;
  points: number;
  /**
   * What the provider's total gives a side beyond its starters' own
   * figures, a commissioner's correction for one, so a total rebuilt from
   * the starters still ends where the provider's does.
   */
  adjustment?: number;
  /** each starter, in lineup order */
  starters: (Played & { team?: string; slot: string })[];
  bench: Played[];
}

/** to the hundredth, which is as far as any league keeps a score */
export const toHundredth = (points: number) => Math.round(points * 100) / 100;

/** a side's total, off its starters and whatever the provider adds */
export const sideTotalOf = (
  starters: { points: number }[], adjustment: number,
) => toHundredth(
  starters.reduce((sum, starter) => sum + starter.points, 0) + adjustment);

/** the part of a provider's total its starters' own figures do not explain */
const adjustmentOf = (total: number, starters: { booked?: number }[]) =>
  toHundredth(
    total - starters.reduce((sum, starter) => sum + (starter.booked ?? 0), 0));

export interface DraftNow {
  draft: {
    settings?: { teams?: number; rounds?: number };
    type?: string;
    draft_order?: Record<string, number>;
    status?: string;
  };
  picks: {
    player_id: string;
    picked_by: string;
    roster_id?: number;
    pick_no: number;
    is_keeper?: boolean;
    round?: number;
    draft_slot?: number;
    /**
     * Who he is, when the provider already knows. Sleeper hands back an
     * id and the page looks it up in the file it keeps; ESPN numbers its
     * own players and there is no such file, so its picks arrive named.
     */
    name?: string;
    position?: string;
    /** the side, which is how a defence is looked up on the board */
    team?: string | null;
  }[];
}

const ROUNDS = 15;

/** ours, unless somebody has put up their own */
export const ESPN_WORKER = "https://depth-chart-espn.matt-kindy-ii.workers.dev";

const SLEEPER = "https://api.sleeper.app/v1";
const ask = (path: string) => fetch(SLEEPER + path).then((r) => r.json());

/**
 * The same read, past Sleeper's CDN, which keeps a matchups response in a
 * five minute cache and serves it stale for five more, so a page polling
 * every minute for live points saw ten minute old ones.
 */
const askFresh = (path: string) =>
  fetch(SLEEPER + path + "?t=" + Date.now(), { cache: "no-store" })
    .then((r) => r.json());

/**
 * A read no older than the given window. Every page open in the same
 * window asks for the same address, so Sleeper's edge serves all but the
 * first of them, and the next window's address is one it has never seen.
 */
export const askWithin = (path: string, windowMs: number) =>
  fetch(SLEEPER + path + "?t=" + Math.floor(Date.now() / windowMs))
    .then((r) => {
      if (!r.ok) {
        throw new Error(`Sleeper answered ${r.status} for ${path}`);
      }

      return r.json();
    });

/**
 * What ESPN calls each thing it pays for. Its scoring comes back as
 * numbered items, so the numbers are named here and anything without a
 * name is left alone rather than guessed at.
 */
const ESPN_STATS: Record<number, string[]> = {
  3: ["pass_yd"], 4: ["pass_td"], 20: ["pass_int"], 24: ["rush_yd"],
  25: ["rush_td"], 42: ["rec_yd"], 43: ["rec_td"], 53: ["rec"],
  72: ["fum_lost"],
  // running one in, catching one and throwing one all pay the same
  // here, which is the one rate the board keeps for two point plays
  19: ["rush_2pt"], 26: ["rush_2pt"], 44: ["rush_2pt"],
  /**
   * Kicking comes in threes, made then attempted then missed, and ESPN
   * counts everything under forty yards as one band where the board
   * splits it three ways. Its rolled up totals, every field goal and
   * every one from fifty out, are skipped: pricing those as well as the
   * bands they are made of would pay a long kick twice.
   */
  86: ["xpm"], 88: ["xpmiss"],
  80: ["fgm_0_19", "fgm_20_29", "fgm_30_39"],
  77: ["fgm_40_49"], 198: ["fgm_50_59"], 201: ["fgm_60p"],
  85: [
    "fgmiss_0_19", "fgmiss_20_29", "fgmiss_30_39",
    "fgmiss_40_49", "fgmiss_50_59", "fgmiss_60p",
  ],
  82: ["fgmiss_0_19", "fgmiss_20_29", "fgmiss_30_39"],
  79: ["fgmiss_40_49"], 200: ["fgmiss_50_59"], 203: ["fgmiss_60p"],
  99: ["sack"], 95: ["int"], 96: ["fum_rec"], 97: ["blk_kick"],
  98: ["safe"],
  // ESPN prices a defence's touchdown once for each way of scoring one,
  // and the board counts them all as the same thing
  101: ["def_td"], 93: ["def_td"], 102: ["def_td"], 103: ["def_td"],
  104: ["def_td"],
};

/**
 * What one line of ESPN's scoring is actually worth.
 *
 * The same play can pay different players differently, a quarterback and a
 * defence for one interception being the case that matters, so ESPN
 * puts a price per position beside the plain one and leaves the plain
 * one at zero. Reading only the plain one made every sack, pick and
 * shutout in the league look free. 16 is its number for a defence.
 */
export function espnWorthOf(item: {
  points?: number; pointsOverrides?: Record<string, number>;
}): number {
  const perPosition = item.pointsOverrides ?? {};
  const forDefence = perPosition["16"];

  if (forDefence !== undefined) {
    return forDefence;
  }

  const only = Object.values(perPosition);

  return only.length === 1 ? only[0]! : item.points ?? 0;
}

/**
 * What a defence gets for holding a side to a score.
 *
 * ESPN steps at zero, 1-6, 7-13, 14-17, 18-21, 22-27, 28-34, 35-45
 * and 46 up. The board steps in different places, so where two of
 * ESPN's cover one of ours the two prices are averaged. Anything ESPN
 * leaves out of the list is worth nothing, which is why it is missing.
 */
const ESPN_PTS_ALLOWED: [string, number[]][] = [
  ["pts_allow_0", [89]],
  ["pts_allow_1_6", [90]],
  ["pts_allow_7_13", [91]],
  ["pts_allow_14_20", [92, 121]],
  ["pts_allow_21_27", [122]],
  ["pts_allow_28_34", [123]],
  ["pts_allow_35p", [124, 125]],
];

/**
 * ESPN's lineup slots, in the names Sleeper uses, which is what the rest
 * of the page knows. 3 is RB/WR, 5 is WR/TE and 7 is the superflex ESPN
 * calls OP.
 */
const ESPN_SLOTS: Record<number, string> = {
  0: "QB", 2: "RB", 3: "WRRB_FLEX", 4: "WR", 5: "REC_FLEX", 6: "TE",
  7: "SUPER_FLEX", 16: "DEF", 17: "K", 23: "FLEX",
  // the bench and the injured list count toward the roster, not the lineup
  20: "BN", 21: "IR",
};

/** a league's lineup, off ESPN's count of each slot */
export function espnSlotsOf(counts: Record<string, number>): string[] {
  return Object.entries(counts).flatMap(([slot, howMany]) => {
    const named = ESPN_SLOTS[Number(slot)];

    return named ? Array<string>(howMany).fill(named) : [];
  });
}

/**
 * What position a player plays. ESPN numbers a lineup slot and a position
 * separately and the two disagree: 4 is the wide receiver slot but a
 * tight end, so reading one with the other quietly mislabels people.
 */
const ESPN_POSITIONS: Record<number, string> = {
  1: "QB", 2: "RB", 3: "WR", 4: "TE", 5: "K", 16: "DEF",
};

/**
 * What to call an ESPN player.
 *
 * A defence there is "Falcons D/ST" under a made up id of -16000 minus
 * its pro team, while the board goes by team code. Left alone the two
 * never match, so a defence would stay on the board after it was taken.
 */
const espnNameOf = (id: number, fullName: string, pos: string) =>
  pos === "DEF" ? ESPN_TEAMS[-id - 16000] ?? fullName : fullName;

export interface SleeperPlayer {
  n: string;
  p: string;
  /** the side he plays for, which is the whole of who a defence is */
  t?: string;
  /** what the injury report says: questionable, out, ir, and the rest */
  hurt?: string;
  /** and where, since a hamstring and a thumb are different news */
  part?: string;
  /** Sleeper's note on it, which is where "torn ACL" is said */
  note?: string;
}

export type SleeperPlayers = Record<string, SleeperPlayer>;

/** a Sleeper player's key, position and team, in the board's terms */
export function sleeperOnBoard(
  player: SleeperPlayer,
): { key: string; pos: string; team?: string } {
  const key = boardKeyOf(player.n, player.p, player.t);

  return {
    key,
    pos: boardPositionOf(key, player.p),
    ...(player.t ? { team: boardTeamOf(player.t) } : {}),
  };
}

const HOUR = 60 * 60 * 1000;

/** the days a designation lands or a game is played, in US Eastern time */
const GAME_DAYS = new Set(["Sun", "Mon", "Thu", "Fri", "Sat"]);

/** the weekday on the east coast, where the league's clock runs */
const easternDay = new Intl.DateTimeFormat(
  "en-US", { timeZone: "America/New_York", weekday: "short" });

/**
 * How long a player file is good for.
 *
 * A day most of the time, because the list gains players every week of
 * the year: rookies at the draft, signings all summer. Sleeper asks for
 * one pull a day and this stays inside that. Thursday through Monday are
 * the exception: clubs publish the final report on Friday and rule players
 * out on Saturday or an hour before kickoff, and an owner has to hear it.
 */
export function playerFileGoodFor(now: Date = new Date()): number {
  return GAME_DAYS.has(easternDay.format(now)) ? 3 * HOUR : 24 * HOUR;
}

interface KeptFile<T> {
  at: number;
  players: T;
}

/** the player files read this session, by the key each is stored under */
const readFiles = new Map<string, KeptFile<unknown>>();

const stillGood = (file: KeptFile<unknown>) =>
  Date.now() - file.at < playerFileGoodFor();

/**
 * A player file, from this session, from this browser, or read afresh,
 * whichever is the first still good. An open tab keeps the same file for
 * as long as a stored one would last, so a tab left open all Sunday still
 * hears who was ruled out.
 */
async function playerFile<T>(key: string, read: () => Promise<T>): Promise<T> {
  const inMemory = readFiles.get(key) as KeptFile<T> | undefined;

  if (inMemory && stillGood(inMemory)) {
    return inMemory.players;
  }

  const cached = stored<KeptFile<T> | null>(key, null);

  if (cached && stillGood(cached)) {
    readFiles.set(key, cached);

    return cached.players;
  }

  const file = { at: Date.now(), players: await read() };

  keep(key, file);
  readFiles.set(key, file);

  return file.players;
}

/** Sleeper's whole player file, trimmed */
export const sleeperPlayers = () => playerFile("players.v7", readSleeperFile);

async function readSleeperFile(): Promise<SleeperPlayers> {
  const raw = await ask("/players/nfl") as Record<string, {
    full_name?: string; position?: string; team?: string | null;
    injury_status?: string | null; injury_body_part?: string | null;
    injury_notes?: string | null;
  }>;
  const trimmed: SleeperPlayers = {};

  for (const [id, p] of Object.entries(raw)) {
    /**
     * Not one of the thirty two defences is given a full name, so all
     * of them used to be dropped here. A defence taken on draft night
     * then stayed on the board, and none of them counted for anybody in
     * the draft rating. The side is the whole of who a defence is.
     */
    const name = p.full_name ?? (p.position === "DEF" ? p.team ?? "" : "");

    if (name && p.position) {
      trimmed[id] = {
        n: name,
        p: p.position,
        ...(p.team ? { t: p.team } : {}),
        ...(p.injury_status ? { hurt: p.injury_status } : {}),
        ...(p.injury_body_part ? { part: p.injury_body_part } : {}),
        // only for a player on a list, since the file is kept in storage
        ...(p.injury_status && p.injury_notes ? { note: p.injury_notes } : {}),
      };
    }
  }

  return trimmed;
}

/**
 * Everybody the injury report has listed, by the key the board gives a
 * player rather than by whatever id a provider uses. A player with nothing
 * against his name is left out.
 */
export function listedPlayers(all: SleeperPlayers): Map<string, Listed> {
  const listed = new Map<string, Listed>();

  for (const player of Object.values(all)) {
    const his = sleeperOnBoard(player);

    if (!player.hurt || !PLAYED_POSITIONS.has(his.pos)) {
      continue;
    }

    listed.set(his.key, {
      name: player.n,
      status: player.hurt,
      ...(player.part ? { part: player.part } : {}),
      ...(player.note ? { note: player.note } : {}),
      ...(his.pos ? { position: his.pos } : {}),
      ...(his.team ? { team: his.team } : {}),
    });
  }

  return listed;
}

/**
 * The same list with a league's own rosters folded in, so an ESPN league
 * gets the injury report's word too. Sleeper's file covers every player in the
 * game, so where both have something to say the file wins and a roster
 * only fills gaps.
 */
export function listedPlayersWith(
  listed: Map<string, Listed>, rosters: RosterPlayer[][],
): Map<string, Listed> {
  const both = new Map(listed);

  for (const player of rosters.flat()) {
    if (!player.hurt || both.has(player.key)) {
      continue;
    }

    both.set(player.key, {
      name: player.name,
      status: player.hurt,
      ...(player.pos ? { position: player.pos } : {}),
    });
  }

  return both;
}

export interface EspnPlayer {
  n: string;
  p: string;
}

export type EspnPlayers = Record<string, EspnPlayer>;

/**
 * Everyone ESPN has, by the numbers it gives them.
 *
 * A pick arrives as a number and nothing else. The rosters in the same
 * answer name only the players already handed out, which before a draft is
 * nobody, so the board would sit blank until somebody picked. This is
 * the list the public site reads and it needs no cookie.
 */
export const espnPlayers = (season: number): Promise<EspnPlayers> =>
  playerFile("espnPlayers.v2." + season, () => readEspnFile(season));

async function readEspnFile(season: number): Promise<EspnPlayers> {
  const answered = await fetch(
    "https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/" +
      season + "/players?scoringPeriodId=0&view=players_wl",
    // asked without a limit it returns only the first fifty players
    { headers: { "x-fantasy-filter": '{"players":{"limit":4000}}' } },
  );

  if (!answered.ok) {
    throw new Error("Could not load ESPN's player list.");
  }

  const raw = await answered.json() as {
    id: number; fullName?: string; defaultPositionId?: number;
  }[];
  const trimmed: EspnPlayers = {};

  for (const player of raw) {
    const pos = ESPN_POSITIONS[player.defaultPositionId ?? -1];

    if (player.fullName && pos) {
      trimmed[player.id] = { n: espnNameOf(player.id, player.fullName, pos), p: pos };
    }
  }

  return trimmed;
}

interface SleeperRoster {
  roster_id: number;
  owner_id: string;
  players?: string[];
  starters?: string[] | null;
  keepers?: string[] | null;
  settings?: {
    wins?: number; losses?: number; ties?: number;
    fpts?: number; fpts_decimal?: number;
    division?: number;
  };
}

/**
 * A Sleeper league's divisions: how many it says it has, each named by
 * the league's own names where it gave them. A roster carries the
 * number of its division, from 1.
 */
function sleeperDivisions(lg: Record<string, any>): { id: number; name: string }[] | null {
  const count = Number(lg["settings"]?.["divisions"]) || 0;

  if (count < 2) {
    return null;
  }

  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: String(lg["metadata"]?.[`division_${i + 1}`] ?? `Division ${i + 1}`),
  }));
}

/** what a Sleeper roster has won and scored so far */
function sleeperRecord(r: SleeperRoster): TeamRecord | undefined {
  const said = r.settings;

  if (!said || said.wins === undefined) {
    return undefined;
  }

  return {
    wins: said.wins ?? 0,
    losses: said.losses ?? 0,
    ties: said.ties ?? 0,
    // Sleeper keeps the points either side of the decimal point apart
    pointsFor: (said.fpts ?? 0) + (said.fpts_decimal ?? 0) / 100,
  };
}

/**
 * One Sleeper player as the board knows him, or nothing when the id is not
 * in the player file. An empty lineup slot arrives as the id "0", so
 * the caller has to cope with nobody being there.
 */
const sleeperPlayerOf = (players: SleeperPlayers, id: string): RosterPlayer | null => {
  const p = players[id];

  if (!p) {
    return null;
  }

  const his = sleeperOnBoard(p);

  return {
    name: p.n, key: his.key, pos: his.pos,
    ...(his.team ? { team: his.team } : {}),
  };
};

const sleeperPlayersOf = (players: SleeperPlayers, ids: string[] | undefined): RosterPlayer[] =>
  (ids ?? [])
    .map((id) => sleeperPlayerOf(players, id))
    .filter((m): m is RosterPlayer => Boolean(m));

/**
 * Which rounds each team still holds.
 *
 * Keeping a player costs the pick he is priced at, so a team without that
 * round cannot keep him at any price. A pick dealt away and later
 * bought back reads as both, so it stays put.
 */
function roundsHeldBy(
  rosters: SleeperRoster[],
  traded: { season: string | number; round: number; roster_id: number; owner_id: number }[],
  season: string,
  rounds: number,
) {
  const picksOf = new Map(rosters.map((r) => [
    r.roster_id,
    new Map(Array.from({ length: rounds }, (_, i) => [i + 1, 1])),
  ]));

  for (const pick of traded.filter((t) => String(t.season) === season)) {
    if (pick.roster_id === pick.owner_id) {
      continue;
    }

    const from = picksOf.get(pick.roster_id);
    const to = picksOf.get(pick.owner_id);

    if (from) {
      from.set(pick.round, (from.get(pick.round) ?? 0) - 1);
    }

    if (to) {
      to.set(pick.round, (to.get(pick.round) ?? 0) + 1);
    }
  }

  return (id: number) =>
    [...(picksOf.get(id) ?? new Map<number, number>())]
      .filter(([, n]) => n > 0)
      .map(([round]) => round)
      .sort((a, b) => a - b);
}

/**
 * Every pick a trade can move and who holds it. Sleeper lists a traded
 * pick once, as it stands now, under the team it began with, so a pick
 * with no entry is still its own team's.
 */
export function picksHeld(input: {
  rosters: { roster_id: number }[];
  traded: { season: string | number; round: number; roster_id: number; owner_id: number }[];
  seasons: number[];
  rounds: number;
  ownerOf: (rosterId: number) => string;
}): DraftPick[] {
  const holder = new Map(input.traded.map((t) =>
    [`${Number(t.season)}:${t.round}:${t.roster_id}`, t.owner_id]));
  const out: DraftPick[] = [];

  for (const season of input.seasons) {
    for (let round = 1; round <= input.rounds; round++) {
      for (const { roster_id } of input.rosters) {
        out.push({
          season, round,
          from: input.ownerOf(roster_id),
          owner: input.ownerOf(holder.get(`${season}:${round}:${roster_id}`) ?? roster_id),
        });
      }
    }
  }

  return out;
}

/**
 * The seasons whose picks a trade can move. Sleeper opens three drafts
 * to trading in a league that keeps players, starting with the coming
 * one: this season's until it is made, then the three after it. It
 * cannot be set shorter. A season anyone has already dealt a pick in is
 * open too, whatever the league, which is how a redraft league trades
 * next year's.
 */
export function seasonsOfPicks(input: {
  thisSeason: number;
  draftDone: boolean;
  /** Sleeper's league type: 0 redraft, 1 keeper, 2 dynasty */
  type: number;
  traded: { season: string | number }[];
}): number[] {
  const next = input.draftDone ? input.thisSeason + 1 : input.thisSeason;
  const seasons = new Set(input.type > 0 ? [next, next + 1, next + 2] : []);

  for (const t of input.traded) {
    if (Number(t.season) >= next) {
      seasons.add(Number(t.season));
    }
  }

  return [...seasons].sort((a, b) => a - b);
}

/**
 * How many rounds the coming drafts run. Sleeper's own setting for it
 * can be shorter than the draft the league actually holds, and trusting
 * it alone lost every pick after it, so the longest of it, the league's
 * draft this season and any pick already dealt wins. A dynasty league's
 * first draft is its startup, far longer than the drafts that follow, so
 * that one says nothing.
 */
export function roundsOfPicks(input: {
  startup: boolean;
  draftRounds: number;
  draftedRounds: number;
  traded: { round: number }[];
}): number {
  return Math.max(
    input.draftRounds,
    input.startup ? 0 : input.draftedRounds,
    ...input.traded.map((t) => Number(t.round) || 0),
  ) || ROUNDS;
}

/**
 * Whether Sleeper says this league keeps players. It says so three
 * ways: a keeper count, a league type of 2, or a roster that already
 * has somebody marked.
 */
function keeperLeague(
  lg: Record<string, any>, rosters: SleeperRoster[],
): boolean {
  const settings = (lg["settings"] ?? {}) as Record<string, number>;

  // max_keepers is 1 on every redraft league too, so it says nothing;
  // type is 0 redraft, 1 keeper, 2 dynasty
  return (settings["type"] ?? 0) > 0 ||
    rosters.some((r) => (r.keepers?.length ?? 0) > 0);
}

async function sleeperLeagues(username: string): Promise<League[]> {
  const user = await ask("/user/" + encodeURIComponent(username));

  if (!user || !user.user_id) {
    throw new Error("Sleeper has no user by that name.");
  }

  const state = await ask("/state/nfl");
  const found = await ask(
    "/user/" + user.user_id + "/leagues/nfl/" + state.season,
  );
  const players = await sleeperPlayers();
  const out: League[] = [];

  for (const lg of (found ?? []) as Record<string, any>[]) {
    const [rosters, users, traded, drafts, moves] = await Promise.all([
      ask("/league/" + lg["league_id"] + "/rosters"),
      ask("/league/" + lg["league_id"] + "/users"),
      // nothing rather than an empty list when it fails: a league whose
      // trades did not arrive would credit every team with every pick
      ask("/league/" + lg["league_id"] + "/traded_picks").catch(() => null),
      ask("/league/" + lg["league_id"] + "/drafts").catch(() => []),
      // a trade under review is made this week, or late last week before
      // the week turned over, so those two weeks hold every one of them
      Promise.all(legsToRead(state).map((leg) =>
        ask("/league/" + lg["league_id"] + "/transactions/" + leg).catch(() => [])))
        .then((all) => all.flatMap((txs) => Array.isArray(txs) ? txs as SleeperTransaction[] : [])),
    ]);
    const settings = (lg["settings"] ?? {}) as Record<string, number>;
    const thisSeason = Number(lg["season"] ?? state.season);
    const type = Number(settings["type"]) || 0;
    const draftDone = !drafts?.[0] || drafts[0].status === "complete";
    const pickSeasons = seasonsOfPicks({ thisSeason, draftDone, type, traded: traded ?? [] });
    // picks are worth listing where the league keeps players, or where a
    // pick in a season to come has already changed hands
    const tradesPicks = pickSeasons.length > 0 && Array.isArray(traded);
    // a keeper is paid for out of the coming draft, which is next
    // season's once this season's has been made
    const rounds = roundsOfPicks({
      // a dynasty league carried over from last season drafts rookies
      startup: type === 2 && !lg["previous_league_id"],
      draftRounds: Number(settings["draft_rounds"]) || 0,
      draftedRounds: Number(drafts?.[0]?.settings?.rounds) || 0,
      traded: ((traded ?? []) as { season: string | number; round: number }[])
        .filter((t) => pickSeasons.includes(Number(t.season))),
    });
    const held = roundsHeldBy(
      rosters, traded ?? [], String(pickSeasons[0] ?? (draftDone ? thisSeason + 1 : thisSeason)), rounds,
    );
    const ownerOfRoster = new Map((rosters as SleeperRoster[]).map((r) =>
      [r.roster_id, r.owner_id] as const));
    const mine = (rosters as SleeperRoster[])
      .find((r) => r.owner_id === user.user_id);
    const nameOf = new Map<string, string>(
      (users as { user_id: string; display_name: string }[])
        .map((u) => [u.user_id, u.display_name]),
    );
    out.push({
      provider: "sleeper",
      leagueId: String(lg["league_id"]),
      season: Number(lg["season"] ?? state.season),
      readAt: Date.now(),
      name: String(lg["name"]),
      size: Number(lg["total_rosters"]),
      pays: (lg["scoring_settings"] ?? {}) as Pays,
      slots: (lg["roster_positions"] ?? null) as string[] | null,
      userId: user.user_id,
      team: nameOf.get(user.user_id) ?? username,
      members: Object.fromEntries(nameOf),
      myRoster: sleeperPlayersOf(players, mine?.players),
      myPicks: held(mine ? mine.roster_id : -1),
      // where you sit in the order, so a keeper is priced against the
      // pick you would actually make rather than the middle of a round
      draftSlot: drafts?.[0]?.draft_order?.[user.user_id] ?? null,
      snake: !drafts?.[0] || drafts[0].type === "snake",
      keepers: keeperLeague(lg, rosters as SleeperRoster[]),
      keepersPerTeam: keeperLeague(lg, rosters as SleeperRoster[])
        ? (lg["settings"]?.["max_keepers"] ?? null)
        : null,
      playoffTeams: Number(lg["settings"]?.["playoff_teams"]) || null,
      // the week the playoffs start, so the regular season is the one before
      lastRegularWeek: Number(lg["settings"]?.["playoff_week_start"])
        ? Number(lg["settings"]["playoff_week_start"]) - 1
        : null,
      divisions: sleeperDivisions(lg),
      // Sleeper's re-seed setting; its bracket then names no first-round
      // game as where a second-round side comes from
      reseed: Number(lg["settings"]?.["playoff_seed_type"]) === 1,
      medianGame: Number(lg["settings"]?.["league_average_match"]) === 1,
      picks: tradesPicks
        ? picksHeld({
            rosters: rosters as SleeperRoster[],
            traded: traded ?? [],
            seasons: pickSeasons,
            rounds,
            ownerOf: (id) => {
              const owner = ownerOfRoster.get(id) ?? String(id);

              return nameOf.get(owner) ?? owner;
            },
          })
        : null,
      // Sleeper says 99 for a league with no deadline
      tradeDeadline: Number(settings["trade_deadline"]) > 0 && Number(settings["trade_deadline"]) < 99
        ? Number(settings["trade_deadline"])
        : null,
      dynasty: type === 2,
      pickups: sleeperPickups(
        moves,
        (id) => sleeperPlayerOf(players, id),
        (id) => {
          const owner = ownerOfRoster.get(id) ?? String(id);

          return nameOf.get(owner) ?? owner;
        },
      ),
      pending: sleeperPendingTrades(
        moves,
        (id) => sleeperPlayerOf(players, id),
        (id) => {
          const owner = ownerOfRoster.get(id) ?? String(id);

          return nameOf.get(owner) ?? owner;
        },
      ),
      allRosters: (rosters as SleeperRoster[]).map((r) => ({
        owner: nameOf.get(r.owner_id) ?? r.owner_id,
        picks: held(r.roster_id),
        keys: sleeperPlayersOf(players, r.players),
        ...(sleeperRecord(r) ? { record: sleeperRecord(r)! } : {}),
        division: r.settings?.division ?? null,
      })),
    });
  }

  return out;
}

/** the weeks whose transactions can hold a trade still to go through: this one and the one before */
export const legsToRead = (state: { leg?: number; week?: number } | null | undefined) => {
  const leg = Number(state?.leg ?? state?.week) || 0;

  return leg > 1 ? [leg - 1, leg] : leg === 1 ? [1] : [];
};

/** a player a team added off waivers or free agency, and the week it did */
export interface Pickup {
  owner: string;
  key: string;
  name: string;
  week: number;
}

/**
 * Every finished waiver claim and free agent add in the transactions
 * read. A claim the league turned down never put the player on a roster,
 * so only finished ones count.
 */
export function sleeperPickups(
  txs: SleeperTransaction[],
  playerOf: (id: string) => RosterPlayer | null,
  ownerOf: (rosterId: number) => string,
): Pickup[] {
  return txs
    .filter((tx) => (tx.type === "waiver" || tx.type === "free_agent") &&
      tx.status === "complete" && tx.leg)
    .flatMap((tx) => Object.entries(tx.adds ?? {}).flatMap(([id, roster]) => {
      const his = playerOf(id);

      return his ? [{ owner: ownerOf(roster), key: his.key, name: his.name, week: tx.leg! }] : [];
    }));
}

/** one of Sleeper's transactions, as much of it as a trade or a pickup needs */
export interface SleeperTransaction {
  transaction_id: string;
  type: string;
  status: string;
  /** the week it was made in */
  leg?: number;
  created?: number;
  adds?: Record<string, number> | null;
  drops?: Record<string, number> | null;
  draft_picks?: {
    season: string | number; round: number; roster_id: number;
    previous_owner_id: number; owner_id: number;
  }[] | null;
}

/**
 * The trades Sleeper lists that have not gone through: a trade both
 * managers accepted waits out the league's review as pending, and the
 * rosters do not show it until it is processed. A finished trade is in
 * the rosters already and a failed one never will be, so both are left
 * out. Every other status is kept with its word, since a status nobody
 * has seen is better shown and switched off than silently lost.
 *
 * Each player goes from the roster that drops him to the one that adds
 * him, and one dropped to make room goes to nobody. A pick goes from the
 * roster that held it to the one that will.
 */
export function sleeperPendingTrades(
  txs: SleeperTransaction[],
  playerOf: (id: string) => RosterPlayer | null,
  ownerOf: (rosterId: number) => string,
): Move[] {
  const seen = new Set<string>();
  const out: Move[] = [];

  for (const tx of txs) {
    if (tx.type !== "trade" || ["complete", "failed"].includes(tx.status) ||
      seen.has(tx.transaction_id)) {
      continue;
    }

    seen.add(tx.transaction_id);

    const adds = tx.adds ?? {};
    const drops = tx.drops ?? {};
    const ids = [...new Set([...Object.keys(adds), ...Object.keys(drops)])];

    out.push({
      id: "league:" + tx.transaction_id,
      by: "league",
      status: tx.status,
      ...(tx.created ? { at: tx.created } : {}),
      players: ids.flatMap((id) => {
        const p = playerOf(id);

        if (!p) {
          return [];
        }

        return [{
          ...p,
          from: drops[id] === undefined ? null : ownerOf(drops[id]!),
          to: adds[id] === undefined ? null : ownerOf(adds[id]!),
        }];
      }),
      picks: (tx.draft_picks ?? []).map((d) => {
        const original = ownerOf(d.roster_id);
        const season = Number(d.season);

        return {
          id: pickId({ season, round: d.round, from: original }),
          season,
          round: d.round,
          original,
          giver: ownerOf(d.previous_owner_id),
          to: ownerOf(d.owner_id),
        };
      }),
    });
  }

  return out;
}

/** a draft pick as Sleeper lists it, as much as the keeper rules read */
interface SleeperPick {
  player_id: string;
  picked_by?: string;
  roster_id?: number;
  round: number;
  is_keeper?: boolean | null;
}

/**
 * What the keeper rules need from Sleeper: this season's draft and who
 * was kept in it, who was kept the season before, every finished move,
 * and each roster when the pool froze. Nothing when the league has no
 * draft to read.
 */
async function sleeperKeeperFacts(league: League, freezeWeek: number | null): Promise<KeeperFacts | null> {
  const id = league.leagueId;
  const [lg, rosters, drafts, players] = await Promise.all([
    ask("/league/" + id),
    ask("/league/" + id + "/rosters") as Promise<SleeperRoster[]>,
    ask("/league/" + id + "/drafts").catch(() => []),
    sleeperPlayers(),
  ]);
  const draft = (drafts as { draft_id: string; status: string }[])?.find((d) => d.status === "complete");

  if (!draft) {
    return null;
  }

  const ownerOfRoster = new Map(rosters.map((r) => [r.roster_id, league.members[r.owner_id] ?? r.owner_id]));
  const ownerOfUser = (user: string | undefined) => (user ? league.members[user] ?? user : undefined);
  const keyOf = (playerId: string) => sleeperPlayerOf(players, playerId)?.key;
  const lastWeek = Math.min(SEASON_WEEKS, (league.lastRegularWeek ?? 14) + 3);
  const previous = lg?.["previous_league_id"] as string | undefined;
  const [picks, before, moves, frozenAt] = await Promise.all([
    ask("/draft/" + draft.draft_id + "/picks") as Promise<SleeperPick[]>,
    previous
      ? ask("/league/" + previous + "/drafts")
        .then((ds: { draft_id: string; status: string }[]) => ds?.find((d) => d.status === "complete"))
        .then((d) => (d ? ask("/draft/" + d.draft_id + "/picks") as Promise<SleeperPick[]> : null))
        .catch(() => null)
      : Promise.resolve(null),
    Promise.all(Array.from({ length: lastWeek }, (_, k) =>
      ask("/league/" + id + "/transactions/" + (k + 1)).catch(() => [])))
      .then((all) => all.flatMap((txs) => Array.isArray(txs) ? txs as SleeperTransaction[] : [])),
    freezeWeek
      ? ask("/league/" + id + "/matchups/" + freezeWeek).catch(() => null) as Promise<SleeperMatchup[] | null>
      : Promise.resolve(null),
  ]);
  const side = (entries: Record<string, number> | null | undefined) =>
    Object.entries(entries ?? {}).flatMap(([playerId, roster]) => {
      const key = keyOf(playerId);

      return key ? [{ key, owner: ownerOfRoster.get(roster) ?? String(roster) }] : [];
    });
  const frozen = Array.isArray(frozenAt) && frozenAt.some((m) => m.players?.length)
    ? Object.fromEntries(frozenAt.map((m) => [
      ownerOfRoster.get(m.roster_id) ?? String(m.roster_id),
      (m.players ?? []).flatMap((p) => keyOf(p) ?? []),
    ]))
    : null;

  return {
    season: league.season,
    drafted: (picks ?? []).flatMap((pick) => {
      const key = keyOf(pick.player_id);
      const owner = (pick.roster_id !== undefined ? ownerOfRoster.get(pick.roster_id) : undefined) ??
        ownerOfUser(pick.picked_by);

      return key && owner ? [{ key, owner, round: pick.round, kept: Boolean(pick.is_keeper) }] : [];
    }),
    // last season's rosters may be numbered differently, so a keeper there
    // is matched by the manager who kept him
    keptLastSeason: before
      ? before.filter((pick) => pick.is_keeper).flatMap((pick) => {
        const key = keyOf(pick.player_id);
        const owner = ownerOfUser(pick.picked_by);

        return key && owner ? [{ key, owner }] : [];
      })
      : null,
    moves: moves
      .filter((tx) => tx.status === "complete" && tx.leg)
      .map((tx) => ({
        week: tx.leg!,
        at: tx.created ?? 0,
        kind: tx.type === "trade" ? "trade" as const
          : tx.type === "waiver" || tx.type === "free_agent" ? "pickup" as const
            : "other" as const,
        adds: side(tx.adds),
        drops: side(tx.drops),
      })),
    frozen,
  };
}

/** the draft as Sleeper has it right now, or nothing before it exists */
async function sleeperDraft(league: League): Promise<DraftNow | null> {
  const drafts = await ask("/league/" + league.leagueId + "/drafts");

  if (!drafts?.[0]) {
    return null;
  }

  return {
    draft: await ask("/draft/" + drafts[0].draft_id),
    picks: await ask("/draft/" + drafts[0].draft_id + "/picks"),
  };
}

interface SleeperMatchup {
  matchup_id: number | null;
  roster_id: number;
  points?: number;
  starters?: string[];
  players?: string[];
  starters_points?: number[];
  players_points?: Record<string, number>;
}

/**
 * The slots a starter can fill, in the order Sleeper lists a lineup.
 *
 * roster_positions counts the whole roster, bench and injured reserve
 * included, and the starters array covers only the slots that play. Left
 * unfiltered every lineup would be labelled a slot or two off the end.
 */
const sleeperStartingSlots = (slots: string[] | null) =>
  (slots ?? []).filter((slot) => !["BN", "IR", "TAXI"].includes(slot));

/**
 * What one of Sleeper's weekly stats records is worth in a league: each
 * count times what the league's settings pay for it. Sleeper spells both
 * the same way, and this is how it arrives at its own matchup figures.
 */
export function sleeperPointsOf(record: StatRecord, pays: Pays): number {
  let points = 0;

  for (const [category, rate] of Object.entries(pays)) {
    const n = record[category];

    if (typeof n !== "number" || typeof rate !== "number") {
      continue;
    }

    points += n * rate;
  }

  return toHundredth(points);
}

/**
 * A player's points and stat line, both off his one record in the week's
 * stats. No record means he has not done anything yet.
 */
export function sleeperPlayedOf(
  record: StatRecord | undefined, position: string | undefined, pays: Pays,
): { points: number; stats?: PlayerStats } {
  if (!record) {
    return { points: 0 };
  }

  return {
    points: sleeperPointsOf(record, pays),
    stats: sleeperStatsOf(record, position),
  };
}

/**
 * The week's stats for a live page, or null when they cannot be had. A
 * league saved before its scoring was kept cannot price them, and then
 * the matchup feed's own figures are all there is.
 */
async function liveStatsFor(
  league: League, week: number,
): Promise<WeekStats | null> {
  if (!Object.keys(league.pays ?? {}).length) {
    return null;
  }

  try {
    return await sleeperWeekStats(league.season, week, LIVE_STATS_FOR);
  } catch (e) {
    console.warn("Sleeper's weekly stats did not load, so this uses its " +
      "matchup scores without stat lines.", e);

    return null;
  }
}

/** this week's games, both sides of each, as Sleeper has them now */
async function sleeperMatchups(
  league: League,
  week: number,
): Promise<Matchup[]> {
  const [raw, rosters, stats] = await Promise.all([
    askFresh("/league/" + league.leagueId + "/matchups/" + week),
    ask("/league/" + league.leagueId + "/rosters"),
    liveStatsFor(league, week),
  ]);
  const players = await sleeperPlayers();
  // one record gives a player both his points and his line, and the
  // matchup feed's figure rides along as what settles a finished game
  const playedOf = (id: string, position: string | undefined, booked: number) =>
    stats
      ? { ...sleeperPlayedOf(stats[id], position, league.pays), booked }
      : { points: booked, booked };
  const ownerOf = new Map(
    (rosters as SleeperRoster[] ?? []).map((r) => [
      r.roster_id,
      league.members[r.owner_id] ?? r.owner_id,
    ]),
  );
  const userOf = new Map(
    (rosters as SleeperRoster[] ?? []).map((r) => [r.roster_id, r.owner_id]),
  );
  // Sleeper sometimes sends a week's matchup with no lineup on it even
  // though the team has one, and the roster keeps the same lineup, so
  // an empty side here means nobody has started anybody anywhere
  const lineupOf = new Map(
    (rosters as SleeperRoster[] ?? []).map((r) => [r.roster_id, r.starters]),
  );
  const slots = sleeperStartingSlots(league.slots);

  const sideOf = (side: SleeperMatchup): Side => {
    const scored = side.players_points ?? {};
    const starting = side.starters ?? lineupOf.get(side.roster_id) ?? [];
    const starters: Side["starters"] = [];

    for (const [i, id] of starting.entries()) {
      const player = sleeperPlayerOf(players, id);

      if (player) {
        starters.push({
          key: player.key,
          name: player.name,
          ...(player.team ? { team: player.team } : {}),
          slot: slots[i] ?? player.pos ?? "FLEX",
          ...playedOf(
            id, player.pos, side.starters_points?.[i] ?? scored[id] ?? 0),
        });
      }
    }

    const adjustment = adjustmentOf(side.points ?? 0, starters);

    return {
      owner: ownerOf.get(side.roster_id) ?? String(side.roster_id),
      ...(userOf.get(side.roster_id)
        ? { ownerId: userOf.get(side.roster_id)! }
        : {}),
      points: sideTotalOf(starters, adjustment),
      adjustment,
      starters,
      bench: (side.players ?? [])
        .filter((id) => !starting.includes(id))
        .map((id) => ({ id, player: sleeperPlayerOf(players, id) }))
        .filter((b): b is { id: string; player: RosterPlayer } => Boolean(b.player))
        .map(({ id, player }) => ({
          key: player.key,
          name: player.name,
          ...playedOf(id, player.pos, scored[id] ?? 0),
        })),
    };
  };

  const paired = new Map<number, SleeperMatchup[]>();

  for (const side of (raw ?? []) as SleeperMatchup[]) {
    if (side.matchup_id === null || side.matchup_id === undefined) {
      continue;
    }

    paired.set(side.matchup_id, [...paired.get(side.matchup_id) ?? [], side]);
  }

  // a bye week, or a league still filling up, leaves a matchup id with
  // one roster under it, and there is no game to show for that
  return [...paired.values()]
    .filter((sides) => sides.length === 2)
    .map((sides) => ({ sides: [sideOf(sides[0]!), sideOf(sides[1]!)] as [Side, Side] }));
}

/** what one player scored in one week, in this league's own scoring */
export interface PlayerWeek {
  key: string;
  name: string;
  position: string;
  team: string | null;
  points: number;
  /**
   * Where the figure came from: the league's own rates run over the
   * counted stats, or Sleeper's full point total for a player whose
   * categories this league prices nothing for.
   */
  scoredBy: "league" | "ppr";
}

type WeekStats = Record<string, StatRecord>;

/** the last week of stats read, since a live week is read again and again */
let statsRead: { key: string; at: number; stats: WeekStats } | null = null;

/** how old the week's review lets its stats get */
const STATS_FOR = 5 * 60 * 1000;

/**
 * And a live card, which reads them on every poll. Sleeper's edge keeps
 * the feed for thirty seconds, so asking more often gets nothing newer.
 */
const LIVE_STATS_FOR = 30 * 1000;

async function sleeperWeekStats(
  season: number, week: number, goodFor = STATS_FOR,
): Promise<WeekStats> {
  const key = season + "/" + week;

  if (statsRead?.key === key && Date.now() - statsRead.at < goodFor) {
    return statsRead.stats;
  }

  const raw = await askWithin(
    "/stats/nfl/regular/" + season + "/" + week, LIVE_STATS_FOR);
  const stats = (raw ?? {}) as WeekStats;

  statsRead = { key, at: Date.now(), stats };

  return stats;
}

/**
 * Every player's week, whoever has him, which is what says who the free
 * agents of the week were. Sleeper spells its own stats the way its
 * leagues spell what they pay for, so a league's settings run over them;
 * a player those settings pay nothing for takes his full point total
 * instead, which is the case for a league that has said nothing at all.
 */
export async function sleeperWeekPoints(
  league: League, week: number,
): Promise<PlayerWeek[]> {
  const [stats, players] = await Promise.all([
    sleeperWeekStats(league.season, week),
    sleeperPlayers(),
  ]);
  const pays = league.pays ?? {};
  const priced = Object.keys(pays).length > 0;
  const out: PlayerWeek[] = [];

  for (const [id, line] of Object.entries(stats)) {
    const player = players[id];

    if (!player || !line) {
      continue;
    }

    const ppr = line["pts_ppr"] ?? line["pts_half_ppr"] ?? line["pts_std"] ?? 0;
    // paidFor skips anything that is not a number, a null among them
    const own = priced ? paidFor(line as Record<string, number>, pays) : 0;
    const took = priced && own !== 0;
    const his = sleeperOnBoard(player);

    out.push({
      key: his.key,
      name: player.n,
      position: his.pos,
      team: his.team ?? null,
      points: took ? own : ppr,
      scoredBy: took ? "league" : "ppr",
    });
  }

  return out;
}

export class NeedsEspnCookies extends Error {}

/**
 * ESPN keeps a private league behind the cookies your sign in leaves
 * on espn.com, a browser sends those only to espn.com, and javascript
 * cannot set them by hand. The relay can, so its address and the two
 * cookies stay in this browser and go nowhere else.
 */
async function throughTheWorker(leagueId: string, season: number, query: string) {
  const where = stored("espnWorker", "") || ESPN_WORKER;
  const swid = stored("espnSwid", "");
  const s2 = stored("espnS2", "");

  if (!swid || !s2) {
    throw new NeedsEspnCookies(
      "That ESPN league is private, so it needs your two ESPN cookies.",
    );
  }

  const at = where.replace(/\/+$/, "") + "/espn/" +
    encodeURIComponent(leagueId) + "?season=" + season + query;
  const answered = await fetch(
    at, { headers: { "x-espn-swid": swid, "x-espn-s2": s2 } },
  ).catch((e: Error) => {
    throw new NeedsEspnCookies(
      `could not reach the relay at ${where}: ${e.message}`);
  });

  if (ESPN_MISSING.has(answered.status) || answered.status >= 500) {
    throw espnTrouble(answered.status, leagueId, season);
  }

  const said = await answered.json().catch(() => {
    throw new NeedsEspnCookies(
      `the relay returned ${answered.status}, and the response was not JSON`);
  });

  if (said.error) {
    // stale cookies look exactly like never having had any, so the page
    // says what to do rather than what went wrong
    throw new NeedsEspnCookies(said.error);
  }

  keep("espnAsked", new Date().toISOString().slice(0, 10));

  return said;
}

/** a SWID is a GUID, braces or not */
const ESPN_GUID =
  /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/i;

/** espn_s2 runs to a couple of hundred characters; nothing else pasted does */
const ESPN_S2_LEAST = 80;

/** what an espn_s2 value is made of, URL-encoded or shown decoded */
const ESPN_S2_CHARS = /^[A-Za-z0-9%_.+/=-]+$/;

/**
 * Take the two cookies out of whatever was pasted. What arrives might be
 * the whole cookie line off the site, a row copied out of the browser's
 * cookie table, or the two values on their own, one after the other,
 * which is what the steps ask for.
 *
 * The values used to need their names in front of them, so two values
 * pasted on their own, the way the steps say, saved nothing and the box
 * just emptied. A SWID copied without its braces, or URL-encoded as
 * %7B...%7D, and an espn_s2 shown decoded, with + / and = where the
 * cookie has %2B %2F and %3D, are all taken now. The decoded one is
 * encoded back, since that is what ESPN set and expects to be sent.
 */
export function espnCookiesFrom(pasted: string) {
  const guid = pasted.replace(/%7B/gi, "{").replace(/%7D/gi, "}")
    .match(ESPN_GUID);
  const swid = guid ? `{${guid[0]}}` : "";
  const named = pasted.match(/espn_s2\s*[=:\s]\s*["']?([^\s;"',]+)/i)?.[1];
  const s2 = named && named.length >= ESPN_S2_LEAST && ESPN_S2_CHARS.test(named)
    ? named
    : pasted.split(/[\s;"',]+/)
      .map((one) => one.replace(/^espn_s2=/i, ""))
      .filter((one) => one.length >= ESPN_S2_LEAST &&
        ESPN_S2_CHARS.test(one) && !ESPN_GUID.test(one))
      .sort((a, b) => b.length - a.length)[0] ?? "";

  return {
    swid,
    s2: /[+/=]/.test(s2) && !s2.includes("%") ? encodeURIComponent(s2) : s2,
  };
}

/**
 * One league, however it has to be reached.
 *
 * A page here cannot read the cookies espn.com keeps, and never will:
 * that rule is what stops any site reading your bank session. It can
 * ask the browser to send them, and whether the browser agrees is
 * ESPN's choice. So a private league is tried this way first, in case
 * it opens for nothing, and only then does it come down to the relay.
 */
async function espnAnswer(
  leagueId: string,
  season: number,
  views: string[] = ["mTeam", "mSettings", "mRoster", "mDraftDetail"],
  week?: number,
) {
  const query = views.map((view) => "&view=" + view).join("") +
    (week === undefined ? "" : "&scoringPeriodId=" + week);
  const at = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/" +
    season + "/segments/0/leagues/" + encodeURIComponent(leagueId) +
    "?" + query.slice(1);
  const answered = await fetch(at, { credentials: "include", cache: "no-store" }).catch(() => null);

  if (answered?.ok) {
    return await answered.json();
  }

  // a private league refuses, or fails the browser's cross site check,
  // and only those are worth sending your cookies through the relay for
  if (answered && !ESPN_REFUSED.has(answered.status)) {
    throw espnTrouble(answered.status, leagueId, season);
  }

  return await throughTheWorker(leagueId, season, query);
}

/** what ESPN returns for a league it will not show without your cookies */
const ESPN_REFUSED = new Set([401, 403]);

/** and for an id it cannot read, or a league or season it does not have */
const ESPN_MISSING = new Set([400, 404]);

/** what to say when ESPN turns a league down for a reason cookies will not fix */
function espnTrouble(status: number, leagueId: string, season: number): Error {
  // ESPN's answer to a request with no league id in it
  if (status === 405 || !leagueId) {
    return new Error(NO_ESPN_LEAGUE_ID);
  }

  if (ESPN_MISSING.has(status)) {
    return new Error(`ESPN has no league ${leagueId} for season ${season}.`);
  }

  return new Error(`ESPN sent back an error (${status}). Try again in a minute.`);
}

export interface EspnEntry {
  playerId?: number;
  lineupSlotId?: number;
  playerPoolEntry?: {
    /** what he has scored in the week that was asked for */
    appliedStatTotal?: number;
    player?: {
      id?: number;
      fullName?: string;
      defaultPositionId?: number;
      proTeamId?: number;
      /** ESPN's own word for it, which is not Sleeper's word */
      injuryStatus?: string;
      stats?: EspnStatRecord[];
    };
  };
}

/**
 * One of the stat records ESPN puts on a player. Source 0 is what he did
 * and source 1 a projection, and split 1 is a single scoring period.
 */
export interface EspnStatRecord {
  scoringPeriodId?: number;
  statSourceId?: number;
  statSplitTypeId?: number;
  /** points in this league, by stat, and what they add up to */
  appliedStats?: Record<string, number>;
  appliedTotal?: number;
  /** what he did, by ESPN's number for each stat */
  stats?: Record<string, number>;
}

const ACTUAL = 0;

const ONE_PERIOD = 1;

/** what a roster entry says he actually did in the week asked for */
const espnWeekRecordOf = (entry: EspnEntry, week: number) =>
  entry.playerPoolEntry?.player?.stats?.find((record) =>
    record.statSourceId === ACTUAL &&
    record.statSplitTypeId === ONE_PERIOD &&
    record.scoringPeriodId === week);

/**
 * A player's points and stat line, both off his one ESPN record for the
 * week. ESPN adds up the points on the same record, so the total it puts
 * on the roster entry is kept as what settles a finished game.
 */
export function espnPlayedOf(
  entry: EspnEntry, position: string | undefined, week: number,
): { points: number; stats?: PlayerStats; booked: number } {
  const booked = entry.playerPoolEntry?.appliedStatTotal ?? 0;
  const record = espnWeekRecordOf(entry, week);

  if (!record) {
    return { points: booked, booked };
  }

  return {
    points: toHundredth(record.appliedTotal ?? booked),
    ...(record.stats ? { stats: espnStatsOf(record.stats, position) } : {}),
    booked,
  };
}

/**
 * ESPN's injury words, in Sleeper's. The two providers say the same
 * things differently, and everything downstream reads Sleeper's set, so
 * this is where the difference stops. A word not listed here, ACTIVE
 * among them, means nothing worth passing on.
 */
const ESPN_INJURIES: Record<string, string> = {
  OUT: "Out",
  INJURY_RESERVE: "IR",
  PHYSICALLY_UNABLE_TO_PERFORM: "PUP",
  SUSPENSION: "Sus",
  DOUBTFUL: "Doubtful",
  QUESTIONABLE: "Questionable",
  DAY_TO_DAY: "Questionable",
};

interface EspnTeam {
  id: number;
  divisionId?: number;
  name?: string;
  location?: string;
  nickname?: string;
  roster?: { entries?: EspnEntry[] };
  record?: {
    overall?: {
      wins?: number; losses?: number; ties?: number; pointsFor?: number;
    };
  };
}

/** what an ESPN team has won and scored so far */
function espnRecord(team: EspnTeam): TeamRecord | undefined {
  const said = team.record?.overall;

  if (!said || said.wins === undefined) {
    return undefined;
  }

  return {
    wins: said.wins ?? 0,
    losses: said.losses ?? 0,
    ties: said.ties ?? 0,
    pointsFor: said.pointsFor ?? 0,
  };
}

/**
 * One ESPN player as the board knows him.
 *
 * A roster entry usually spells the player out, but sometimes gives only
 * his number, and then the player list is the only way to know him.
 */
function espnPlayerOf(players: EspnPlayers, entry: EspnEntry): RosterPlayer | null {
  const player = entry.playerPoolEntry?.player;
  const id = player?.id ?? entry.playerId;
  const listed = id ? players[id] : undefined;
  const hurt = ESPN_INJURIES[player?.injuryStatus ?? ""];

  if (player?.fullName) {
    const pos = ESPN_POSITIONS[player.defaultPositionId ?? -1] ?? listed?.p ?? "";
    const name = espnNameOf(id!, player.fullName, pos);
    const team = ESPN_TEAMS[player.proTeamId ?? -1];
    const key = boardKeyOf(name, pos, team);

    return {
      name, key, pos: boardPositionOf(key, pos),
      ...(team ? { team } : {}),
      ...(hurt ? { hurt } : {}),
    };
  }

  if (!listed) {
    return null;
  }

  const key = boardKeyOf(listed.n, listed.p);

  return {
    name: listed.n,
    key,
    pos: boardPositionOf(key, listed.p),
    ...(hurt ? { hurt } : {}),
  };
}

interface EspnPick {
  playerId: number;
  teamId: number;
  roundId: number;
  roundPickNumber: number;
  overallPickNumber: number;
  keeper?: boolean;
  reservedForKeeper?: boolean;
}

/**
 * Which slot each team picks from.
 *
 * ESPN lists the teams in the order they pick, so a team's place in
 * that list is its slot. The list gets shuffled an hour before the
 * draft starts, so it is read fresh every time rather than kept. Round
 * one gives the same order, and is used if the list is missing.
 */
function espnOrder(said: {
  settings?: { draftSettings?: { pickOrder?: number[] } };
  draftDetail?: { picks?: EspnPick[] };
}): Record<string, number> {
  const order: Record<string, number> = {};

  for (const [i, teamId] of (said.settings?.draftSettings?.pickOrder ?? [])
    .entries()) {
    order[String(teamId)] = i + 1;
  }

  if (Object.keys(order).length) {
    return order;
  }

  for (const pick of said.draftDetail?.picks ?? []) {
    if (pick.roundId === 1) {
      order[String(pick.teamId)] = pick.roundPickNumber;
    }
  }

  return order;
}

export interface EspnScoringItem {
  statId: number;
  points?: number;
  pointsOverrides?: Record<string, number>;
}

/** a league's scoring, in the board's categories */
export function espnPays(items: EspnScoringItem[]): Pays {
  const worth = new Map<number, number>();

  for (const item of items) {
    worth.set(item.statId, espnWorthOf(item));
  }

  const pays: Pays = {};

  for (const [id, named] of Object.entries(ESPN_STATS)) {
    const paid = worth.get(Number(id));

    if (paid !== undefined) {
      for (const category of named) {
        pays[category] = paid;
      }
    }
  }

  // a league that prices the ladder at all prices the whole of it, so
  // the steps ESPN left out are worth nothing rather than left unsaid
  const laddered = ESPN_PTS_ALLOWED.some(([, ids]) =>
    ids.some((id) => worth.has(id)));

  for (const [category, ids] of ESPN_PTS_ALLOWED) {
    const said = ids.map((id) => worth.get(id) ?? (laddered ? 0 : undefined))
      .filter((v) => v !== undefined);

    if (said.length) {
      pays[category] = said.reduce((a, b) => a + b, 0) / said.length;
    }
  }

  return pays;
}

/** an ESPN league's divisions, when it has more than one */
function espnDivisions(said: unknown): { id: number; name: string }[] | null {
  const list = Array.isArray(said) ? said as { id?: number; name?: string }[] : [];
  const divisions = list
    .filter((d) => typeof d.id === "number")
    .map((d) => ({ id: d.id!, name: (d.name ?? `Division ${d.id! + 1}`).trim() }));

  return divisions.length > 1 ? divisions : null;
}

/** ESPN's names for the tiebreaker it seeds by, where we can follow it */
const ESPN_TIEBREAK: Record<string, Tiebreak> = {
  H2H_RECORD: "h2h",
  TOTAL_POINTS_SCORED: "pf",
  INTRA_DIVISION_RECORD: "division",
  TOTAL_POINTS_AGAINST: "paMost",
};

/**
 * The league id out of what was typed into the box: the number on its
 * own, or the whole address of the league's page on espn.com, which has
 * it after leagueId=. Nothing comes back for anything else.
 *
 * The box went to ESPN as it was. Left empty, which is easy after
 * saving the cookies first, ESPN answers 405, "HTTP Method Not
 * Supported", and the page said to try again in a minute.
 */
export function espnLeagueIdFrom(typed: string): string {
  const named = typed.match(/leagueId=(\d+)/i);

  if (named) {
    return named[1]!;
  }

  const bare = typed.replace(/[\s#]/g, "");

  return /^\d+$/.test(bare) ? bare : "";
}

/** what to say when there is no league id to look up */
export const NO_ESPN_LEAGUE_ID =
  "Put your ESPN league id in the box first. It is the number after " +
  "leagueId= in the address of your league's page on espn.com, and the " +
  "whole address works too.";

async function espnLeagues(typed: string, season: number): Promise<League[]> {
  const leagueId = espnLeagueIdFrom(typed);

  if (!leagueId) {
    throw new Error(NO_ESPN_LEAGUE_ID);
  }

  const said = await espnAnswer(leagueId, season);

  if (!said?.teams) {
    throw new Error("ESPN has no league with that id for this season.");
  }

  const settings = said.settings ?? {};
  const pays = espnPays(settings.scoringSettings?.scoringItems ?? []);
  const slots = espnSlotsOf(settings.rosterSettings?.lineupSlotCounts ?? {});

  const teams = said.teams as EspnTeam[];
  const nameOf = (team: EspnTeam) =>
    (team.name ?? [team.location, team.nickname].filter(Boolean).join(" ")).trim();
  const players = await espnPlayers(season).catch(() => ({} as EspnPlayers));
  const playersOf = (team: EspnTeam): RosterPlayer[] => (team.roster?.entries ?? [])
    .map((e) => espnPlayerOf(players, e))
    .filter((m): m is RosterPlayer => Boolean(m));
  const rounds = Math.max(
    ...(said.draftDetail?.picks ?? []).map((p: EspnPick) => p.roundId),
    ROUNDS,
  );
  const everyRound = Array.from({ length: rounds }, (_, i) => i + 1);
  const order = espnOrder(said);

  // every team is offered, since ESPN will not say which one is yours
  // unless you are signed in to it
  return teams.map((team) => ({
    provider: "espn" as const,
    leagueId: String(leagueId),
    season,
    readAt: Date.now(),
    name: (settings.name ?? "ESPN league").trim() + " (" + nameOf(team) + ")",
    size: teams.length,
    pays,
    slots,
    userId: String(team.id),
    team: nameOf(team),
    members: Object.fromEntries(teams.map((t) => [String(t.id), nameOf(t)])),
    myRoster: playersOf(team),
    myPicks: everyRound,
    draftSlot: order[String(team.id)] ?? null,
    snake: true,
    keepers: (settings.draftSettings?.keeperCount ?? 0) > 0,
    keepersPerTeam: settings.draftSettings?.keeperCount || null,
    playoffTeams: settings.scheduleSettings?.playoffTeamCount || null,
    lastRegularWeek: settings.scheduleSettings?.matchupPeriodCount || null,
    divisions: espnDivisions(settings.scheduleSettings?.divisions),
    seedTiebreak: ESPN_TIEBREAK[settings.scheduleSettings?.playoffSeedingRule ?? ""] ?? null,
    allRosters: teams.map((t) => ({
      owner: nameOf(t),
      picks: everyRound,
      keys: playersOf(t),
      ...(espnRecord(t) ? { record: espnRecord(t)! } : {}),
      division: t.divisionId ?? null,
    })),
  }));
}

/**
 * An ESPN draft as it is right now.
 *
 * The whole board exists before anyone picks: every slot is listed with
 * a player id of -1 until somebody fills it. Those empty slots are
 * dropped here, so what comes back is the picks actually made, which is
 * what Sleeper gives too.
 *
 * A pick has only a number in it, so names come from the player list.
 * Where ESPN has already put a player on a roster it gives his name in
 * this same answer, and that wins, since it cannot be out of date.
 */
async function espnDraft(league: League): Promise<DraftNow | null> {
  const said = await espnAnswer(league.leagueId, league.season);
  const detail = said?.draftDetail;

  if (!detail?.picks) {
    return null;
  }

  const picks = detail.picks as EspnPick[];
  const players = await espnPlayers(league.season).catch(() => ({} as EspnPlayers));
  const named = new Map<number, { name: string; pos: string }>();

  for (const [id, player] of Object.entries(players)) {
    named.set(Number(id), { name: player.n, pos: player.p });
  }

  for (const team of (said.teams ?? []) as EspnTeam[]) {
    for (const entry of team.roster?.entries ?? []) {
      const player = entry.playerPoolEntry?.player;
      const id = player?.id ?? entry.playerId;

      if (id && player?.fullName) {
        const pos = ESPN_POSITIONS[player.defaultPositionId ?? -1] ?? "";
        named.set(id, { name: espnNameOf(id, player.fullName, pos), pos });
      }
    }
  }

  const teams = (said.teams ?? []).length || league.size;
  const order = espnOrder(said);

  return {
    draft: {
      settings: { teams, rounds: Math.max(...picks.map((p) => p.roundId), 1) },
      draft_order: order,
      status: detail.drafted
        ? "complete"
        : detail.inProgress ? "drafting" : "pre_draft",
    },
    picks: picks
      .filter((pick) => named.has(pick.playerId))
      .map((pick) => ({
        player_id: String(pick.playerId),
        picked_by: String(pick.teamId),
        pick_no: pick.overallPickNumber ||
          (pick.roundId - 1) * teams + pick.roundPickNumber,
        round: pick.roundId,
        // the slot is where the team picks from, not where the pick
        // falls in the round: those two run opposite ways every other
        // round of a snake, which would mirror half the board
        draft_slot: order[String(pick.teamId)] ?? pick.roundPickNumber,
        is_keeper: Boolean(pick.keeper ?? pick.reservedForKeeper),
        name: named.get(pick.playerId)!.name,
        position: named.get(pick.playerId)!.pos,
        // a defence is already down as its code, which is what the
        // board looks one up by
        team: named.get(pick.playerId)!.pos === "DEF"
          ? named.get(pick.playerId)!.name
          : null,
      })),
  };
}

interface EspnScoreSide {
  teamId: number;
  totalPoints?: number;
  totalPointsLive?: number;
  rosterForCurrentScoringPeriod?: { entries?: EspnEntry[] };
  rosterForMatchupPeriod?: { entries?: EspnEntry[] };
}

/**
 * ESPN fills the current period's roster only for the week it thinks is
 * live, and puts every other week under the matchup period instead. It
 * rolls the live week over on the Tuesday night, so a Tuesday morning
 * that asks for the coming week gets a side with nobody on it unless
 * the other key is read too.
 */
const espnEntriesOf = (side: EspnScoreSide): EspnEntry[] =>
  side.rosterForCurrentScoringPeriod?.entries
    ?? side.rosterForMatchupPeriod?.entries
    ?? [];

interface EspnGame {
  matchupPeriodId?: number;
  home?: EspnScoreSide;
  away?: EspnScoreSide;
}

/** ESPN's numbers for the bench and for injured reserve */
const ESPN_BENCH = new Set([20, 21]);

/**
 * mMatchupScore alone gives the schedule and the two totals, and ESPN
 * only puts the week's lineups in it when mMatchup is asked for too.
 */
const ESPN_VIEWS = ["mTeam", "mMatchup", "mMatchupScore", "mRoster"];

/**
 * The week's games, both sides of each, as ESPN has them now.
 *
 * Asking for a period ESPN has not started can come back with no
 * schedule at all, which reads as a league with no games this week, so a
 * second ask leaves the period off and takes whatever it has. The
 * scoring period is what puts this week's points on a player, so it is
 * still asked for first.
 */
async function espnMatchups(league: League, week: number): Promise<Matchup[]> {
  const asked = await espnAnswer(
    league.leagueId, league.season, ESPN_VIEWS, week);
  const said = asked?.schedule
    ? asked
    : await espnAnswer(league.leagueId, league.season, ESPN_VIEWS);

  if (!said?.schedule) {
    return [];
  }

  const players = await espnPlayers(league.season).catch(() => ({} as EspnPlayers));
  const teams = (said.teams ?? []) as EspnTeam[];
  const ownerOf = new Map(teams.map((t) => [
    t.id,
    (t.name ?? [t.location, t.nickname].filter(Boolean).join(" ")).trim(),
  ]));

  const sideOf = (side: EspnScoreSide): Side => {
    const starters: Side["starters"] = [];
    const bench: Side["bench"] = [];

    for (const entry of espnEntriesOf(side)) {
      const player = espnPlayerOf(players, entry);

      if (!player) {
        continue;
      }

      const slot = entry.lineupSlotId ?? -1;
      const played = espnPlayedOf(entry, player.pos, week);

      if (ESPN_BENCH.has(slot)) {
        bench.push({ key: player.key, name: player.name, ...played });
      } else {
        starters.push({
          key: player.key,
          name: player.name,
          ...(player.team ? { team: player.team } : {}),
          slot: ESPN_SLOTS[slot] ?? player.pos ?? "FLEX",
          ...played,
        });
      }
    }

    // the live total is only there once a game is under way, so before
    // kickoff the settled total is the one to use
    const adjustment = adjustmentOf(
      side.totalPointsLive ?? side.totalPoints ?? 0, starters);

    return {
      owner: ownerOf.get(side.teamId) ?? String(side.teamId),
      ownerId: String(side.teamId),
      points: sideTotalOf(starters, adjustment),
      adjustment,
      starters,
      bench,
    };
  };

  return (said.schedule as EspnGame[])
    .filter((game) => game.matchupPeriodId === week && game.home && game.away)
    .map((game) => ({
      sides: [sideOf(game.home!), sideOf(game.away!)] as [Side, Side],
    }));
}

export const PROVIDERS: Record<string, Provider> = {
  sleeper: {
    label: "Sleeper",
    asks: "sleeper user",
    wants: "username",
    leaguesFor: (who) => sleeperLeagues(who),
    draftNow: sleeperDraft,
    matchupsFor: sleeperMatchups,
    weekPointsFor: sleeperWeekPoints,
    playoffBracket: sleeperPlayoffBracket,
    keeperFacts: sleeperKeeperFacts,
  },
  espn: {
    label: "ESPN",
    asks: "espn league id",
    wants: "league id",
    leaguesFor: espnLeagues,
    draftNow: espnDraft,
    matchupsFor: espnMatchups,
  },
};

export const providerOf = (league: { provider?: string } | null) =>
  PROVIDERS[league?.provider ?? "sleeper"]!;
