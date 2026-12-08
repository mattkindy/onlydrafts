/**
 * A league's season so far, and the rest of it played out.
 *
 * Everything here is worked out from the weeks the provider has already
 * scored, so it needs no model of its own until the playoff odds, which
 * need one for the weeks still to come. That model is deliberately
 * plain: each team scores a normal draw a week around what its roster
 * is projected to start, with the spread the league's own weeks show.
 * It knows nothing about matchups or injuries to come, so its numbers
 * are a fair reading of where a team stands rather than a forecast to
 * the tenth.
 */

import type { Matchup, Side } from "./providers.ts";
import type { Tiebreak } from "./playoffRules.ts";
import {
  placeSays, seedTable, tiesAtTheLine, type SeedRules, type TableNumbers, type TieDecider,
} from "./tiebreaks.ts";

/** the slots a lineup starts, leaving the bench and the reserve out */
export const startingSlots = (slots: string[] | null) =>
  (slots ?? []).filter((slot) => !["BN", "IR", "TAXI"].includes(slot));

/** who can play in each slot, in the names the providers use */
const FITS: Record<string, string[]> = {
  QB: ["QB"], RB: ["RB"], WR: ["WR"], TE: ["TE"], K: ["K"], DEF: ["DEF"],
  FLEX: ["RB", "WR", "TE"], WRRB_FLEX: ["RB", "WR"], REC_FLEX: ["WR", "TE"],
  SUPER_FLEX: ["QB", "RB", "WR", "TE"],
};

/**
 * The most a set of players could score in a lineup. Each player, best
 * first, takes the narrowest open slot he fits, so a running back fills
 * the running back slot before the flex and the flex is left for
 * whoever comes next. For lineups built of nested slots, which is every
 * lineup the two providers offer, that is the best lineup there is.
 */
export function bestLineupPoints(
  players: { points: number; position: string | undefined }[],
  slots: string[],
): number {
  const open = [...slots].sort(
    (a, b) => (FITS[a]?.length ?? 9) - (FITS[b]?.length ?? 9));
  const taken = new Array<boolean>(open.length).fill(false);
  let total = 0;

  for (const player of [...players].sort((a, b) => b.points - a.points)) {
    const at = open.findIndex((slot, i) =>
      !taken[i] && player.position !== undefined &&
      (FITS[slot] ?? [slot]).includes(player.position));

    if (at >= 0) {
      taken[at] = true;
      total += player.points;
    }
  }

  return total;
}

/** one team's season so far */
export interface TeamSeason {
  owner: string;
  wins: number;
  losses: number;
  ties: number;
  /** points for and points against */
  pf: number;
  pa: number;
  /** the record it would have playing every other team every week */
  allWins: number;
  allLosses: number;
  allTies: number;
  /** its wins against each week's median score, a tie counting half */
  medianWins: number;
  /** its record against each team it has played, a tie counting half a win */
  versus: Record<string, { won: number; games: number }>;
  /** what its starters scored, and the most its roster could have */
  started: number;
  best: number;
  /** its score each week, in week order, null for a week it had no game */
  weekly: (number | null)[];
}

/** the middle of some scores, halfway between the two middle ones when they are even */
function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);

  if (!sorted.length) {
    return 0;
  }

  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** the share of games a record wins, a tie counting half */
export const winShare = (w: number, l: number, t: number) =>
  w + l + t > 0 ? (w + t / 2) / (w + l + t) : 0;

/**
 * Every team's season off the weeks played. A week's games give each
 * side its points and its opponent's; the same week's scores give the
 * all-play record; and each side's starters and bench give what the
 * lineup scored against the most it could have.
 */
export function seasonOf(
  weeks: { week: number; games: Matchup[] }[],
  slots: string[] | null,
  positionOf: (key: string) => string | undefined,
): TeamSeason[] {
  const teams = new Map<string, TeamSeason>();
  const starting = startingSlots(slots);
  const teamOf = (owner: string) => {
    let team = teams.get(owner);

    if (!team) {
      team = {
        owner, wins: 0, losses: 0, ties: 0, pf: 0, pa: 0,
        allWins: 0, allLosses: 0, allTies: 0, medianWins: 0, versus: {}, started: 0, best: 0,
        weekly: weeks.map(() => null),
      };
      teams.set(owner, team);
    }

    return team;
  };
  const bestOf = (side: Side) => bestLineupPoints(
    [...side.starters, ...side.bench].map((p) => ({
      points: p.points, position: positionOf(p.key),
    })),
    starting.length ? starting : side.starters.map((s) => s.slot),
  );

  weeks.forEach(({ games }, at) => {
    const scores: { owner: string; points: number }[] = [];

    for (const game of games) {
      const [a, b] = game.sides;

      for (const [me, them] of [[a, b], [b, a]] as const) {
        const team = teamOf(me.owner);

        team.pf += me.points;
        team.pa += them.points;
        team.weekly[at] = me.points;
        team.started += me.points;
        // a best lineup can never score less than the one that played
        team.best += Math.max(me.points, bestOf(me));

        const versus = team.versus[them.owner] ??= { won: 0, games: 0 };

        versus.games++;

        if (me.points > them.points) {
          team.wins++;
          versus.won++;
        } else if (me.points < them.points) {
          team.losses++;
        } else {
          team.ties++;
          versus.won += 0.5;
        }

        scores.push({ owner: me.owner, points: me.points });
      }
    }

    const middle = medianOf(scores.map((one) => one.points));

    for (const one of scores) {
      const team = teamOf(one.owner);

      team.medianWins += one.points > middle ? 1 : one.points === middle ? 0.5 : 0;

      for (const other of scores) {
        if (other.owner === one.owner) {
          continue;
        }

        if (one.points > other.points) {
          team.allWins++;
        } else if (one.points < other.points) {
          team.allLosses++;
        } else {
          team.allTies++;
        }
      }
    }
  });

  return [...teams.values()];
}

