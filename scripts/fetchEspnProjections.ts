/**
 * Downloads ESPN's weekly projections into data/curated/espnWeekly.csv,
 * keyed by gsis id through the espn_id column of nflverse's players file.
 *
 * ESPN's fantasy read API needs no login for its default league. One
 * request per week asks for the 600 players ESPN projects highest that
 * week at the four positions, which is every player anyone would start
 * and a long way past. Weeks are fetched one at a time with a pause.
 *
 * A run rewrites the weeks it fetched and keeps the rest of the file, and
 * writes when it pulled each week into espnFetched.csv beside it. A week
 * ESPN would not answer for is left as it was and the run still ends
 * well: the site build reads the time on each week and goes without
 * ESPN for one that has gone stale.
 *
 * With --coming it pulls what the weekly refresh needs: the week just
 * played, once, for ESPN's last word on it, and every week from the
 * coming one to the end of the season.
 *
 * Run: npx tsx scripts/fetchEspnProjections.ts [--seasons 2024,2025,2026] [--weeks 1-18]
 *      npx tsx scripts/fetchEspnProjections.ts --seasons 2026 --coming
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { parseCsv } from "../src/data/csv.js";
import {
  ESPN_FETCHED_PATH,
  ESPN_WEEKLY_PATH,
  espnFetchedToCsv,
  espnProjectionsToCsv,
  espnWeekKey,
  joinEspnProjections,
  loadEspnFetched,
  parseEspnWeekly,
  type EspnPlayerRow,
  type EspnProjection,
} from "../src/data/espnProjections.js";
import { fetchWithRetry } from "../src/data/fetchWithRetry.js";
import { comingWeek, loadGames } from "../src/data/nflverse.js";
import { writeAtomically } from "../src/data/writeAtomically.js";

const ROOT = join(import.meta.dirname, "..");
const PAUSE_MS = 1200;
const LIMIT = 600;
const LAST_WEEK = 18;
/** ESPN's lineup slots for quarterback, running back, receiver and tight end */
const SLOTS = [0, 2, 4, 6];

function argOf(name: string): string | undefined {
  const at = process.argv.indexOf(name);

  return at >= 0 ? process.argv[at + 1] : undefined;
}

const seasons = (argOf("--seasons") ?? "2024,2025,2026").split(",").map(Number);
const [firstWeek, lastWeek] = (argOf("--weeks") ?? `1-${LAST_WEEK}`)
  .split("-").map(Number) as [number, number];
const fromComing = process.argv.includes("--coming");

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

/** one week's rows, or a word on why there are none */
async function weekFrom(
  season: number, week: number, gsisOfEspn: Map<string, string>,
): Promise<EspnProjection[] | string> {
  try {
    const response = await fetchWithRetry(urlFor(season, week), {
      label: `espn ${season} week ${week}`,
      init: { headers: { "X-Fantasy-Filter": filterFor(season, week), Accept: "application/json" } },
    });

    if (!response.ok) {
      return `ESPN answered ${response.status}`;
    }

    const body = (await response.json()) as { players?: EspnPlayerRow[] };
    const rows = joinEspnProjections(body.players ?? [], season, week, gsisOfEspn)
      .filter((r) => Object.values(r.line).some((v) => v !== 0));

    return rows.length > 0 ? rows : "nothing projected";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

async function main(): Promise<void> {
  const gsisOfEspn = new Map<string, string>();

  for (const row of parseCsv(readFileSync(join(ROOT, "data/raw/players.csv"), "utf8"))) {
    if (row["espn_id"] && row["gsis_id"]) {
      gsisOfEspn.set(row["espn_id"], row["gsis_id"]);
    }
  }

  const games = await loadGames();
  const stamps = await loadEspnFetched();
  const kept = existsSync(ESPN_WEEKLY_PATH)
    ? [...parseEspnWeekly(readFileSync(ESPN_WEEKLY_PATH, "utf8")).values()]
    : [];
  const fetched: EspnProjection[] = [];
  const fetchedWeeks = new Set<string>();
  const missed: string[] = [];

  for (const season of seasons) {
    const coming = comingWeek(games, season);
    const first = fromComing ? Math.max(1, coming - 1) : firstWeek;
    const last = fromComing ? LAST_WEEK : lastWeek;

    for (let week = first; week <= last; week++) {
      const key = espnWeekKey(season, week);
      // a week whose games are all played, as far as the schedule on disk
      // knows. A season that is over has every week played.
      const final = week < coming ||
        !games.some((g) => g.season === season && g.homeScore === undefined);

      if (fromComing && final && stamps.get(key)?.final) {
        continue;
      }

      const rows = await weekFrom(season, week, gsisOfEspn);

      if (typeof rows === "string") {
        console.warn(`${season} week ${week}: ${rows}, left as it was`);
        missed.push(key);
        continue;
      }

      fetched.push(...rows);
      fetchedWeeks.add(key);
      stamps.set(key, { season, week, fetched: new Date().toISOString(), final });
      console.log(`${season} week ${week}: ${rows.length} players with a line` +
        (final ? ", ESPN's last word on the week" : ""));
      await new Promise((done) => setTimeout(done, PAUSE_MS));
    }
  }

  if (fetchedWeeks.size === 0) {
    console.warn(missed.length > 0
      ? "ESPN gave nothing this run, so both files are left as they were"
      : "nothing to pull");

    return;
  }

  const all = [
    ...kept.filter((r) => !fetchedWeeks.has(espnWeekKey(r.season, r.week))),
    ...fetched,
  ];

  await writeAtomically(ESPN_WEEKLY_PATH, espnProjectionsToCsv(all));
  await writeAtomically(ESPN_FETCHED_PATH, espnFetchedToCsv([...stamps.values()]));
  console.log(`wrote ${all.length} rows to ${ESPN_WEEKLY_PATH}`);

  if (missed.length > 0) {
    console.warn(`${missed.length} weeks ESPN would not answer for: ${missed.join(", ")}`);
  }
}

// ESPN is one of three lines the week is read from, so a run that could
// not reach it must not stop the refresh
main().catch((error) => {
  console.warn("ESPN's projections were not pulled:", error);
});
