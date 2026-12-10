/**
 * Downloads ESPN's weekly projections into data/curated/espnWeekly.csv,
 * keyed by gsis id through the espn_id column of nflverse's players file.
 *
 * ESPN's fantasy read API needs no login for its default league. One
 * request per week asks for the 600 players ESPN projects highest that
 * week at the four positions, which is every player anyone would start
 * and a long way past. Weeks are fetched one at a time with a pause.
 *
 * A run rewrites the weeks it fetched and keeps the rest of the file.
 *
 * Run: npx tsx scripts/fetchEspnProjections.ts [--seasons 2024,2025,2026] [--weeks 1-18]
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { parseCsv } from "../src/data/csv.js";
import {
  ESPN_WEEKLY_PATH,
  espnProjectionsToCsv,
  joinEspnProjections,
  parseEspnWeekly,
  type EspnPlayerRow,
  type EspnProjection,
} from "../src/data/espnProjections.js";
import { fetchWithRetry } from "../src/data/fetchWithRetry.js";
import { writeAtomically } from "../src/data/writeAtomically.js";

const ROOT = join(import.meta.dirname, "..");
const PAUSE_MS = 1200;
const LIMIT = 600;
/** ESPN's lineup slots for quarterback, running back, receiver and tight end */
const SLOTS = [0, 2, 4, 6];

function argOf(name: string): string | undefined {
  const at = process.argv.indexOf(name);

  return at >= 0 ? process.argv[at + 1] : undefined;
}

const seasons = (argOf("--seasons") ?? "2024,2025,2026").split(",").map(Number);
const [firstWeek, lastWeek] = (argOf("--weeks") ?? "1-18").split("-").map(Number) as [number, number];

function urlFor(season: number, week: number): string {
  return `https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/${season}` +
    `/segments/0/leaguedefaults/3?view=kona_player_info&scoringPeriodId=${week}`;
}

/** the filter that asks for one week's projected lines, highest first */
function filterFor(season: number, week: number): string {
  const period = `11${season}${week}`;

  return JSON.stringify({
    players: {
      filterSlotIds: { value: SLOTS },
      limit: LIMIT,
      sortAppliedStatTotal: { sortAsc: false, sortPriority: 1, value: period },
      filterStatsForTopScoringPeriodIds: { value: 2, additionalValue: [period] },
    },
  });
}

const gsisOfEspn = new Map<string, string>();

for (const row of parseCsv(readFileSync(join(ROOT, "data/raw/players.csv"), "utf8"))) {
  if (row["espn_id"] && row["gsis_id"]) {
    gsisOfEspn.set(row["espn_id"], row["gsis_id"]);
  }
}

const kept = existsSync(ESPN_WEEKLY_PATH)
  ? [...parseEspnWeekly(readFileSync(ESPN_WEEKLY_PATH, "utf8")).values()]
  : [];
const fetched: EspnProjection[] = [];
const fetchedWeeks = new Set<string>();

for (const season of seasons) {
  for (let week = firstWeek; week <= lastWeek; week++) {
    const response = await fetchWithRetry(urlFor(season, week), {
      label: `espn ${season} week ${week}`,
      init: { headers: { "X-Fantasy-Filter": filterFor(season, week), Accept: "application/json" } },
    });

    if (!response.ok) {
      console.log(`${season} week ${week}: ESPN answered ${response.status}, left as it was`);
      continue;
    }

    const body = (await response.json()) as { players?: EspnPlayerRow[] };
    const rows = joinEspnProjections(body.players ?? [], season, week, gsisOfEspn)
      .filter((r) => Object.values(r.line).some((v) => v !== 0));

    if (rows.length === 0) {
      console.log(`${season} week ${week}: nothing projected, left as it was`);
      continue;
    }

    fetched.push(...rows);
    fetchedWeeks.add(`${season}|${week}`);
    console.log(`${season} week ${week}: ${rows.length} players with a line, ` +
      `out of ${body.players?.length ?? 0} that ESPN sent`);
    await new Promise((done) => setTimeout(done, PAUSE_MS));
  }
}

const all = [...kept.filter((r) => !fetchedWeeks.has(`${r.season}|${r.week}`)), ...fetched];

await writeAtomically(ESPN_WEEKLY_PATH, espnProjectionsToCsv(all));
console.log(`wrote ${all.length} rows to ${ESPN_WEEKLY_PATH}`);
