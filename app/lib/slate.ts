/**
 * One week's projections, read into what the start/sit view works with.
 *
 * The build writes a file per week and lists them in the index. Reading
 * them is the only place that knows those file names and field names.
 *
 * Two numbers arrive for every player: ours, from the weekly model, and
 * Sleeper's. They mostly agree. Where they do not, the gap is worth
 * showing, because the pair bench says the wider gaps are the ones that
 * decide a matchup.
 */

import {
  listingFits, OUT_FOR_A_WHILE, outThisWeek, playChance, type Listed,
} from "./availability.ts";
import {
  DEFENCE_BRACKETS, extrasExpected, paysDefenceAsBuilt, STANDARD_DEFENCE,
} from "./defenceExtras.ts";
import { payFor, type Pays } from "./scoring.ts";
import { defenceWeeks } from "./spread.ts";
import { normalizeName } from "./store.ts";

export interface WeekRef {
  season: number;
  week: number;
  file: string;
  /**
   * A week after the newest one built, which has no file: the page prices
   * it off the board's line for each player's week instead.
   */
  ahead?: boolean;
}

export interface SlateRow {
  playerId: string;
  name: string;
  position: string;
  team: string;
  opponent: string;
  home: boolean;
  ours: number;
  sleeper: number | null;
  /**
   * ESPN's number for his week, where the build had one. A slate written
   * before 10 December 2026 has none, and nor does a player ESPN has no
   * line for.
   */
  espn?: number;
  blend: number;
  floor: number;
  ceiling: number;
  /**
   * His quartiles, where the build shipped them. An older slate has only
   * the floor, the middle and the ceiling, and then whoever draws his
   * week has to put the quartiles somewhere itself.
   */
  q1?: number;
  q3?: number;
  /** the receptions behind his points, so another scoring can move them */
  catches: number;
  questionable: boolean;
  /**
   * his club ruled him Out or Doubtful when the build ran, so his points
   * are zero and no lineup should start him
   */
  ruledOut: boolean;
  /** his team has no game this week, so the row is all zeros */
  bye?: boolean;
  /**
   * The weekly model had nothing on him, since he has not played this
   * season, so `ours` is the board's line for the week.
   */
  lineFrom?: "board";
  /** the word his club used, where it said anything */
  status?: string;
  gamesMissedRecent: number;
  absenceShare: number;
  /**
   * His chance of playing, where the injury report has marked him down.
   * A row nobody has said anything about leaves this off.
   */
  playChance?: number;
  /**
   * The figures the markdown took down, as they were before it, so a page
   * can ask what the week looks like if he does take the field. Only a
   * row marked down for a chance between none and certain carries it.
   */
  full?: FullWeek;
  /**
   * The forecast for his fixture, on the rows where it would move him:
   * wind 15 or more, under 40, or something falling. A mild afternoon
   * leaves this off, which is most of them.
   */
  weather?: WeatherNote;
  /**
   * What the weather already did to `ours`, as a multiplier. The build
   * applied it, so the app reads it rather than working it out again.
   */
  weatherLift?: number;
  /**
   * `ours` before the weather, told as a sum by the factor it came from:
   * `average`, the average player at his position, then what `form`,
   * `role`, `matchup`, `home`, `vegas`, `out`, `qbOut`, `team` and
   * `health` add, in the build's scoring. Only a row the weekly model
   * wrote carries it, and only a slate from 13 December 2026 on.
   */
  built?: Record<string, number>;
  /** his team's implied points, which the `vegas` factor read */
  teamTotal?: number;
  /**
   * What the build put back on the mix for what the published lines
   * underweight: `spread`, `wind`, `practice` and `questionable`, in
   * points, already inside `blend`. Only a slate from 13 December 2026 on.
   */
  adjust?: Record<string, number>;
  /** the points his side is favoured by, and the wind, that `adjust` read */
  spread?: number;
  wind?: number;
  /**
   * A defence's week as the parts it is paid for: how many sacks,
   * takeaways and scores we expect, and its chance of each
   * points-allowed bracket. The figures above are those parts paid under
   * the standard ladder; a league that pays a defence differently pays
   * these instead. An older slate leaves this off.
   */
  parts?: Record<string, number>;
  /**
   * What the league pays for each points-allowed bracket, set when the
   * slate is put in a league's scoring and that is not the standard
   * ladder, since a defence's live week is priced bracket by bracket.
   */
  allowedPays?: Record<string, number>;
}

