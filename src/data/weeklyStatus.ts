/**
 * What a lineup setter knows on Sunday morning that the box scores do
 * not say: who his club ruled out this week, who is questionable, and
 * where the club listed him on its depth chart.
 *
 * A player ruled Out or Doubtful is treated as not playing, the same call
 * the played world makes when it builds a week. Questionable players stay,
 * because most of them play. For the week the refresh is building, a
 * player his club has not yet given a final status gets Sleeper's.
 *
 * The depth chart release changed shape in 2025: dated snapshots with
 * no week column, so those seasons use the last chart published before
 * the opener for every week. DEPTH_DATED=1 reads the last snapshot before
 * each game instead; depthWeekEval.ts found it orders expected touches
 * better where a teammate is out and leaves the points where they were,
 * so it is off. Nothing before 2022 has a file, which is
 * why callers get a flag saying whether the season is covered.
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseCsv } from "./csv.js";
import { loadDepthChart } from "./depthCharts.js";
import {
  loadSleeperStatus, loadWeekStatus, readReportStatus,
} from "./injuries.js";
import { loadGames, RAW_DIR, type GameRow } from "./nflverse.js";

export interface WeekStatus {
  /** ruled Out or Doubtful, so he is not expected to play */
  out: boolean;
  /**
   * The word his club used, so a lineup can show it rather than only
   * knowing that something is wrong with him.
   */
  report: string;
  questionable: boolean;
  /** limited in practice, or did not practice at all */
  limitedPractice: boolean;
  team: string;
  position: string;
}

function statusKey(playerId: string, week: number): string {
  return `${playerId}|${week}`;
}

/** every listed player, week by week, keyed by player and week */
export async function loadWeeklyInjuryStatus(
  season: number,
): Promise<Map<string, WeekStatus>> {
  const text = await readFile(
    join(RAW_DIR, `injuries_${season}.csv`),
    "utf8",
  ).catch(() => "");
  const byWeek = new Map<string, WeekStatus>();

  if (!text) {
    return byWeek;
  }

  for (const row of parseCsv(text)) {
    const playerId = row["gsis_id"] ?? "";
    const week = Number(row["week"]);

    if (row["game_type"] !== "REG" || !playerId || !Number.isFinite(week)) {
      continue;
    }

    const report = row["report_status"] ?? "";
    const practice = (row["practice_status"] ?? "").toLowerCase();

    byWeek.set(statusKey(playerId, week), {
      ...readReportStatus(report),
      report,
      limitedPractice:
        practice.includes("limited") || practice.includes("did not"),
      team: row["team"] ?? "",
      position: row["position"] ?? "",
    });
  }

  return byWeek;
}

export interface WeeklyDepth {
  /** false when the season has no depth chart file to read */
  covered: boolean;
  /** where he was listed at his own position, one for the starter */
  rankFor(playerId: string, week: number): number | undefined;
}

const SKILL_POSITIONS = ["QB", "RB", "WR", "TE"];

function emptyDepth(): WeeklyDepth {
  return { covered: false, rankFor: () => undefined };
}

/**
 * A player can be listed at more than one spot, on returns as well as on
 * offence, so his highest standing wins.
 */
function keepBest(ranks: Map<string, number>, key: string, rank: number): void {
  const already = ranks.get(key);

  if (already !== undefined && already <= rank) {
    return;
  }

  ranks.set(key, rank);
}

/**
 * From 2025 the release is dated snapshots with no week column. A week
 * takes, for each side, the last snapshot taken on a day before its game,
 * so a player who moved up on Wednesday stands where he moved to and
 * nothing from game day itself is read. A snapshot's date is UTC and a
 * game's is the east coast's, so the cut can only fall early.
 */
