/**
 * The plays the team ratings in src/features/valueOverAverage.ts are fitted
 * on, read from nflverse's play-by-play file for a season.
 *
 * The bench in scripts/valueOverAverageEval.ts and the site's team ratings
 * both read plays through here, so they are counting the same plays.
 */

import { createReadStream, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

import type { PlayKind, TargetGroup, ValuePlay } from "../features/valueOverAverage.js";
import { parseCsv, splitLine } from "./csv.js";
import { canonicalTeam, RAW_DIR } from "./nflverse.js";

/** where a season's play file is, whether or not it has been downloaded */
export const playFileOf = (season: number) => join(RAW_DIR, `play_by_play_${season}.csv`);

/**
 * An empty cell and NA both read as absent. Without this an empty win
 * probability would come through Number as zero, which is a certain loss
 * and would be weighed as garbage time.
 */
function numberIn(cell: string | undefined): number | undefined {
  if (cell === undefined || cell === "" || cell === "NA") {
    return undefined;
  }

  const value = Number(cell);

  return Number.isFinite(value) ? value : undefined;
}

/** which group a pass catcher is listed in, by his player id */
export function targetGroups(): Map<string, TargetGroup> {
  const groups = new Map<string, TargetGroup>();
  const listed: Record<string, TargetGroup> = { WR: "WR", TE: "TE", RB: "RB", FB: "RB" };

  for (const row of parseCsv(readFileSync(join(RAW_DIR, "players.csv"), "utf8"))) {
    const group = listed[row["position"] ?? ""];

    if (group && row["gsis_id"]) {
      groups.set(row["gsis_id"], group);
    }
  }

  return groups;
}

const PLAY_FIELDS = [
  "season_type", "week", "posteam", "defteam", "play_type", "pass", "qb_kneel", "qb_spike",
  "two_point_attempt", "epa", "success", "wp", "receiver_player_id",
] as const;

/**
 * One regular season's real pass and run plays, streamed a line at a time
 * as aggregateLeverage.ts reads them. A kneel, a spike, a two point try and
 * a play wiped out by a penalty are left out. A scramble and a sack count
 * as passes, since a pass was called.
 */
export async function playsIn(season: number, groups: Map<string, TargetGroup>): Promise<ValuePlay[]> {
  const path = playFileOf(season);

  if (!existsSync(path)) {
    throw new Error(`no play file for ${season} at ${path}`);
  }

  const reader = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
  const at = {} as Record<(typeof PLAY_FIELDS)[number], number>;
  const plays: ValuePlay[] = [];
  let expected = 0;

  for await (const line of reader) {
    const cells = splitLine(line);

    if (expected === 0) {
      for (const field of PLAY_FIELDS) {
        at[field] = cells.indexOf(field);

        if (at[field] < 0) {
          throw new Error(`${path} has no ${field} column`);
        }
      }

      expected = cells.length;
      continue;
    }

    // a quoted cell that ran over a line break loses the row
    if (cells.length !== expected || cells[at.season_type] !== "REG") {
      continue;
    }

    const type = cells[at.play_type];
    const offence = cells[at.posteam] ?? "";
    const defence = cells[at.defteam] ?? "";

    if ((type !== "pass" && type !== "run") || !offence || offence === "NA" || !defence || defence === "NA") {
      continue;
    }

    if (cells[at.qb_kneel] === "1" || cells[at.qb_spike] === "1" || cells[at.two_point_attempt] === "1") {
      continue;
    }

    const epa = numberIn(cells[at.epa]);
    const success = numberIn(cells[at.success]);

    if (epa === undefined || success === undefined) {
      continue;
    }

    const kind: PlayKind = cells[at.pass] === "1" ? "pass" : "run";

    plays.push({
      season,
      week: Number(cells[at.week]),
      offence: canonicalTeam(offence),
      defence: canonicalTeam(defence),
      kind,
      epa,
      success,
      target: kind === "pass" ? groups.get(cells[at.receiver_player_id] ?? "") : undefined,
      winProbability: numberIn(cells[at.wp]),
    });
  }

  return plays;
}