/** what the sky is doing at his kickoff, where it is worth a word */
export interface WeatherNote {
  /** miles an hour */
  wind: number;
  /** fahrenheit */
  temp: number;
  wet: boolean;
  snow: boolean;
}

/**
 * The shares behind each row's blend, as the build wrote them. A slate
 * from before 11 December 2026 has none.
 */
export interface SlateMix {
  /** the three shares where ESPN has a number for him */
  ours: number;
  sleeper: number;
  espn: number;
  /** Sleeper's share where ESPN has none, the rest being ours */
  sleeperAlone: number;
  /** points taken off Sleeper's quarterback number before it is mixed */
  qbOff: number;
}

export interface Slate {
  season: number;
  week: number;
  generated: string;
  /** nobody has played a game yet, so these come from last season's rates */
  preseason: boolean;
  /** what a catch paid when the rows were scored */
  perCatch: number;
  /** how the blend was mixed, where the build said */
  mix?: SlateMix;
  rows: SlateRow[];
  /** laid out from the board for a week nobody has built, rather than read from a file */
  ahead?: boolean;
}

/** what the scheduled build scores, for a slate written before it said */
const BUILT_PER_CATCH = 0.5;

/** the file changes far more often than a browser expects */
const fresh = () => "?v=" + Math.floor(Date.now() / 60000);

/**
 * What the index lists. An older index kept bare week numbers, so one
 * of those is turned into the file it would have been written to rather
 * than dropping the week off the picker.
 */
export function weekRefs(
  listed: unknown, boardSeason: number,
): WeekRef[] {
  if (!Array.isArray(listed)) {
    return [];
  }

  const refs = listed.flatMap((entry): WeekRef[] => {
    if (typeof entry === "number") {
      return [{
        season: boardSeason,
        week: entry,
        file: `data/slate-${boardSeason}-${entry}.json`,
      }];
    }

    if (entry && typeof entry === "object" && "week" in entry) {
      const row = entry as Partial<WeekRef>;
      const season = row.season ?? boardSeason;
      const week = Number(row.week);

      return [{
        season,
        week,
        file: row.file ?? `data/slate-${season}-${week}.json`,
      }];
    }

    return [];
  });

  return refs.sort((a, b) => a.season - b.season || a.week - b.week);
}

/**
 * A row as the file has it. The build calls the middle number `average`
 * and its list `players`, the view asks for `blend` and `rows`, and
 * both spellings are taken so a week built either way still draws.
 */
interface FileRow {
  playerId?: string;
  key?: string;
  name: string;
  position: string;
  team: string;
  opponent: string;
  home?: boolean;
  ours: number;
  sleeper?: number | null;
  espn?: number | null;
  blend?: number;
  average?: number;
  floor: number;
  ceiling: number;
  q1?: number;
  q3?: number;
  catches?: number;
  questionable?: boolean;
  ruledOut?: boolean;
  status?: string;
  gamesMissedRecent?: number;
  gamesMissed?: number;
  absenceShare?: number;
  weather?: WeatherNote;
  weatherLift?: number;
  lineFrom?: string;
  parts?: Record<string, number>;
  built?: Record<string, number>;
  teamTotal?: number;
  adjust?: Record<string, number>;
  spread?: number;
  wind?: number;
}

interface FileSlate {
  season: number;
  week: number;
  generated?: string;
  preseason?: boolean;
  perCatch?: number;
  mix?: Partial<SlateMix>;
  rows?: FileRow[];
  players?: FileRow[];
}

