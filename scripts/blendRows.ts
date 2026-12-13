/**
 * The player-weeks the blend benches score: our weekly line, Sleeper's,
 * and what the player scored, for every quarterback, back, receiver and
 * tight end stat row of weeks 1 to 17 that Sleeper projected.
 *
 * Our line is the weekly ridge fitted on the seasons before each one, and
 * last season's points per game for a player the ridge has no row for.
 * Sleeper's quarterbacks have the shipped in-season debias taken off.
 * Scored at half a point per catch. Rows count only where the even blend is
 * five points or more, as the slate scorecard does.
 *
 * blendWeightEval.ts and blendBeatEval.ts both read these rows, so a
 * difference between them is the method and not the rows.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { loadGames, loadPlayerStats } from "../src/data/nflverse.js";
import {
  parseWeekly,
  projectionKey,
  sleeperPointsUnder,
} from "../src/data/sleeperProjections.js";
import {
  fitWeeklyByPosition,
  POSITION_EXTRAS,
  predictWeeklyByPosition,
} from "../src/features/fitWeeklyByPosition.js";
import { blendPoints, sleeperQbBias } from "../src/features/sleeperBlend.js";
import type { WeeklyExample } from "../src/features/weekly.js";
import { weeklyExamplesForSeason } from "../src/features/weeklyModel.js";
import { setScoring } from "../src/scoring/active.js";
import { fantasyPoints, presets } from "../src/scoring/fantasyPoints.js";

const ROOT = join(import.meta.dirname, "..");
export const BLEND_SEASONS = [2024, 2025, 2026];
const TRAIN_FROM = 2016;
const LAST_WEEK = 17;
export const BLEND_POSITIONS = ["QB", "RB", "WR", "TE"];
/** the scorecard's cut: a line under this is nobody's start or sit call */
export const RELEVANT = 5;
const PER_CATCH = 0.5;
const SLEEPER_FILE = "data/curated/sleeperWeekly.csv";
/** the weight the row cut is taken at, so the rows do not move when the shipped weight does */
const CUT_AT = 0.5;

export interface BlendRow {
  season: number;
  week: number;
  position: string;
  playerId: string;
  ours: number;
  /** Sleeper's number with the quarterback debias taken off */
  sleeper: number;
  actual: number;
  /** our line came from the ridge, not last season's points per game */
  fromRidge: boolean;
  /** games he played this season before this week, 0 off the ridge */
  gamesBehind: number;
  /** points per game over his last four games, NaN off the ridge */
  last4: number;
  /** Sleeper's projected targets and carries */
  sleeperTargets: number;
  sleeperCarries: number;
  /** our expected targets and carries, NaN off the ridge */
  oursTargets: number;
  oursCarries: number;
  /** both lines in the last earlier week he had a row this season, NaN if none */
  oursBefore: number;
  sleeperBefore: number;
  /** the weekly model's inputs for him this week, absent off the ridge */
  example?: WeeklyExample;
}

/** last season's points per game, for a player with four games or more of it */
async function lastSeasonPpg(season: number): Promise<Map<string, number>> {
  const sums = new Map<string, { points: number; games: number }>();

  for (const s of await loadPlayerStats(season - 1)) {
    const cell = sums.get(s.playerId) ?? { points: 0, games: 0 };

    cell.points += fantasyPoints(s.statLine, presets.half);
    cell.games++;
    sums.set(s.playerId, cell);
  }

  return new Map([...sums].filter(([, c]) => c.games >= 4).map(([id, c]) => [id, c.points / c.games]));
}

/**
 * Every row, with a line per season saying where the lines came from. The
 * notes go to the console in the order the seasons load.
 */
