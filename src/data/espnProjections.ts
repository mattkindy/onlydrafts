/**
 * ESPN's weekly projections, as a second published line beside Sleeper's.
 *
 * ESPN's fantasy read API serves a projected stat line for every player
 * and week of a season, past seasons included, with no login. It is the
 * line ESPN showed before kickoff, and like Sleeper's it is the last word
 * for a week already played: nothing here remembers what it said earlier
 * in the week.
 *
 * The file keeps the stat line and not ESPN's points, so one row can be
 * scored at any league's settings.
 *
 * Because the API only ever has its latest word, a row for a week still
 * to be played goes out of date as the week nears. A second small file
 * says when each week was last pulled and whether its games had started
 * by then, and the site build reads a week's rows only while they are
 * final or fresh.
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { parseCsv } from "./csv.js";
import {
  fantasyPoints,
  type ScoringRules,
  type StatLine,
} from "../scoring/fantasyPoints.js";

export const ESPN_WEEKLY_PATH = join(
  import.meta.dirname, "..", "..", "data", "curated", "espnWeekly.csv",
);

export const ESPN_FETCHED_PATH = join(
  import.meta.dirname, "..", "..", "data", "curated", "espnFetched.csv",
);

export interface EspnProjection {
  season: number;
  week: number;
  gsisId: string;
  position: string;
  targets: number;
  carries: number;
  line: StatLine;
}

/** ESPN's position ids for the four positions the weekly line covers */
const POSITION_OF: Record<number, string> = { 1: "QB", 2: "RB", 3: "WR", 4: "TE" };

/** ESPN's stat ids for what a league scores, and the two volume counts */
const STAT = {
  passYds: "3",
  passTd: "4",
  passTwo: "19",
  interceptions: "20",
  carries: "23",
  rushYds: "24",
  rushTd: "25",
  rushTwo: "26",
  recYds: "42",
  recTd: "43",
  recTwo: "44",
  receptions: "53",
  targets: "58",
  fumblesLost: "72",
} as const;

export interface EspnPlayerRow {
  player?: {
    id?: number;
    defaultPositionId?: number;
    stats?: {
      statSourceId?: number;
      statSplitTypeId?: number;
      seasonId?: number;
      scoringPeriodId?: number;
      stats?: Record<string, number>;
    }[];
  };
}

/**
 * One week's rows from the API, joined to gsis ids. A player ESPN has no
 * projected line for that week is left out, as is one the crosswalk has no
 * gsis id for.
 */
export function joinEspnProjections(
  rows: EspnPlayerRow[],
  season: number,
  week: number,
  gsisOfEspn: Map<string, string>,
): EspnProjection[] {
  const out: EspnProjection[] = [];

  for (const row of rows) {
    const player = row.player;
    const position = POSITION_OF[player?.defaultPositionId ?? -1];
    const gsisId = gsisOfEspn.get(String(player?.id ?? ""));
    // source 1 is a projection, split 1 is one scoring period
    const projected = player?.stats?.find((s) =>
      s.statSourceId === 1 && s.statSplitTypeId === 1 &&
      s.seasonId === season && s.scoringPeriodId === week);

    if (!position || !gsisId || !projected?.stats) {
      continue;
    }

    const of = (id: string) => projected.stats![id] ?? 0;

    out.push({
      season,
      week,
      gsisId,
      position,
      targets: of(STAT.targets),
      carries: of(STAT.carries),
      line: {
        passYds: of(STAT.passYds),
        passTd: of(STAT.passTd),
        interceptions: of(STAT.interceptions),
        rushYds: of(STAT.rushYds),
        rushTd: of(STAT.rushTd),
        receptions: of(STAT.receptions),
        recYds: of(STAT.recYds),
        recTd: of(STAT.recTd),
        fumblesLost: of(STAT.fumblesLost),
        twoPointConversions: of(STAT.passTwo) + of(STAT.rushTwo) + of(STAT.recTwo),
      },
    });
  }

  return out;
}

export function espnPointsUnder(projection: EspnProjection, rules: ScoringRules): number {
  return fantasyPoints(projection.line, rules);
}