/** the build's word on the mix, or nothing where any share is missing */
function readMix(said: Partial<SlateMix> | undefined): SlateMix | undefined {
  const { ours, sleeper, espn, sleeperAlone, qbOff } = said ?? {};
  const all = [ours, sleeper, espn, sleeperAlone, qbOff];

  if (!all.every((n) => typeof n === "number" && Number.isFinite(n))) {
    return undefined;
  }

  return {
    ours: ours!, sleeper: sleeper!, espn: espn!, sleeperAlone: sleeperAlone!, qbOff: qbOff!,
  };
}

function readRow(row: FileRow): SlateRow {
  // the fixture arrives as "v NO" or "@ BAL" when no `home` comes with it
  const away = row.opponent.startsWith("@");

  return {
    playerId: row.playerId ?? row.key ?? normalizeName(row.name),
    name: row.name,
    position: row.position,
    team: row.team,
    opponent: row.opponent.replace(/^[v@]\s*/, ""),
    home: row.home ?? !away,
    ours: row.ours,
    sleeper: row.sleeper ?? null,
    ...(typeof row.espn === "number" ? { espn: row.espn } : {}),
    blend: row.blend ?? row.average ?? row.ours,
    floor: row.floor,
    ceiling: row.ceiling,
    q1: row.q1,
    q3: row.q3,
    catches: row.catches ?? 0,
    questionable: Boolean(row.questionable),
    ruledOut: Boolean(row.ruledOut),
    status: row.status || undefined,
    gamesMissedRecent: row.gamesMissedRecent ?? row.gamesMissed ?? 0,
    absenceShare: row.absenceShare ?? 0,
    weather: row.weather,
    weatherLift: row.weatherLift,
    ...(row.lineFrom === "board" ? { lineFrom: "board" as const } : {}),
    ...(row.parts ? { parts: row.parts } : {}),
    ...(readBuilt(row.built) ? { built: readBuilt(row.built)! } : {}),
    ...(typeof row.teamTotal === "number" ? { teamTotal: row.teamTotal } : {}),
    ...(readBuilt(row.adjust) ? { adjust: readBuilt(row.adjust)! } : {}),
    ...(typeof row.spread === "number" ? { spread: row.spread } : {}),
    ...(typeof row.wind === "number" ? { wind: row.wind } : {}),
  };
}

/** the factors behind our number, keeping only the ones that are numbers */
function readBuilt(said: unknown): Record<string, number> | undefined {
  if (!said || typeof said !== "object") {
    return undefined;
  }

  const kept = Object.entries(said)
    .filter((entry): entry is [string, number] =>
      typeof entry[1] === "number" && Number.isFinite(entry[1]));

  return kept.length ? Object.fromEntries(kept) : undefined;
}

export function readSlate(said: FileSlate): Slate {
  return {
    season: said.season,
    week: said.week,
    generated: said.generated ?? "",
    preseason: said.preseason ?? false,
    perCatch: said.perCatch ?? BUILT_PER_CATCH,
    ...(readMix(said.mix) ? { mix: readMix(said.mix)! } : {}),
    rows: (said.rows ?? said.players ?? []).map(readRow),
  };
}

/**
 * A points figure moved to what a catch pays here, by the difference
 * times the catches behind it.
 *
 * A band moves in proportion to the average it is drawn around. A floor week
 * has fewer catches in it than an average one and a ceiling week more,
 * so moving every band by the same points would open the band up in a
 * league paying less for a catch and squeeze it in one paying more.
 */
export function movedForCatches(
  points: number, average: number, catches: number, shift: number,
): number {
  const share = average > 0 ? points / average : 1;

  return Number((points + shift * catches * share).toFixed(1));
}

/**
 * What this league pays a catch over what the board was scored at. A
 * page with no league connected, or a board that did not say, leaves the
 * board's numbers where they are.
 */
export function catchShiftOf(
  pays: Record<string, number>, boardPerCatch: number | undefined,
): number {
  if (pays["rec"] === undefined || boardPerCatch === undefined) {
    return 0;
  }

  return pays["rec"] - boardPerCatch;
}

/**
 * The slate in a league's scoring. The rows were scored once, at the
 * build: a player moves by what this league pays a catch, and a defence
 * is paid again from its parts. A league paying what the build paid gets
 * the rows back untouched.
 */