/**
 * How many more games a team has won than its scoring earned it: its
 * wins against what its all-play share says a team that scores like it
 * wins over the same number of games.
 */
export const luckOf = (team: TeamSeason) =>
  team.wins + team.ties / 2 -
  winShare(team.allWins, team.allLosses, team.allTies) *
    (team.wins + team.losses + team.ties);

/** a team's weekly scoring, for the simulation */
export interface Strength {
  mean: number;
  sd: number;
}

/**
 * How widely a team's weeks spread around its own average, pooled over
 * the league, since eight weeks of one team say little about its spread
 * and twelve teams' worth say a good deal. A season too young to say
 * takes a quarter of the mean, which is about what a league shows.
 */
export function weeklySpread(teams: TeamSeason[], fallbackMean: number): number {
  let squares = 0;
  let count = 0;
  let kept = 0;

  for (const team of teams) {
    const played = team.weekly.filter((w): w is number => w !== null);

    if (played.length < 2) {
      continue;
    }

    const mean = played.reduce((a, b) => a + b, 0) / played.length;

    for (const week of played) {
      squares += (week - mean) ** 2;
    }

    count += played.length;
    kept++;
  }

  if (count - kept < 12) {
    return 0.25 * fallbackMean;
  }

  // a league whose weeks barely move, a few weeks in, would otherwise
  // play every remaining game out the same way every time; no league
  // spreads less than about an eighth of its mean
  return Math.max(Math.sqrt(squares / (count - kept)), 0.12 * fallbackMean);
}