export async function loadBlendRows(
  seasons: readonly number[] = BLEND_SEASONS,
  /** the weekly model's extra columns by position, for a bench that tries more */
  extras: Record<string, readonly string[]> = POSITION_EXTRAS,
): Promise<{ rows: BlendRow[]; notes: string[] }> {
  setScoring(presets.half);

  const games = await loadGames();
  const sleeperNow = parseWeekly(readFileSync(join(ROOT, SLEEPER_FILE), "utf8"));
  const examplesBy = new Map<number, WeeklyExample[]>();
  const examples = async (season: number): Promise<WeeklyExample[]> => {
    if (!examplesBy.has(season)) {
      examplesBy.set(season, (await weeklyExamplesForSeason(season, games))
        .filter((e) => BLEND_POSITIONS.includes(e.position)));
    }

    return examplesBy.get(season)!;
  };
  const rows: BlendRow[] = [];
  const notes: string[] = [];

  for (const season of seasons) {
    const past: WeeklyExample[] = [];

    for (let s = TRAIN_FROM; s < season; s++) {
      past.push(...(await examples(s)));
    }

    const ridge = fitWeeklyByPosition(past, extras);
    const exampleOf = new Map((await examples(season)).map((e) => [`${e.week}|${e.playerId}`, e]));
    const fallback = await lastSeasonPpg(season);
    const raw: (BlendRow & { rawSleeper: number })[] = [];
    let fromRidge = 0;
    let fromLast = 0;
    let dropped = 0;

    for (const s of await loadPlayerStats(season)) {
      if (!BLEND_POSITIONS.includes(s.position) || s.week > LAST_WEEK) {
        continue;
      }

      const projection = sleeperNow.get(projectionKey(season, s.week, s.playerId));

      if (!projection || projection.points <= 0) {
        continue;
      }

      const example = exampleOf.get(`${s.week}|${s.playerId}`);
      const ours = example ? predictWeeklyByPosition(ridge, example) : fallback.get(s.playerId);

      if (ours === undefined) {
        dropped++;
        continue;
      }

      example ? fromRidge++ : fromLast++;

      const rawSleeper = sleeperPointsUnder(projection, PER_CATCH);

      raw.push({
        season,
        week: s.week,
        position: s.position,
        playerId: s.playerId,
        ours,
        rawSleeper,
        sleeper: rawSleeper,
        actual: fantasyPoints(s.statLine, presets.half),
        fromRidge: example !== undefined,
        gamesBehind: example?.gamesBehind ?? 0,
        last4: example?.last4 ?? NaN,
        sleeperTargets: projection.targets,
        sleeperCarries: projection.carries,
        oursTargets: example?.targetsExpected ?? NaN,
        oursCarries: example?.carriesExpected ?? NaN,
        oursBefore: NaN,
        sleeperBefore: NaN,
        example,
      });
    }

    // the shipped in-season debias: Sleeper's quarterback misses in the weeks before
    for (const row of raw) {
      if (row.position === "QB") {
        const misses = raw
          .filter((r) => r.position === "QB" && r.week < row.week)
          .map((r) => r.rawSleeper - r.actual);

        row.sleeper = row.rawSleeper - sleeperQbBias(misses);
      }
    }

    // the same player's lines in the last week before this one that he had a row
    const byPlayer = new Map<string, typeof raw>();

    for (const row of raw) {
      byPlayer.set(row.playerId, [...(byPlayer.get(row.playerId) ?? []), row]);
    }

    for (const list of byPlayer.values()) {
      list.sort((a, b) => a.week - b.week);

      for (let i = 1; i < list.length; i++) {
        list[i]!.oursBefore = list[i - 1]!.ours;
        list[i]!.sleeperBefore = list[i - 1]!.sleeper;
      }
    }

    const kept = raw.filter((r) => blendPoints(r.ours, r.sleeper, CUT_AT) >= RELEVANT);

    rows.push(...kept.map(({ rawSleeper: _, ...row }) => row));
    notes.push(`${season}: ${kept.length} rows with a shipped line of ${RELEVANT} or more ` +
      `(${fromRidge} on the ridge, ${fromLast} on last season's points a game, ${dropped} with neither left out, ` +
      `weeks ${Math.min(...raw.map((r) => r.week))}-${Math.max(...raw.map((r) => r.week))})`);
  }

  return { rows, notes };
}