export function slateUnder(slate: Slate, pays: Pays): Slate {
  return defencesUnder(catchesUnder(slate, pays["rec"] ?? 0), pays);
}

/**
 * The slate at a league's price for a catch. The three usual formats
 * differ only in that, so his average moves by the difference times his
 * catches.
 */
function catchesUnder(slate: Slate, perCatch: number): Slate {
  const shift = perCatch - slate.perCatch;

  if (shift === 0) {
    return slate;
  }

  // a Sleeper zero means he is not expected to play, so it stays zero
  const moved = (row: SlateRow, points: number | null | undefined) => {
    if (points === null || points === undefined || points === 0) {
      return points;
    }

    return movedForCatches(points, row.blend, row.catches, shift);
  };

  return {
    ...slate,
    perCatch,
    rows: slate.rows.map((row) => ({
      ...row,
      ours: moved(row, row.ours)!,
      sleeper: moved(row, row.sleeper) ?? null,
      ...(row.espn === undefined ? {} : { espn: moved(row, row.espn)! }),
      blend: moved(row, row.blend)!,
      floor: moved(row, row.floor)!,
      ceiling: moved(row, row.ceiling)!,
      q1: moved(row, row.q1) ?? undefined,
      q3: moved(row, row.q3) ?? undefined,
      // our number's factors are a sum of it, so they move with it
      ...(row.built && row.ours > 0
        ? {
          built: Object.fromEntries(Object.entries(row.built).map(([k, v]) =>
            [k, Number((v * moved(row, row.ours)! / row.ours).toFixed(2))])),
        }
        : {}),
      // a correction is a share of the line like the rest, so it moves with it
      ...(row.adjust && row.blend > 0
        ? {
          adjust: Object.fromEntries(Object.entries(row.adjust).map(([k, v]) =>
            [k, Number((v * (1 + shift * row.catches / row.blend)).toFixed(2))])),
        }
        : {}),
    })),
  };
}

/**
 * The defences in a league's scoring. The build paid each defence's
 * parts under the standard ladder; a league that pays a defence
 * differently, or for more (return yards, fourth-down stops), gets them
 * paid its own way, with its week drawn again so the range moves too.
 */
function defencesUnder(slate: Slate, pays: Pays): Slate {
  if (paysDefenceAsBuilt(pays) || !slate.rows.some((row) => row.parts)) {
    return slate;
  }

  return {
    ...slate,
    rows: slate.rows.map((row) =>
      row.parts && row.blend > 0 ? defenceUnder(row, row.parts, pays) : row),
  };
}

const tenths = (n: number) => Number(n.toFixed(1));

function defenceUnder(
  row: SlateRow, parts: Record<string, number>, pays: Pays,
): SlateRow {
  const built = payFor(parts, STANDARD_DEFENCE);
  const moved = payFor(parts, pays) + extrasExpected(parts, pays) - built;
  // the build drew its weeks off the parts and centred them on the blend,
  // which is Sleeper's number in the first weeks, so the same gap carries
  const centre = row.blend - built;
  const weeks = defenceWeeks(parts, pays, row.playerId).sort((a, b) => a - b);
  const at = (q: number) =>
    tenths(weeks[Math.min(weeks.length - 1, Math.floor(q * weeks.length))]! + centre);

  return {
    ...row,
    allowedPays: Object.fromEntries(DEFENCE_BRACKETS.map(
      (bracket) => [bracket, pays[bracket] ?? STANDARD_DEFENCE[bracket]!])),
    ours: tenths(row.ours + moved),
    // a Sleeper zero means he is not expected to play, so it stays zero
    sleeper: row.sleeper ? tenths(row.sleeper + moved) : row.sleeper,
    blend: tenths(row.blend + moved),
    floor: at(0.1),
    q1: at(0.25),
    q3: at(0.75),
    ceiling: at(0.9),
  };
}

/** every points figure on a row, for a player who is not going to play */
const NOTHING = {
  ours: 0, sleeper: 0, blend: 0, floor: 0, q1: 0, q3: 0, ceiling: 0,
};