/** the same random draws every time for the same inputs, so odds do not flicker */
function seeded(seed: number) {
  let s = seed >>> 0;

  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** a standard normal draw, from two uniform ones */
function normal(next: () => number): number {
  const u = Math.max(next(), 1e-12);

  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
}

export interface PlayoffOdds {
  owner: string;
  /** how often the team makes the playoffs */
  playoffs: number;
  /** how often it finishes top of the table */
  first: number;
  /** the wins it ends the regular season on, on average */
  wins: number;
  /** how often it wins its division, where division winners get in */
  division?: number;
  /** how often it wins the title, where the playoff weeks were handed in */
  champion?: number;
  /** how often it sits out the first round, where a short field gives byes */
  bye?: number;
  /**
   * How often it lands on each seed, the top seed first, where the playoff
   * weeks were handed in. Missing the playoffs is what is left over.
   */
  seeds?: number[];
  /**
   * How often it is still alive at the start of each playoff round, the
   * first round first, and last how often it wins the final. A team with a
   * bye is alive in the first round, since it has not been knocked out.
   */
  reach?: number[];
  /** how often it loses the final */
  second?: number;
  /** how often it wins the game for third, between the semifinal losers */
  third?: number;
  /**
   * Across the seasons played out, how often a tiebreaker put it in the
   * playoffs and how often one kept it out: it finished level on record
   * with a team that went the other way. Each simulated table is ranked by
   * the league's own tiebreakers, so these are the ties the rest of the
   * season can actually bring, not the ones in today's table.
   */
  ties?: TieOdds;
}

export interface TieOdds {
  /** share of seasons it got in on a tiebreaker */
  won: number;
  /** share of seasons it missed on one */
  lost: number;
  /** of those seasons, the share each tiebreaker settled, the commonest first */
  by: { by: TieDecider; share: number }[];
  /** the teams it was level with at the line, by share of those seasons, the commonest first */
  against: { owner: string; share: number }[];
}

/** one playoff game as it came up across the seasons played out */
export interface BracketGame {
  /** the round, the first round 0 */
  round: number;
  /** the higher seed first */
  a: string;
  b: string;
  /** how often the two met in that round */
  share: number;
  /** how often `a` won when they did */
  aWins: number;
}

/**
 * How many weeks a bracket of this many teams takes, one round a week:
 * six teams is three, the top two sitting out the first.
 */
export const playoffRounds = (teams: number) =>
  teams < 2 ? 0 : Math.ceil(Math.log2(teams));

/**
 * The seeds down a bracket of `size` places, top seed first, so that
 * neighbours meet: 1 8 4 5 2 7 3 6. A seed past the teams that made it
 * is a bye for whoever it was drawn against.
 */
export function bracketSlots(size: number): number[] {
  let slots = [1];

  while (slots.length < size) {
    const n = slots.length * 2;

    slots = slots.flatMap((s) => [s, n + 1 - s]);
  }

  return slots;
}

/** the key a forced result goes under: the week's place in the run and the pair */
export const pairKey = (week: number, a: string, b: string) =>
  week + ":" + [a, b].sort().join("|");

/**
 * What a forced result says when nobody won: the game is a tie, half a
 * win to each side. No team can be called this, since team names are
 * printable.
 */
export const TIE = "\u0000tie";

/** the week's place in the run a forced result's key is for */
export const weekOfPair = (key: string) => Number(key.split(":")[0]);

/** one way your season can stand after a week still to play */
export interface PathOutcome {
  /** your wins from here through that week */
  won: number;
  /** your ties by then, which only a pick makes, so the same in every season */
  tied: number;
  /** and your games from here through it */
  played: number;
  /** how often the season goes that way */
  share: number;
  /** your playoff chance when it does */
  playoffs: number;
}

export interface PlayoffRun {
  odds: PlayoffOdds[];
  /** your odds if you win this week's game, and if you lose it */
  ifWin: number | null;
  ifLose: number | null;
  /**
   * After each week still to play, this one first, the records you can
   * have from here, how often you have each and how often you make it
   * from there. Empty without a team of yours in the table.
   */
  path: PathOutcome[][];
  /**
   * The playoff games that came up in each round, the likeliest first,
   * where the playoff weeks were handed in. The third place game is not
   * among them.
   */
  games?: BracketGame[][];
}

/** your playoff chance across all the ways a week can leave you */
export const chanceOf = (outcomes: PathOutcome[]) =>
  outcomes.reduce((sum, o) => sum + o.share * o.playoffs, 0);

/**
 * The playoff chance a given share of seasons sit at or under, from the
 * ways a week can leave you. Each outcome stands at the middle of its
 * share and the chance runs straight between them, so two equally
 * likely outcomes put the median halfway between their chances.
 */
export function chanceAt(outcomes: PathOutcome[], share: number): number {
  const sorted = outcomes.filter((o) => o.share > 0)
    .sort((a, b) => a.playoffs - b.playoffs);
  const total = sorted.reduce((sum, o) => sum + o.share, 0);

  if (!sorted.length || total <= 0) {
    return 0;
  }

  let before = 0;
  const marks = sorted.map((o) => {
    const mid = (before + o.share / 2) / total;

    before += o.share;
    return { mid, value: o.playoffs };
  });

  if (share <= marks[0]!.mid) {
    return marks[0]!.value;
  }

  for (let i = 1; i < marks.length; i++) {
    const lo = marks[i - 1]!;
    const hi = marks[i]!;

    if (share <= hi.mid) {
      return lo.value + ((share - lo.mid) / (hi.mid - lo.mid)) * (hi.value - lo.value);
    }
  }

  return marks[marks.length - 1]!.value;
}

/** one team's place in the table the rest of the season starts from */
export interface SeedRow {
  owner: string;
  wins: number;
  ties: number;
  pf: number;
  pa?: number;
  allWins?: number;
  allLosses?: number;
  allTies?: number;
  medianWins?: number;
  versus?: Record<string, { won: number; games: number }>;
}


const PLAIN_RULES: SeedRules = {
  seedBy: "wins", ties: ["pf"], divisions: false,
};

/** a tie the table broke, in words, and every team that was level for it */
export interface TieSaid {
  line: string;
  teams: string[];
}

/** a game whose score is in, a's points then b's */
export interface ScoredGame {
  a: string;
  b: string;
  points: [number, number];
}

/**
 * The table with some more games counted: the week being played's games
 * that are over, or all of them as they stand. Each adds to the record,
 * the points both ways and the two teams' record against each other.
 */
export function withGames(table: SeedRow[], games: ScoredGame[]): SeedRow[] {
  if (!games.length) {
    return table;
  }

  const rows = new Map(table.map((t) => [t.owner, { ...t, versus: { ...t.versus } }]));

  for (const { a, b, points } of games) {
    const ra = rows.get(a);
    const rb = rows.get(b);

    if (!ra || !rb) {
      continue;
    }

    const share = points[0] > points[1] ? 1 : points[0] < points[1] ? 0 : 0.5;
    const add = (row: SeedRow, them: string, won: number, scored: number, against: number) => {
      row.wins += won === 1 ? 1 : 0;
      row.ties += won === 0.5 ? 1 : 0;
      row.pf += scored;
      row.pa = (row.pa ?? 0) + against;

      const had = row.versus![them] ?? { won: 0, games: 0 };

      row.versus![them] = { won: had.won + won, games: had.games + 1 };
    };

    add(ra, b, share, points[0], points[1]);
    add(rb, a, 1 - share, points[1], points[0]);
  }

  return table.map((t) => rows.get(t.owner)!);
}

/**
 * The table as it stands, ranked the league's way with its tiebreakers:
 * every team best first, and the teams that would make it if the season
 * ended now. A tie through every tiebreaker goes to whoever the table
 * lists first rather than to a coin, so the page says the same thing each
 * time it is drawn.
 */
export function standingsNow(input: {
  table: SeedRow[];
  playoffTeams: number;
  rules?: SeedRules;
  divisionOf?: Map<string, number>;
  /** each division's name, for saying how a tie in one was broken */
  divisionNames?: Map<number, string>;
}): { order: string[]; seeds: string[]; winners: string[]; ties: TieSaid[] } {
  const rules = input.rules ?? PLAIN_RULES;
  const owners = input.table.map((t) => t.owner);
  const n = owners.length;
  const at = new Map(owners.map((o, i) => [o, i]));
  const pairWon = new Float64Array(n * n);
  const pairGames = new Float64Array(n * n);

  input.table.forEach((t, i) => {
    for (const [them, record] of Object.entries(t.versus ?? {})) {
      const j = at.get(them);

      if (j !== undefined) {
        pairWon[i * n + j] = record.won;
        pairGames[i * n + j] = record.games;
      }
    }
  });

  const wins = input.table.map((t) => t.wins + t.ties / 2);
  const allWon = input.table.map((t) => (t.allWins ?? 0) + (t.allTies ?? 0) / 2);
  const allGames = input.table.map((t) =>
    (t.allWins ?? 0) + (t.allLosses ?? 0) + (t.allTies ?? 0));
  const pf = input.table.map((t) => t.pf);
  const primary = input.table.map((t, i) =>
    rules.seedBy === "wins" ? wins[i]!
      : rules.seedBy === "median" ? wins[i]! + (t.medianWins ?? 0)
      : rules.seedBy === "allplay" ? (allGames[i] ? allWon[i]! / allGames[i]! : 0)
      : pf[i]!);
  const placed = seedTable({
    primary, wins, pf, pa: input.table.map((t) => t.pa ?? 0), allWon, allGames,
    pairWon, pairGames, division: owners.map((o) => input.divisionOf?.get(o) ?? null),
  }, rules, input.playoffTeams, () => 0, true);
  const names = (list: number[]) => list.map((i) => owners[i]!);
  // the divisions' ties first, in division order, then the league's
  const notes = [...placed.notes ?? []].sort((a, b) =>
    (a.division === null ? 1 : 0) - (b.division === null ? 1 : 0) ||
    (a.division ?? 0) - (b.division ?? 0) || a.place - b.place);

  return {
    order: names(placed.order),
    seeds: names(placed.seeds),
    winners: names(placed.winners),
    ties: notes.map((note) => ({
      line: placeSays(
        note, (i) => owners[i]!, (id) => input.divisionNames?.get(id) ?? `division ${id}`),
      teams: names(note.level),
    })),
  };
}

/**
 * The rest of the regular season played out many times over.
 *
 * Each week still to come, each pairing draws both scores from the two
 * teams' strengths and the higher one wins. This week, where a game's
 * own odds are known from the lineups, the winner is drawn from those
 * instead. The table is then ranked the league's way: by record, record
 * with a game against each week's median, all-play or points for, with
 * its tiebreakers in order and a coin flip after them. Where division
 * winners get in, each division's best team does, and the best of the
 * rest fill the places left. Where the wild cards have tiebreakers of
 * their own, each division is ranked by the league's tiebreakers and the
 * wild cards and the winners' seeds by theirs, the NFL's way.
 *
 * With `byWeek`, each week is drawn from that week's strengths, so a bye
 * or a starter back from reserve lands in the week it happens. With
 * `bracket`, the teams that made it then play the playoffs a round a
 * week, division winners seeded first, the top seeds sitting out the
 * first round where the field is short of a full bracket. Those games
 * are drawn from a stream of their own, a fixed number a season, so two
 * versions of a league played out side by side still meet the same luck
 * in the playoffs.
 */
export function playoffOdds(input: {
  table: SeedRow[];
  /** the pairings of every week still to play, this one first */
  weeks: [string, string][][];
  strength: Map<string, Strength>;
  /** each week's strengths, lined up with `weeks`; `strength` where a week has none */
  byWeek?: Map<string, Strength>[];
  /** each playoff round's strengths, the first round first */
  bracket?: Map<string, Strength>[];
  /**
   * Whether the bracket is drawn again after each round, the best seed left
   * meeting the worst, rather than each winner going on along a fixed path.
   */
  reseed?: boolean;
  /**
   * Playoff games already played, by round, the first round 0. A game
   * that comes up between the same two teams in the same round is settled
   * as it went rather than drawn.
   */
  decided?: { round: number; winner: string; loser: string }[];
  playoffTeams: number;
  /** how the table is ranked; by record, then points for, without */
  rules?: SeedRules;
  /** each team's division, where division winners get in */
  divisionOf?: Map<string, number>;
  /** this week's games with their odds, owner a beating owner b */
  thisWeek?: { a: string; b: string; odds: number; projected: [number, number] }[];
  mine?: string;
  draws?: number;
  /**
   * Results somebody has picked, by pairKey, each naming the winner, or
   * TIE. A picked game is settled before anything is drawn for it, which
   * is how the page plays out a scenario.
   */
  forced?: Map<string, string>;
}): PlayoffRun {
  const draws = input.draws ?? 5000;
  const rules = input.rules ?? PLAIN_RULES;
  const owners = input.table.map((t) => t.owner);
  const n = owners.length;
  const at = new Map(owners.map((o, i) => [o, i]));
  const made = new Array<number>(n).fill(0);
  const firsts = new Array<number>(n).fill(0);
  const titles = new Array<number>(n).fill(0);
  const winsSum = new Array<number>(n).fill(0);
  const champions = new Array<number>(n).fill(0);
  const byes = new Array<number>(n).fill(0);
  const seconds = new Array<number>(n).fill(0);
  const thirds = new Array<number>(n).fill(0);
  // ties at the playoff line: got in on one, missed on one, by what and with whom
  const tieWon = new Array<number>(n).fill(0);
  const tieLost = new Array<number>(n).fill(0);
  const tieBy = owners.map(() => new Map<TieDecider, number>());
  const tieWith = owners.map(() => new Map<number, number>());
  const me = input.mine !== undefined ? at.get(input.mine) : undefined;
  let wonRuns = 0, wonMade = 0, lostRuns = 0, lostMade = 0;
  const next = seeded(n * 7919 + input.weeks.length * 104729 + draws);
  const thisWeek = input.thisWeek ?? [];
  const settled = new Set(thisWeek.flatMap((g) => [g.a, g.b]));

  // what the ranking needs kept beyond wins and points for
  const allTies = [...rules.ties, ...(rules.wildTies ?? [])];
  const uses = (tie: Tiebreak) => allTies.includes(tie);
  const needAll = rules.seedBy === "allplay" || uses("allplay");
  const needMedian = rules.seedBy === "median";
  const needPairs = uses("h2h") || uses("sweep") || uses("division");
  const needPa = uses("paMost") || uses("paFewest");
  const division = owners.map((o) => input.divisionOf?.get(o) ?? null);
  const divisionIds = rules.divisions
    ? [...new Set(division.filter((d): d is number => d !== null))]
    : [];
  const byDivision = divisionIds.length > 1;

  // your games from here through each week, and for each week and each
  // number of wins by then, how many seasons went that way and made it
  const playedBy: number[] = [];
  const tiedBy: number[] = [];
  let playedSoFar = 0;
  let tiedSoFar = 0;

  input.weeks.forEach((pairs, w) => {
    const mine = me === undefined ? undefined : pairs.find(([a, b]) =>
      (at.get(a) === me && at.has(b)) || (at.get(b) === me && at.has(a)));

    playedSoFar += Number(mine !== undefined);
    tiedSoFar += Number(mine !== undefined &&
      input.forced?.get(pairKey(w, mine[0], mine[1])) === TIE);
    playedBy.push(playedSoFar);
    tiedBy.push(tiedSoFar);
  });

  const ways = playedBy.map((count) => new Array<number>(count + 1).fill(0));
  const waysMade = playedBy.map((count) => new Array<number>(count + 1).fill(0));
  const trail = new Array<number>(input.weeks.length).fill(0);

  // every game to come worked out once, so a season played out is only
  // numbers: who plays whom, a picked winner, or this week's known odds
  const strengthAt = (w: number) => input.byWeek?.[w] ?? input.strength;
  const meanAt = input.weeks.map((_, w) => owners.map((o) => strengthAt(w).get(o)?.mean ?? 0));
  const sdAt = input.weeks.map((_, w) => owners.map((o) => strengthAt(w).get(o)?.sd ?? 0));

  // the playoffs: each round's strengths, and the bracket the seeds fill
  const rounds = input.bracket?.length ? playoffRounds(input.playoffTeams) : 0;
  const roundMean = Array.from({ length: rounds }, (_, r) => {
    const s = input.bracket![Math.min(r, input.bracket!.length - 1)]!;

    return owners.map((o) => s.get(o)?.mean ?? 0);
  });
  const roundSd = Array.from({ length: rounds }, (_, r) => {
    const s = input.bracket![Math.min(r, input.bracket!.length - 1)]!;

    return owners.map((o) => s.get(o)?.sd ?? 0);
  });
  const slots = rounds ? bracketSlots(2 ** rounds) : [];
  // the top seeds of a short field go straight to the second round
  const byeCount = rounds ? 2 ** rounds - Math.min(input.playoffTeams, n) : 0;
  const playoffDice = seeded(n * 31 + input.playoffTeams * 7 + draws);
  const seeds: number[] = [];
  const seedAt = owners.map(() => new Array<number>(Math.min(input.playoffTeams, n)).fill(0));
  const reached = owners.map(() => new Array<number>(rounds + 1).fill(0));
  // each round's games, by the two teams' places in the table, to how
  // often they met and how often the first of them won
  const met = Array.from({ length: rounds }, () => new Map<string, [number, number]>());
  // where each team sits in this season's seeding, for reseeding
  const seedOf = new Array<number>(n).fill(-1);
  // the playoff games already played, by round and pair, to the winner
  const gameKey = (round: number, a: number, b: number) =>
    round + ":" + Math.min(a, b) + "|" + Math.max(a, b);
  const settledGames = new Map<string, number>();

  for (const g of input.decided ?? []) {
    const w = at.get(g.winner);
    const l = at.get(g.loser);

    if (w !== undefined && l !== undefined) {
      settledGames.set(gameKey(g.round, w, l), w);
    }
  }
  const plan = input.weeks.map((pairs, w) => pairs.flatMap(([a, b]) => {
    const ia = at.get(a);
    const ib = at.get(b);

    if (ia === undefined || ib === undefined) {
      return [];
    }

    const picked = input.forced?.get(pairKey(w, a, b));
    const game = w === 0 && settled.has(a)
      ? thisWeek.find((g) => (g.a === a && g.b === b) || (g.a === b && g.b === a))
      : undefined;
    const known = game && {
      oddsA: game.a === a ? game.odds : 1 - game.odds,
      pa: game.a === a ? game.projected[0] : game.projected[1],
      pb: game.a === a ? game.projected[1] : game.projected[0],
    };

    return [{
      ia, ib, known,
      picked: picked === undefined ? null : picked === TIE ? 0.5 : picked === a ? 1 : 0,
      mine: me !== undefined && (ia === me || ib === me),
    }];
  }));

  // the table the season starts from, and the same kept for each season
  const startWins = input.table.map((t) => t.wins + t.ties / 2);
  const startPf = input.table.map((t) => t.pf);
  const startPa = input.table.map((t) => t.pa ?? 0);
  const startAllWon = input.table.map((t) => (t.allWins ?? 0) + (t.allTies ?? 0) / 2);
  const startAllGames = input.table.map((t) =>
    (t.allWins ?? 0) + (t.allLosses ?? 0) + (t.allTies ?? 0));
  const startMedian = input.table.map((t) => t.medianWins ?? 0);
  const startPairWon = new Float64Array(n * n);
  const startPairGames = new Float64Array(n * n);

  input.table.forEach((t, i) => {
    for (const [them, record] of Object.entries(t.versus ?? {})) {
      const j = at.get(them);

      if (j !== undefined) {
        startPairWon[i * n + j] = record.won;
        startPairGames[i * n + j] = record.games;
      }
    }
  });

  const wins = startWins.slice();
  const pf = startPf.slice();
  const pa = startPa.slice();
  const allWon = startAllWon.slice();
  const allGames = startAllGames.slice();
  const median = startMedian.slice();
  const pairWon = new Float64Array(n * n);
  const pairGames = new Float64Array(n * n);
  const score = new Float64Array(n).fill(NaN);
  const primary = new Float64Array(n);
  const inIt = new Uint8Array(n);
  const numbers: TableNumbers = { primary, wins, pf, pa, allWon, allGames, pairWon, pairGames, division };
  // the team that finishes top of the table this season
  let top = 0;

  for (let run = 0; run < draws; run++) {
    for (let i = 0; i < n; i++) {
      wins[i] = startWins[i]!;
      pf[i] = startPf[i]!;
      pa[i] = startPa[i]!;
      allWon[i] = startAllWon[i]!;
      allGames[i] = startAllGames[i]!;
      median[i] = startMedian[i]!;
    }

    if (needPairs) {
      pairWon.set(startPairWon);
      pairGames.set(startPairGames);
    }

    let iWon: boolean | null = null;
    let mineWon = 0;

    plan.forEach((games, w) => {
      for (const { ia, ib, known, picked, mine } of games) {
        let sa: number, sb: number, resultA: number;

        if (picked !== null) {
          // a picked game still scores toward points for: this week's
          // lineups where the game has them, and each side's usual otherwise
          resultA = picked;
          sa = known ? known.pa : meanAt[w]![ia]!;
          sb = known ? known.pb : meanAt[w]![ib]!;
        } else if (known) {
          resultA = next() < known.oddsA ? 1 : 0;
          sa = known.pa;
          sb = known.pb;
        } else {
          sa = meanAt[w]![ia]! + sdAt[w]![ia]! * normal(next);
          sb = meanAt[w]![ib]! + sdAt[w]![ib]! * normal(next);
          resultA = sa > sb ? 1 : 0;
        }

        wins[ia]! += resultA;
        wins[ib]! += 1 - resultA;
        pf[ia] = pf[ia]! + sa;
        pf[ib] = pf[ib]! + sb;

        if (needPa) {
          pa[ia] = pa[ia]! + sb;
          pa[ib] = pa[ib]! + sa;
        }

        if (needAll || needMedian) {
          score[ia] = sa;
          score[ib] = sb;
        }

        if (needPairs) {
          pairWon[ia * n + ib]! += resultA;
          pairWon[ib * n + ia]! += 1 - resultA;
          pairGames[ia * n + ib]! += 1;
          pairGames[ib * n + ia]! += 1;
        }

        // a tie is neither the win nor the loss your path counts
        if (mine && resultA !== 0.5) {
          const won = (ia === me) === (resultA === 1);

          mineWon += Number(won);

          if (w === 0) {
            iWon = won;
          }
        }
      }

      if (needAll || needMedian) {
        const playing: number[] = [];

        for (let i = 0; i < n; i++) {
          if (!Number.isNaN(score[i]!)) {
            playing.push(i);
          }
        }

        if (needAll) {
          for (const i of playing) {
            for (const j of playing) {
              if (i !== j) {
                allWon[i] = allWon[i]! + (score[i]! > score[j]! ? 1 : score[i] === score[j] ? 0.5 : 0);
                allGames[i] = allGames[i]! + 1;
              }
            }
          }
        }

        if (needMedian && playing.length) {
          const middle = medianOf(playing.map((i) => score[i]!));

          for (const i of playing) {
            median[i] = median[i]! + (score[i]! > middle ? 1 : score[i] === middle ? 0.5 : 0);
          }
        }

        score.fill(NaN);
      }

      trail[w] = mineWon;
    });

    for (let i = 0; i < n; i++) {
      primary[i] = rules.seedBy === "wins" ? wins[i]!
        : rules.seedBy === "median" ? wins[i]! + median[i]!
        : rules.seedBy === "allplay" ? (allGames[i] ? allWon[i]! / allGames[i]! : 0)
        : pf[i]!;
    }

    // who gets in, and in what order
    const placed = seedTable(numbers, rules, input.playoffTeams, next, true);

    for (const fate of tiesAtTheLine(placed, primary, division)) {
      (fate.won ? tieWon : tieLost)[fate.team]!++;
      tieWith[fate.team]!.set(fate.against, (tieWith[fate.team]!.get(fate.against) ?? 0) + 1);

      if (fate.by) {
        tieBy[fate.team]!.set(fate.by, (tieBy[fate.team]!.get(fate.by) ?? 0) + 1);
      }
    }

    inIt.fill(0);
    seeds.length = 0;

    for (const i of placed.seeds) {
      inIt[i] = 1;
      seeds.push(i);
    }

    placed.winners.forEach((i) => { titles[i]!++; });
    top = byDivision ? placed.seeds[0]! : placed.order[0]!;

    if (rounds) {
      for (let k = 0; k < byeCount && k < seeds.length; k++) {
        byes[seeds[k]!]!++;
      }

      seedOf.fill(-1);
      seeds.forEach((i, k) => {
        seedOf[i] = k;
        seedAt[i]![k]!++;
        reached[i]![0]!++;
      });

      // the bracket by seed, a seed nobody holds being a bye
      let alive = slots.map((s) => seeds[s - 1] ?? -1);
      let semiLosers: number[] = [];

      for (let r = 0; r < rounds; r++) {
        const on: number[] = [];
        const lost: number[] = [];

        // drawn again, the best seed left in the top slot and the worst
        // against it, laid out the way the first round was
        if (input.reseed && r > 0) {
          const left = alive.filter((i) => i >= 0).sort((x, y) => seedOf[x]! - seedOf[y]!);

          alive = bracketSlots(alive.length).map((s) => left[s - 1] ?? -1);
        }

        for (let k = 0; k < alive.length; k += 2) {
          const a = alive[k]!;
          const b = alive[k + 1]!;
          // both scores drawn every time, byes too, so the stream stays in step
          const da = normal(playoffDice);
          const db = normal(playoffDice);
          const sa = a < 0 ? 0 : roundMean[r]![a]! + roundSd[r]![a]! * da;
          const sb = b < 0 ? 0 : roundMean[r]![b]! + roundSd[r]![b]! * db;
          const played = a >= 0 && b >= 0 ? settledGames.get(gameKey(r, a, b)) : undefined;
          const winner = played ?? (b < 0 ? a : a < 0 ? b : sa >= sb ? a : b);

          on.push(winner);

          if (a >= 0 && b >= 0) {
            const [x, y] = a < b ? [a, b] : [b, a];
            const key = x + "|" + y;
            const seen = met[r]!.get(key) ?? [0, 0];

            met[r]!.set(key, [seen[0] + 1, seen[1] + Number(winner === x)]);
            lost.push(winner === a ? b : a);
          }
        }

        for (const i of on) {
          if (i >= 0) {
            reached[i]![r + 1]!++;
          }
        }

        if (r === rounds - 1 && on[0]! >= 0) {
          const loser = lost[0];

          if (loser !== undefined) {
            seconds[loser]!++;
          }
        }

        if (r === rounds - 2) {
          semiLosers = lost;
        }

        alive = on;
      }

      // the two semifinal losers play for third in the final week, drawn
      // every season so the stream stays in step whether or not they meet
      const da = normal(playoffDice);
      const db = normal(playoffDice);

      if (semiLosers.length === 2) {
        const [a, b] = semiLosers as [number, number];
        const last = rounds - 1;
        const sa = roundMean[last]![a]! + roundSd[last]![a]! * da;
        const sb = roundMean[last]![b]! + roundSd[last]![b]! * db;

        thirds[sa >= sb ? a : b]!++;
      }

      if (alive[0]! >= 0) {
        champions[alive[0]!]!++;
      }
    }

    for (let i = 0; i < n; i++) {
      made[i]! += inIt[i]!;
      winsSum[i]! += wins[i]!;
    }

    firsts[top]!++;

    if (me === undefined) {
      continue;
    }

    const mineIn = inIt[me] === 1;

    trail.forEach((won, w) => {
      ways[w]![won]! += 1;
      waysMade[w]![won]! += Number(mineIn);
    });

    if (iWon !== null) {
      if (iWon) {
        wonRuns++;
        wonMade += Number(mineIn);
      } else {
        lostRuns++;
        lostMade += Number(mineIn);
      }
    }
  }

  return {
    odds: owners.map((owner, i) => ({
      owner,
      playoffs: made[i]! / draws,
      first: firsts[i]! / draws,
      wins: winsSum[i]! / draws,
      ...(byDivision ? { division: titles[i]! / draws } : {}),
      ...(rounds ? { champion: champions[i]! / draws } : {}),
      ...(byeCount > 0 ? { bye: byes[i]! / draws } : {}),
      ...(rounds
        ? {
          seeds: seedAt[i]!.map((c) => c / draws),
          reach: reached[i]!.map((c) => c / draws),
          second: seconds[i]! / draws,
          ...(rounds >= 2 ? { third: thirds[i]! / draws } : {}),
        }
        : {}),
      ...(tieWon[i]! + tieLost[i]! > 0
        ? {
          ties: {
            won: tieWon[i]! / draws,
            lost: tieLost[i]! / draws,
            by: [...tieBy[i]!].sort((x, y) => y[1] - x[1])
              .map(([by, count]) => ({ by, share: count / (tieWon[i]! + tieLost[i]!) })),
            against: [...tieWith[i]!].sort((x, y) => y[1] - x[1])
              .map(([j, count]) => ({ owner: owners[j]!, share: count / (tieWon[i]! + tieLost[i]!) })),
          },
        }
        : {}),
    })),
    ifWin: wonRuns ? wonMade / wonRuns : null,
    ifLose: lostRuns ? lostMade / lostRuns : null,
    path: me === undefined ? [] : ways.map((counts, w) =>
      counts.flatMap((seasons, won): PathOutcome[] => seasons
        ? [{
          won,
          tied: tiedBy[w]!,
          played: playedBy[w]!,
          share: seasons / draws,
          playoffs: waysMade[w]![won]! / seasons,
        }]
        : [])),
    ...(rounds
      ? {
        games: met.map((games, round) => [...games]
          .map(([key, [count, xWins]]): BracketGame => {
            const [x, y] = key.split("|").map(Number) as [number, number];
            // the team usually seeded higher goes first
            const usual = (i: number) =>
              seedAt[i]!.reduce((sum, c, k) => sum + c * k, 0) /
              Math.max(1, seedAt[i]!.reduce((sum, c) => sum + c, 0));
            const xFirst = usual(x) <= usual(y);
            const wins = count ? xWins / count : 0;

            return {
              round,
              a: owners[xFirst ? x : y]!,
              b: owners[xFirst ? y : x]!,
              share: count / draws,
              aWins: xFirst ? wins : 1 - wins,
            };
          })
          .sort((x, y) => y.share - x.share)),
      }
      : {}),
  };
}

/** a set of picks as one string, the same however they were made */
export const picksSignature = (picks: Map<string, string>) =>
  [...picks].map(([key, winner]) => key + "=" + winner).sort().join(",");

export interface ScenarioPath {
  /** your chance today, before any pick has happened */
  now: number;
  /** after each week, the ways your season can stand then */
  cols: PathOutcome[][];
}

/**
 * Your chance as this tab would tell it each week if the season goes as
 * picked. A pick is not known until its week is played, so the path
 * starts from today's chance and moves when a picked game happens: up
 * for a win, down for a loss, and either way for a rival's result.
 *
 * Each week is played out with only the picks up to it settled, and the
 * weeks that share a set of settled picks share a run, so nothing picked
 * means one run for the whole path.
 */
export function scenarioPath(input: {
  forced: Map<string, string>;
  /** how many weeks the path runs */
  weeks: number;
  mine: string;
  /** the season played out with these picks */
  playOut: (picks: Map<string, string>) => PlayoffRun;
  /**
   * Runs already played, by picksSignature, which this adds to: a pick
   * leaves the weeks before it as they were, so they are not played again.
   */
  runs?: Map<string, PlayoffRun>;
}): ScenarioPath {
  const runs = input.runs ?? new Map<string, PlayoffRun>();
  const runFor = (picks: Map<string, string>) => {
    const key = picksSignature(picks);
    let run = runs.get(key);

    if (!run) {
      run = input.playOut(picks);
      runs.set(key, run);
    }

    return run;
  };
  const through = (week: number) =>
    new Map([...input.forced].filter(([key]) => weekOfPair(key) <= week));
  const today = runFor(through(-1));

  return {
    now: today.odds.find((o) => o.owner === input.mine)?.playoffs ?? 0,
    cols: Array.from({ length: input.weeks }, (_, w) => runFor(through(w)).path[w] ?? []),
  };
}