export function datedDepthRanks(rows: Record<string, string>[], games: GameRow[]): WeeklyDepth {
  // day, then side, then player: his best standing at his own position
  const charts = new Map<string, Map<string, Map<string, number>>>();

  for (const row of rows) {
    const playerId = row["gsis_id"] ?? "";
    const rank = Number(row["pos_rank"]);

    if (!playerId.startsWith("00-") || !SKILL_POSITIONS.includes(row["pos_abb"] ?? "") ||
      !Number.isFinite(rank)) {
      continue;
    }

    const day = (row["dt"] ?? "").slice(0, 10);
    const team = row["team"] ?? "";
    const sides = charts.get(day) ?? new Map<string, Map<string, number>>();
    const side = sides.get(team) ?? new Map<string, number>();

    keepBest(side, playerId, rank);
    sides.set(team, side);
    charts.set(day, sides);
  }

  const days = [...charts.keys()].sort();
  const ranks = new Map<string, number>();

  for (const game of games) {
    if (!game.gameday) {
      continue;
    }

    for (const team of [game.homeTeamId, game.awayTeamId]) {
      let day: string | undefined;

      for (let i = days.length - 1; i >= 0 && day === undefined; i--) {
        if (days[i]! < game.gameday && charts.get(days[i]!)!.has(team)) {
          day = days[i];
        }
      }

      for (const [playerId, rank] of day ? charts.get(day)!.get(team)! : []) {
        keepBest(ranks, statusKey(playerId, game.week), rank);
      }
    }
  }

  return {
    covered: true,
    rankFor: (playerId, week) => ranks.get(statusKey(playerId, week)),
  };
}

async function loadWeeklyDepthRanks(
  season: number,
): Promise<WeeklyDepth> {
  const text = await readFile(
    join(RAW_DIR, `depth_charts_${season}.csv`),
    "utf8",
  ).catch(() => "");

  if (!text) {
    return emptyDepth();
  }

  const rows = parseCsv(text);

  if (rows.length === 0) {
    return emptyDepth();
  }

  if (rows[0]!["pos_rank"] !== undefined) {
    if (!process.env["DEPTH_DATED"]) {
      const preseason = await loadDepthChart(season);
      return {
        covered: true,
        rankFor: (playerId) => preseason.get(playerId)?.rank,
      };
    }

    return datedDepthRanks(rows, (await loadGames()).filter((g) => g.season === season));
  }

  const ranks = new Map<string, number>();

  for (const row of rows) {
    const playerId = row["gsis_id"] ?? "";
    const position = row["position"] ?? "";
    const rank = Number(row["depth_team"]);
    const week = Number(row["week"]);

    if (row["game_type"] !== "REG" || !playerId.startsWith("00-")) {
      continue;
    }

    if (!SKILL_POSITIONS.includes(position) || row["depth_position"] !== position) {
      continue;
    }

    if (!Number.isFinite(rank) || !Number.isFinite(week)) {
      continue;
    }

    keepBest(ranks, statusKey(playerId, week), rank);
  }

  return {
    covered: true,
    rankFor: (playerId, week) => ranks.get(statusKey(playerId, week)),
  };
}

export interface WeeklyAvailability {
  status: Map<string, WeekStatus>;
  depth: WeeklyDepth;
}

/**
 * Lays Sleeper's status over the report for the week the snapshot was
 * taken for, wherever the club has not filed a final status. His practice
 * participation, if the club has filed any, is kept.
 */
async function withSleeperStatus(
  season: number, status: Map<string, WeekStatus>,
): Promise<Map<string, WeekStatus>> {
  const weeks = new Set((await loadSleeperStatus())
    .filter((row) => row.season === season)
    .map((row) => row.week));

  for (const week of weeks) {
    for (const [playerId, call] of await loadWeekStatus(season, week)) {
      if (call.source !== "sleeper") {
        continue;
      }

      const key = statusKey(playerId, week);
      const filed = status.get(key);

      status.set(key, {
        limitedPractice: filed?.limitedPractice ?? false,
        team: filed?.team ?? "",
        position: filed?.position ?? "",
        out: call.out,
        questionable: call.questionable,
        report: call.report,
      });
    }
  }

  return status;
}

/**
 * Every listed player, week by week, with Sleeper's status laid over the
 * report: the same word the weekly model reads, so a player Sleeper has
 * on reserve is out on every row of the slate and not only the modelled
 * ones.
 */
export const loadWeeklyStatus = (season: number): Promise<Map<string, WeekStatus>> =>
  loadWeeklyInjuryStatus(season).then((s) => withSleeperStatus(season, s));

export async function loadWeeklyAvailability(
  season: number,
): Promise<WeeklyAvailability> {
  const [status, depth] = await Promise.all([
    loadWeeklyStatus(season),
    loadWeeklyDepthRanks(season),
  ]);

  return { status, depth };
}