/** a row with every figure at zero, ESPN's too where the row has one */
const zeroed = (row: SlateRow): SlateRow => ({
  ...row, ...NOTHING, ...(row.espn === undefined ? {} : { espn: 0 }),
});

/**
 * Where a chance of playing stops taking the bottom off his week.
 *
 * The bands are percentiles, so a player with a 60% chance to play has a
 * 40% chance of nothing and both his 10th and his 25th are zero. Above
 * 75% the 25th is back inside his played week, and above 90% so is the
 * 10th. The top two bands are what he does when he plays and never move.
 */
const FLOOR_SURVIVES_AT = 0.9;
const Q1_SURVIVES_AT = 0.75;

/** the figures a chance of playing marks down */
export type FullWeek = Pick<
  SlateRow, "ours" | "sleeper" | "espn" | "blend" | "floor" | "q1"
>;

/** his row marked down for the chance he does not take the field at all */
function scaledBy(row: SlateRow, chance: number): SlateRow {
  const at = (points: number) => Number((points * chance).toFixed(1));

  return {
    ...row,
    ours: at(row.ours),
    sleeper: row.sleeper === null ? null : at(row.sleeper),
    ...(row.espn === undefined ? {} : { espn: at(row.espn) }),
    blend: at(row.blend),
    floor: chance >= FLOOR_SURVIVES_AT ? row.floor : 0,
    q1: chance >= Q1_SURVIVES_AT ? row.q1 : 0,
    playChance: chance,
    full: {
      ours: row.ours, sleeper: row.sleeper, blend: row.blend,
      floor: row.floor, q1: row.q1,
      ...(row.espn === undefined ? {} : { espn: row.espn }),
    },
  };
}

/**
 * His row as though he is cleared to play: the figures from before the
 * markdown, at a certain chance. A row nobody marked down comes back as
 * it is, since he was already priced to play.
 */
export function asIfHePlays(row: SlateRow): SlateRow {
  if (!row.full) {
    return row;
  }

  const { full: _, ...rest } = row;

  return { ...rest, ...row.full, playChance: 1 };
}

/** his row as though he is ruled out */
export function asIfHeSits(row: SlateRow): SlateRow {
  const { full: _, ...rest } = row;

  return { ...zeroed(rest), playChance: 0 };
}

/**
 * The week's rows priced for what the injury report says. A player ruled
 * out reads zero on every figure, and a doubtful or questionable one is
 * marked down by the share of players like him who went on to play.
 *
 * A row of zeros draws a flat zero week instead of his usual ladder.
 * What he put up before he limped off is counted separately from the
 * draws, so a player hurt at halftime keeps his half.
 *
 * A player the week has no row for has none to zero. Left alone he
 * would fall through to his season game or the position's stock week,
 * so a row of zeros is written for him instead.
 */
export function withOutPlayersZeroed(
  rows: Map<string, SlateRow>, listed: Map<string, Listed>,
): Map<string, SlateRow> {
  const sat: [string, SlateRow][] = [];

  for (const [key, his] of listed) {
    const chance = playChance(his.status);

    if (chance === 1) {
      continue;
    }

    const row = rows.get(key);

    if (row) {
      if (listingFits(his, row.position)) {
        sat.push([
          key, chance === 0 ? zeroed(row) : scaledBy(row, chance),
        ]);
      }

      continue;
    }

    if (!outThisWeek(his.status) || !his.position) {
      continue;
    }

    sat.push([key, {
      playerId: key,
      name: his.name,
      position: his.position,
      team: his.team ?? "",
      opponent: "",
      home: true,
      ...NOTHING,
      catches: 0,
      questionable: false,
      ruledOut: true,
      status: his.status,
      gamesMissedRecent: 0,
      absenceShare: 0,
      playChance: 0,
    }]);
  }

  // The build wrote down who the injury report listed the day it ran, which
  // is a week old by Sunday, so it speaks only for a player the connected
  // league has said nothing about.
  for (const [key, row] of rows) {
    if (listed.has(key)) {
      continue;
    }

    if (row.ruledOut) {
      sat.push([key, { ...zeroed(row), playChance: 0 }]);
      continue;
    }

    if (row.questionable) {
      sat.push([key, scaledBy(row, playChance("Questionable"))]);
    }
  }

  // the same map comes back when nobody is marked down, since callers key
  // work off the map itself and a fresh copy each render would throw that away
  if (!sat.length) {
    return rows;
  }

  return new Map([...rows, ...sat]);
}