const LINE_COLUMNS: (keyof StatLine)[] = [
  "passYds", "passTd", "interceptions", "rushYds", "rushTd",
  "receptions", "recYds", "recTd", "fumblesLost", "twoPointConversions",
];

const round = (n: number) => Math.round(n * 1000) / 1000;

export function espnProjectionsToCsv(rows: EspnProjection[]): string {
  const header = `season,week,gsisId,position,targets,carries,${LINE_COLUMNS.join(",")}`;
  const lines = [...rows]
    .sort((a, b) =>
      a.season - b.season || a.week - b.week || a.gsisId.localeCompare(b.gsisId))
    .map((r) =>
      `${r.season},${r.week},${r.gsisId},${r.position},${round(r.targets)},${round(r.carries)},` +
      LINE_COLUMNS.map((c) => round(r.line[c])).join(","));

  return [header, ...lines].join("\n") + "\n";
}

export const espnKey = (season: number, week: number, gsisId: string) =>
  `${season}|${week}|${gsisId}`;

export function parseEspnWeekly(text: string): Map<string, EspnProjection> {
  return new Map(parseCsv(text).map((row) => {
    const line = Object.fromEntries(
      LINE_COLUMNS.map((c) => [c, Number(row[c] ?? 0)])) as unknown as StatLine;
    const projection: EspnProjection = {
      season: Number(row["season"]),
      week: Number(row["week"]),
      gsisId: row["gsisId"] ?? "",
      position: row["position"] ?? "",
      targets: Number(row["targets"]),
      carries: Number(row["carries"]),
      line,
    };

    return [espnKey(projection.season, projection.week, projection.gsisId), projection];
  }));
}

export async function loadEspnWeekly(): Promise<Map<string, EspnProjection>> {
  return parseEspnWeekly(await readFile(ESPN_WEEKLY_PATH, "utf8"));
}

/** when a week's rows were last pulled */
export interface EspnFetch {
  season: number;
  week: number;
  /** the time of the pull, as an ISO string */
  fetched: string;
  /**
   * The week before the coming one, or earlier, when it was pulled, so
   * these rows are ESPN's last word on it and never go out of date.
   */
  final: boolean;
}

export const espnWeekKey = (season: number, week: number) => `${season}|${week}`;

export function parseEspnFetched(text: string): Map<string, EspnFetch> {
  return new Map(parseCsv(text).map((row) => {
    const fetch: EspnFetch = {
      season: Number(row["season"]),
      week: Number(row["week"]),
      fetched: row["fetched"] ?? "",
      final: row["final"] === "1",
    };

    return [espnWeekKey(fetch.season, fetch.week), fetch];
  }));
}

export function espnFetchedToCsv(rows: EspnFetch[]): string {
  const lines = [...rows]
    .sort((a, b) => a.season - b.season || a.week - b.week)
    .map((r) => `${r.season},${r.week},${r.fetched},${r.final ? 1 : 0}`);

  return ["season,week,fetched,final", ...lines].join("\n") + "\n";
}

/** an empty map where nothing has been pulled yet */
export async function loadEspnFetched(): Promise<Map<string, EspnFetch>> {
  try {
    return parseEspnFetched(await readFile(ESPN_FETCHED_PATH, "utf8"));
  } catch {
    return new Map();
  }
}

/**
 * How old ESPN's line for a week still to be played may be before the
 * build stops reading it. The refresh pulls it every few hours, so a day
 * is several misses in a row, and a line older than that has not heard
 * the week's injury news.
 */
export const ESPN_GOOD_FOR_HOURS = 24;

/**
 * Whether the build may read a week's rows at `now`: they are ESPN's last
 * word on a week already played, or they were pulled within the day.
 */
export function espnWeekUsable(fetch: EspnFetch | undefined, now: number): boolean {
  if (!fetch) {
    return false;
  }

  if (fetch.final) {
    return true;
  }

  const age = now - Date.parse(fetch.fetched);

  return Number.isFinite(age) && age <= ESPN_GOOD_FOR_HOURS * 3_600_000;
}