/** a player the week may have no row for, and the club he plays for */
export interface OnTheBooks {
  key: string;
  name: string;
  position?: string | undefined;
  team?: string | undefined;
}

/**
 * Whether a team plays in a week, off the board's schedule. Null where
 * the schedule does not know the team or the week, so nobody is zeroed
 * on a guess.
 */
export function hasGameIn(
  schedule: Record<string, (string | null)[]> | null | undefined,
  team: string,
  week: number | undefined,
): boolean | null {
  const weeks = schedule?.[team.toUpperCase()];

  if (!weeks || week === undefined || week < 1 || week > weeks.length) {
    return null;
  }

  return weeks[week - 1] !== null;
}

/**
 * Every player the board knows, then every rostered player in the league
 * with the team his provider gives him, which is more current than the
 * board's after a trade.
 */
export function onTheBooks(
  board: { key: string; name: string; position: string; team?: string | null }[],
  rosters: { key: string; name: string; pos?: string; team?: string }[][],
): OnTheBooks[] {
  return [
    ...board.map((p) => ({
      key: p.key, name: p.name, position: p.position, team: p.team ?? undefined,
    })),
    ...rosters.flat().map((p) => ({
      key: p.key, name: p.name, position: p.pos, team: p.team,
    })),
  ];
}

/**
 * The week's rows with a row of zeros for every player whose team has no
 * game this week.
 *
 * The slate leaves a player on bye out, and a player with no row falls
 * through to his season game, so a starter on bye would project a full
 * week. `hasGame` returns null for a team the schedule does not know,
 * which leaves that player alone. A later entry for the same key wins,
 * so a roster's current team can overrule the board's.
 */
export function withByesZeroed(
  rows: Map<string, SlateRow>,
  players: Iterable<OnTheBooks>,
  hasGame: (team: string) => boolean | null,
): Map<string, SlateRow> {
  const latest = new Map<string, OnTheBooks>();

  for (const player of players) {
    const had = latest.get(player.key);

    latest.set(player.key, {
      ...player,
      position: player.position || had?.position,
      team: player.team || had?.team,
    });
  }

  const sat: [string, SlateRow][] = [];

  for (const [key, his] of latest) {
    if (rows.has(key) || !his.position || !his.team) {
      continue;
    }

    if (hasGame(his.team) !== false) {
      continue;
    }

    sat.push([key, {
      playerId: key,
      name: his.name,
      position: his.position,
      team: his.team,
      opponent: "",
      home: true,
      ...NOTHING,
      catches: 0,
      questionable: false,
      ruledOut: false,
      bye: true,
      gamesMissedRecent: 0,
      absenceShare: 0,
    }]);
  }

  if (!sat.length) {
    return rows;
  }

  return new Map([...rows, ...sat]);
}

/**
 * A week's rows under the key a lineup uses for a player, with a zero for
 * anybody on bye that week. With the injury report's list, a player it
 * says is not playing is zeroed as well.
 */
export function weekRowsOf(
  slate: Slate | null,
  books: Iterable<OnTheBooks>,
  schedule: Record<string, (string | null)[]> | null | undefined,
  listed?: Map<string, Listed>,
): Map<string, SlateRow> {
  const rows = new Map(
    (slate?.rows ?? []).map((r) => [normalizeName(r.name), r]));

  return withByesZeroed(
    listed ? withOutPlayersZeroed(rows, listed) : rows,
    books,
    (team) => hasGameIn(schedule, team, slate?.week),
  );
}

/**
 * The word on what is wrong with him: the league's own, and failing that
 * the one the build wrote down. The league's player file can sit a day
 * behind a designation that landed on Friday or Saturday.
 */
export function hurtWord(
  his: Listed | undefined, row: SlateRow | undefined,
): { status: string; part?: string } | undefined {
  if (his) {
    return his;
  }

  return row?.ruledOut ? { status: row.status ?? "Out" } : undefined;
}

/**
 * Who the build found on a list, by the key a lineup uses, for when the
 * injury report cannot be read in the browser. The build reads Sleeper's
 * statuses too, so this is the same word, only older. A word that costs a
 * week or less is left out: by the time this is all there is, that week
 * may be over.
 */
export function listedOnSlate(slate: Slate): Map<string, Listed> {
  const listed = new Map<string, Listed>();

  for (const row of slate.rows) {
    if (row.status && OUT_FOR_A_WHILE.has(row.status)) {
      listed.set(row.playerId, {
        name: row.name,
        status: row.status,
        position: row.position,
        team: row.team,
      });
    }
  }

  return listed;
}

export async function loadSlate(file: string): Promise<Slate> {
  const answered = await fetch(file + fresh());
  const said = await answered.json() as FileSlate;
  const slate = readSlate(said);

  // the build writes no time of its own into the file, and the page
  // wants to say how fresh the week is, so the server's word on when the
  // file last changed stands in for it
  if (!slate.generated) {
    const changed = answered.headers?.get?.("last-modified");

    if (changed && Number.isFinite(Date.parse(changed))) {
      return { ...slate, generated: new Date(changed).toISOString() };
    }
  }

  return slate;
}

/**
 * How far apart the two projections are before the gap is worth
 * pointing at. Under three points either number sets the same lineup.
 */
export const SPLIT_AT = 3;

/** how often Sleeper has the better of it when they are that far apart */
export const SLEEPER_WINS_SPLITS = 55;

/**
 * A Sleeper zero is Sleeper saying he is a backup or he is out, not a
 * projection that disagrees with ours, so it is not a split.
 */
export const splitBy = (row: SlateRow) =>
  row.sleeper === null || row.sleeper === 0 ? 0 : row.ours - row.sleeper;

export const isSplit = (row: SlateRow) =>
  Math.abs(splitBy(row)) >= SPLIT_AT;

/** said in full on hover, since the row itself has space for a chip */
export function splitNote(row: SlateRow): string {
  const by = splitBy(row);
  const side = by > 0
    ? `we have him ${by.toFixed(1)} points above Sleeper`
    : `Sleeper has him ${(-by).toFixed(1)} points above us`;

  return `${side}. When the two differ by ${SPLIT_AT} points or more, ` +
    `Sleeper is right about ${SLEEPER_WINS_SPLITS}% of the time.`;
}

/** a fifth of a side's usual work missing is where the bench saw a jump */
export const STARTER_OUT_AT = 0.2;

export interface Verdict {
  gap: number;
  /** the player to start, or null when it is a coin flip */
  start: SlateRow | null;
  says: string;
}

/**
 * Which of two players to start, and how often that answer has been right.
 *
 * The three bands come from the pair bench: under two points every
 * method landed on about 54%, two to five on 66%, and five or more on
 * 83%. A gap of half a point is not a recommendation, so it is not
 * dressed up as one.
 */
export function verdict(a: SlateRow, b: SlateRow): Verdict {
  const gap = Math.abs(a.blend - b.blend);
  const ahead = a.blend >= b.blend ? a : b;
  const behind = ahead === a ? b : a;
  const outscores = (share: number) =>
    `${ahead.name} is projected to outscore ${behind.name} in ${share}% of weeks.`;

  if (gap < 2) {
    return { gap, start: null, says: `coin flip. ${outscores(54)}` };
  }

  if (gap < 5) {
    return { gap, start: ahead, says: `lean ${ahead.name}. ${outscores(66)}` };
  }

  return { gap, start: ahead, says: `start ${ahead.name}. ${outscores(83)}` };
}

/**
 * The players on your team, by the board's key. A provider's key already
 * allows for the board spelling a name another way, and the name does not.
 */
export const rosterKeys = (players: { name: string; key?: string }[]) =>
  new Set(players.map((m) => m.key ?? normalizeName(m.name)));

export const onRoster = (roster: Set<string> | null, row: SlateRow) =>
  Boolean(roster && roster.has(normalizeName(row.name)));
