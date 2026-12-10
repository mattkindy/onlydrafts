/**
 * Why a quarterback's weekly line ran low in 2026, and whether a refit of
 * the quarterback debias or the blend weight holds up on other seasons.
 *
 * The shipped line is an even blend of ours with Sleeper's number less
 * the quarterback debias, a flat three fitted on 2024 and 2025. Four
 * parts, each printed in turn:
 *
 * 1. The 2026 slates as they went out, scored against the board's box
 *    scores at half a point a catch. Each team's rows are read from the
 *    version of its week's file that was in the repository when its game
 *    kicked off, out of git history, since a file is refreshed after its
 *    games are played. Rows are quarterbacks with a shipped line of three
 *    or more who were not ruled out and played. Split by week, by the size
 *    of our line and by how much a quarterback runs.
 * 2. Sleeper's own number over the history of sleeperWeekly.csv: the
 *    fetch where its 2026 quarterbacks moved, and how far each position
 *    moved in it.
 * 3. The harness the debias was fitted on: every quarterback stat row of
 *    weeks 1 to 17 that Sleeper projected, for 2024, 2025 and 2026, with
 *    our line the weekly ridge fitted on the seasons before each one.
 *    Sleeper's bias by season, then the candidates, each season scored
 *    with constants picked on the other two.
 * 4. The 2026 slates again, scored under each candidate with its
 *    constants picked on 2024 and 2025 alone.
 *
 * Bias is line minus scored, so a line that runs low reads negative. Pair
 * accuracy is the weekly bench's: every two quarterbacks in a week, how
 * often the higher line outscored the other. Taking a constant off every
 * quarterback's Sleeper number cannot move it, so only the weight does.
 *
 * Run: npx tsx scripts/qbLineBiasEval.ts
 * Needs data/raw/games.csv and the stat files, which fetchData downloads.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { payFor, type Parts } from "../app/lib/scoring.ts";
import { addPairs, emptyTally, pairRate } from "../src/backtest/pairs.js";
import { parseCsv } from "../src/data/csv.js";
import { loadGames, loadPlayerStats } from "../src/data/nflverse.js";
import {
  parseWeekly,
  projectionKey,
  sleeperPointsUnder,
  type SleeperProjection,
} from "../src/data/sleeperProjections.js";
import {
  fitWeeklyByPosition,
  predictWeeklyByPosition,
} from "../src/features/fitWeeklyByPosition.js";
import {
  blendPoints,
  fitBlendWeight,
} from "../src/features/sleeperBlend.js";
import type { WeeklyExample } from "../src/features/weekly.js";
import { weeklyExamplesForSeason } from "../src/features/weeklyModel.js";
import { setScoring } from "../src/scoring/active.js";
import { fantasyPoints, presets } from "../src/scoring/fantasyPoints.js";

const ROOT = join(import.meta.dirname, "..");
const LIVE = 2026;
const SEASONS = [2024, 2025, 2026];
const TRAIN_FROM = 2016;
const LAST_WEEK = 17;
/** a shipped line under this is a player nobody is choosing between */
const RELEVANT = 3;
/** the catch price the build ships, which the board's box scores are paid at */
const PAYS = { rec: 0.5 };
const PER_CATCH = 0.5;
/** carries a game that make a quarterback a runner, over his season */
const RUNNER = 5;
const SLEEPER_FILE = "data/curated/sleeperWeekly.csv";
/** the debias that ships, read off the function so it cannot drift */
/** the flat three that shipped until the in-season debias replaced it */
const SHIPPED_DEBIAS = 3;
/** how many quarterback weeks the in-season debias counts its prior as */
const SHRINK_GRID = [0, 16, 32, 64, 128, 256, 512, 1024, Infinity];
/** about one week of quarterbacks, where the in-season debias is also shown held */
const HELD_SHRINK = 32;
/**
 * The even blend the weight was read at when this bench was run; the
 * shipped weight moved to 0.8 on 10 December 2026 and the tables here are
 * kept as they were.
 */
const EVEN = 0.5;

setScoring(presets.half);

/* ---------- reading the repository's history ---------- */

const git = (args: string[]) =>
  execFileSync("git", args, { cwd: ROOT, maxBuffer: 1 << 28 }).toString();

/** every version of a file, oldest first, with when it was committed */
function versionsOf(file: string): { sha: string; at: number }[] {
  return git(["log", "--reverse", "--format=%H %cI", "--", file])
    .trim().split("\n").filter(Boolean)
    .map((line) => {
      const [sha, at] = line.split(" ");

      return { sha: sha!, at: Date.parse(at!) };
    });
}

const shown = new Map<string, string>();

function fileAt(sha: string, file: string): string {
  const key = `${sha}:${file}`;

  if (!shown.has(key)) {
    shown.set(key, git(["show", key]));
  }

  return shown.get(key)!;
}

/** a New York wall clock time as a moment, whichever side of daylight saving it falls */
function newYork(day: string, time: string): number {
  const naive = Date.parse(`${day}T${time}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(naive));
  const part = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const asIfUtc = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour") % 24, part("minute"));

  return naive + (naive - asIfUtc);
}

/** each side's kickoff in each week of a season, keyed week|team */
function kickoffs(season: number): Map<string, number> {
  const file = join(ROOT, "data", "raw", "games.csv");

  if (!existsSync(file)) {
    throw new Error("data/raw/games.csv is missing; run scripts/fetchData.ts first");
  }

  const out = new Map<string, number>();

  for (const row of parseCsv(readFileSync(file, "utf8"))) {
    if (Number(row["season"]) !== season || row["game_type"] !== "REG" || !row["gametime"]) {
      continue;
    }

    const when = newYork(row["gameday"]!, row["gametime"]!);

    out.set(`${row["week"]}|${row["home_team"]}`, when);
    out.set(`${row["week"]}|${row["away_team"]}`, when);
  }

  return out;
}

/* ---------- small sums ---------- */

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const signed = (n: number, places = 2) =>
  Number.isFinite(n) ? `${n >= 0 ? "+" : ""}${n.toFixed(places)}` : "–";
const fixed = (n: number, places = 2) => (Number.isFinite(n) ? n.toFixed(places) : "–");
const pct = (n: number) => (Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "–");

interface Scored {
  week: number;
  line: number;
  actual: number;
}

/** pair accuracy within each week, pooled over the weeks */
function weekPairs(rows: Scored[]): number {
  const tally = emptyTally();
  const byWeek = new Map<number, Scored[]>();

  for (const row of rows) {
    byWeek.set(row.week, [...(byWeek.get(row.week) ?? []), row]);
  }

  for (const group of byWeek.values()) {
    addPairs(tally, group.map((r) => ({ predicted: r.line, actual: r.actual })));
  }

  return pairRate(tally, "all");
}

const biasOf = (rows: Scored[]) => mean(rows.map((r) => r.line - r.actual));
const maeOf = (rows: Scored[]) => mean(rows.map((r) => Math.abs(r.line - r.actual)));

/* ---------- 1. the 2026 slates as they went out ---------- */

interface SlateRow {
  key: string;
  name: string;
  position: string;
  team: string;
  ours: number;
  sleeper: number | null;
  average: number;
  floor: number;
  ceiling: number;
  ruledOut?: boolean;
}

interface BoardPlayer {
  key: string;
  weeks?: { w: number; played?: Parts | null; use?: number[] }[];
}

/** one quarterback week off a slate, with the box score it is scored on */
interface ShippedRow {
  week: number;
  key: string;
  name: string;
  ours: number;
  sleeper: number;
  shipped: number;
  floor: number;
  ceiling: number;
  actual: number;
}

const board = JSON.parse(
  readFileSync(join(ROOT, "docs", "data", `board-${LIVE}.json`), "utf8"),
) as { players: BoardPlayer[] };
const boardBy = new Map(board.players.map((p) => [p.key, p]));

/** a slate row as a scored quarterback week, or null if it does not count */
function shippedRow(row: SlateRow, week: number): ShippedRow | null {
  if (row.position !== "QB" || row.ruledOut || row.average < RELEVANT || !row.sleeper) {
    return null;
  }

  const played = boardBy.get(row.key)?.weeks?.find((w) => w.w === week)?.played;

  if (!played) {
    return null;
  }

  return {
    week, key: row.key, name: row.name, ours: row.ours, sleeper: row.sleeper,
    shipped: row.average, floor: row.floor, ceiling: row.ceiling,
    actual: payFor(played, PAYS),
  };
}

/** the slates as they stand in the working tree, which is how the gap was first read */
function slatesAsTheyStand(): ShippedRow[] {
  const out: ShippedRow[] = [];

  for (let week = 1; ; week++) {
    const file = join(ROOT, "docs", "data", `slate-${LIVE}-${week}.json`);

    if (!existsSync(file)) {
      break;
    }

    for (const row of (JSON.parse(readFileSync(file, "utf8")) as { players: SlateRow[] }).players) {
      const scored = shippedRow(row, week);

      if (scored) {
        out.push(scored);
      }
    }
  }

  return out;
}

/**
 * Each team's rows out of the version of its week's slate that was
 * committed last before its game kicked off. A team whose game kicked off
 * before the first version was written has no row.
 */
function slatesAtKickoff(): { rows: ShippedRow[]; uncovered: number } {
  const kicks = kickoffs(LIVE);
  const out: ShippedRow[] = [];
  let uncovered = 0;

  for (let week = 1; ; week++) {
    const file = `docs/data/slate-${LIVE}-${week}.json`;

    if (!existsSync(join(ROOT, file))) {
      break;
    }

    const versions = versionsOf(file);
    const rowsBy = new Map<string, SlateRow[]>();

    for (const [key, kick] of kicks) {
      const [w, team] = key.split("|");

      if (Number(w) !== week) {
        continue;
      }

      const before = versions.filter((v) => v.at < kick).pop();

      if (!before) {
        uncovered++;
        continue;
      }

      if (!rowsBy.has(before.sha)) {
        rowsBy.set(before.sha, (JSON.parse(fileAt(before.sha, file)) as { players: SlateRow[] }).players);
      }

      for (const row of rowsBy.get(before.sha)!) {
        if (row.team !== team) {
          continue;
        }

        const scored = shippedRow(row, week);

        if (scored) {
          out.push(scored);
        }
      }
    }
  }

  return { rows: out, uncovered };
}

/** carries a game over the weeks of the season he played, off the board */
function carriesAGame(key: string): number {
  const used = (boardBy.get(key)?.weeks ?? []).filter((w) => w.played && w.use);

  return mean(used.map((w) => w.use![1] ?? 0));
}

type Line = (r: ShippedRow) => number;

const SHIPPED_LINES: [string, Line][] = [
  ["ours", (r) => r.ours],
  ["sleeper", (r) => r.sleeper],
  ["sleeper less 3", (r) => r.sleeper - SHIPPED_DEBIAS],
  ["shipped blend", (r) => r.shipped],
];

function shippedTable(title: string, groups: [string, ShippedRow[]][]): void {
  console.log(`\n${title}`);
  console.log(`  ${"".padEnd(14)}${"n".padStart(5)}  ` +
    SHIPPED_LINES.map(([name]) => name.padStart(15)).join("") + "     blend mae");

  for (const [label, rows] of groups) {
    if (!rows.length) {
      continue;
    }

    const cells = SHIPPED_LINES.map(([, line]) =>
      signed(mean(rows.map((r) => line(r) - r.actual))).padStart(15));

    console.log(`  ${label.padEnd(14)}${String(rows.length).padStart(5)}  ${cells.join("")}` +
      `     ${fixed(mean(rows.map((r) => Math.abs(r.shipped - r.actual)))).padStart(9)}`);
  }
}

const standing = slatesAsTheyStand();
const { rows: shipped, uncovered } = slatesAtKickoff();
const weeksShipped = [...new Set(shipped.map((r) => r.week))].sort((a, b) => a - b);

console.log(`\n=== 1. the ${LIVE} slates as they went out ===`);
shippedTable(
  "the slates as they stand now, bias (line minus scored)",
  [["all", standing]],
);
shippedTable(
  `each team's slate as it stood at kickoff (${uncovered} team weeks kicked off before any slate was written)`,
  [
    ["all", shipped],
    ...weeksShipped.map((w): [string, ShippedRow[]] =>
      [`week ${w}`, shipped.filter((r) => r.week === w)]),
  ],
);
shippedTable("by our line", [
  ["ours under 15", shipped.filter((r) => r.ours < 15)],
  ["15 to 18", shipped.filter((r) => r.ours >= 15 && r.ours < 18)],
  ["18 to 21", shipped.filter((r) => r.ours >= 18 && r.ours < 21)],
  ["21 and over", shipped.filter((r) => r.ours >= 21)],
]);
shippedTable(`by how much he runs, over his season (${RUNNER} or more carries a game is a runner)`, [
  ["runners", shipped.filter((r) => carriesAGame(r.key) >= RUNNER)],
  ["passers", shipped.filter((r) => carriesAGame(r.key) < RUNNER)],
]);

const above = mean(shipped.map((r) => Number(r.actual > r.ceiling)));
const below = mean(shipped.map((r) => Number(r.actual < r.floor)));

const misses = shipped.map((r) => r.shipped - r.actual);
const spread = Math.sqrt(mean(misses.map((m) => (m - mean(misses)) ** 2)));

console.log(`\n  the blend's bias is ${signed(mean(misses))} with a standard error of ${fixed(spread / Math.sqrt(misses.length))}, ` +
  `and its median miss is ${signed(misses.sort((a, b) => a - b)[Math.floor(misses.length / 2)]!)}`);
console.log(`  the 80% band: ${pct(below)} of these weeks landed under the floor and ${pct(above)} over the ceiling`);

/* ---------- 2. where Sleeper's quarterbacks moved ---------- */

console.log(`\n=== 2. Sleeper's ${LIVE} number over the history of ${SLEEPER_FILE} ===`);

const sleeperVersions = versionsOf(SLEEPER_FILE);
const liveRows = (sha: string) =>
  [...parseWeekly(fileAt(sha, SLEEPER_FILE)).values()].filter((p) => p.season === LIVE);
const keyOf = (p: SleeperProjection) => projectionKey(p.season, p.week, p.gsisId);

/** the mean move by position between two versions, over the player weeks in both */
function moved(from: SleeperProjection[], to: SleeperProjection[]): Map<string, { n: number; was: number; move: number }> {
  const later = new Map(to.map((p) => [keyOf(p), p]));
  const out = new Map<string, { n: number; was: number; move: number }>();

  for (const position of ["QB", "RB", "WR", "TE"]) {
    const pairs = from
      .filter((p) => p.position === position && later.has(keyOf(p)))
      .map((p) => [p.points, later.get(keyOf(p))!.points] as const);

    out.set(position, {
      n: pairs.length,
      was: mean(pairs.map(([a]) => a)),
      move: mean(pairs.map(([a, b]) => b - a)),
    });
  }

  return out;
}

// walk forward until a fetch moves the quarterbacks by more than a point
const first = sleeperVersions.find((v) => liveRows(v.sha).length > 0)!;
let previous = first;

for (const version of sleeperVersions.slice(sleeperVersions.indexOf(first) + 1)) {
  const step = moved(liveRows(previous.sha), liveRows(version.sha)).get("QB")!;

  if (Math.abs(step.move) > 1) {
    console.log(`\n  the fetch committed ${new Date(version.at).toISOString().slice(0, 16)} against ` +
      `the one committed ${new Date(previous.at).toISOString().slice(0, 16)}, every ${LIVE} week:`);
    console.log(`  ${"position".padEnd(10)}${"player weeks".padStart(14)}${"was".padStart(9)}${"moved".padStart(9)}`);

    for (const [position, cell] of moved(liveRows(previous.sha), liveRows(version.sha))) {
      console.log(`  ${position.padEnd(10)}${String(cell.n).padStart(14)}${fixed(cell.was).padStart(9)}` +
        `${signed(cell.move).padStart(9)}`);
    }

    // a flat amount would be a change to what a stat pays; a spread is a re-projection
    const later = new Map(liveRows(version.sha).map((p) => [keyOf(p), p]));
    const weekOne = liveRows(previous.sha)
      .filter((p) => p.position === "QB" && p.week === 1 && later.has(keyOf(p)))
      .map((p) => ({
        move: later.get(keyOf(p))!.points - p.points,
        carries: later.get(keyOf(p))!.carries - p.carries,
      }));
    const moves = weekOne.map((m) => m.move).sort((a, b) => a - b);

    console.log(`  in week 1 the ${weekOne.length} quarterbacks moved from ${signed(moves[0]!)} to ` +
      `${signed(moves[moves.length - 1]!)}, and their carries by ${signed(mean(weekOne.map((m) => m.carries)))} on average`);

    break;
  }

  previous = version;
}

/* ---------- 3. the harness the debias was fitted on ---------- */

console.log(`\n=== 3. every quarterback week Sleeper projected, weeks 1 to ${LAST_WEEK} ===`);

interface HarnessRow extends Scored {
  season: number;
  ours: number;
  sleeper: number;
}

const games = await loadGames();
const sleeperNow = parseWeekly(readFileSync(join(ROOT, SLEEPER_FILE), "utf8"));
const examplesBy = new Map<number, WeeklyExample[]>();

async function quarterbackExamples(season: number): Promise<WeeklyExample[]> {
  if (!examplesBy.has(season)) {
    // the per position ridge reads only its own position's rows
    examplesBy.set(season, (await weeklyExamplesForSeason(season, games))
      .filter((e) => e.position === "QB"));
  }

  return examplesBy.get(season)!;
}

/** last season's points a game, for a player with four games or more of it */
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

const harness: HarnessRow[] = [];
const coverage: string[] = [];

for (const season of SEASONS) {
  const past: WeeklyExample[] = [];

  for (let s = TRAIN_FROM; s < season; s++) {
    past.push(...(await quarterbackExamples(s)));
  }

  const ridge = fitWeeklyByPosition(past);
  const lineOf = new Map((await quarterbackExamples(season))
    .map((e) => [`${e.week}|${e.playerId}`, predictWeeklyByPosition(ridge, e)]));
  const fallback = await lastSeasonPpg(season);
  let fromRidge = 0;
  let fromLast = 0;
  let dropped = 0;

  for (const s of await loadPlayerStats(season)) {
    if (s.position !== "QB" || s.week > LAST_WEEK) {
      continue;
    }

    const projection = sleeperNow.get(projectionKey(season, s.week, s.playerId));

    if (!projection || projection.points <= 0) {
      continue;
    }

    const ridged = lineOf.get(`${s.week}|${s.playerId}`);
    const ours = ridged ?? fallback.get(s.playerId);

    if (ours === undefined) {
      dropped++;
      continue;
    }

    ridged === undefined ? fromLast++ : fromRidge++;
    harness.push({
      season, week: s.week, ours,
      sleeper: sleeperPointsUnder(projection, PER_CATCH),
      actual: fantasyPoints(s.statLine, presets.half),
      line: 0,
    });
  }

  coverage.push(`${season}: ${fromRidge} rows on the ridge, ${fromLast} on last season's points a game, ` +
    `${dropped} with neither left out`);
}

coverage.forEach((c) => console.log(`  ${c}`));

const seasonRows = (season: number) => harness.filter((r) => r.season === season);
const scoredAs = (rows: HarnessRow[], line: (r: HarnessRow) => number): Scored[] =>
  rows.map((r) => ({ week: r.week, line: line(r), actual: r.actual }));

console.log("\nbias (line minus scored) and mae, weeks 1-4 / 5 on");
console.log(`  ${"season".padEnd(8)}${"n".padStart(6)}  ` +
  ["ours", "sleeper", "sleeper less 3", "shipped blend"].map((h) => h.padStart(22)).join(""));

for (const season of SEASONS) {
  const rows = seasonRows(season);
  const early = rows.filter((r) => r.week <= 4);
  const late = rows.filter((r) => r.week > 4);
  const lines: ((r: HarnessRow) => number)[] = [
    (r) => r.ours,
    (r) => r.sleeper,
    (r) => r.sleeper - SHIPPED_DEBIAS,
    (r) => blendPoints(r.ours, r.sleeper - SHIPPED_DEBIAS, EVEN),
  ];
  const cells = lines.map((line) =>
    `${signed(biasOf(scoredAs(early, line)))}/${signed(biasOf(scoredAs(late, line)))} ${fixed(maeOf(scoredAs(rows, line)))}`
      .padStart(22));

  console.log(`  ${String(season).padEnd(8)}${String(rows.length).padStart(6)}  ${cells.join("")}`);
}

console.log("\n  Sleeper's quarterback bias over each season: " + SEASONS
  .map((s) => `${s} ${signed(mean(seasonRows(s).map((r) => r.sleeper - r.actual)))}`).join(", ") +
  `; pooled, the prior a week 1 after them would start from: ${signed(mean(harness.map((r) => r.sleeper - r.actual)))}`);

/* ---------- the candidates ---------- */

/** what a candidate picks on the seasons it is allowed to see */
interface Picked {
  debias: number;
  weight: number;
  /** the in-season debias: its prior, and how many quarterback weeks the prior counts as */
  prior?: number;
  shrink?: number;
}

interface Candidate {
  name: string;
  pick: (train: HarnessRow[][]) => Picked;
}

/** Sleeper's mean over-projection at quarterback, over these rows */
const sleeperBias = (rows: HarnessRow[]) => mean(rows.map((r) => r.sleeper - r.actual));

/** the debias in force for week `week` of a season, from that season's weeks already played */
function inSeasonDebias(picked: Picked, played: HarnessRow[], week: number): number {
  if (picked.prior === undefined || picked.shrink === undefined) {
    return picked.debias;
  }

  const before = played.filter((r) => r.week < week);

  if (picked.shrink === Infinity || !before.length) {
    return picked.prior;
  }

  const sum = before.reduce((s, r) => s + r.sleeper - r.actual, 0);

  return (picked.shrink * picked.prior + sum) / (picked.shrink + before.length);
}

function lineUnder(picked: Picked, played: HarnessRow[], ours: number, sleeper: number, week: number): number {
  return blendPoints(ours, sleeper - inSeasonDebias(picked, played, week), picked.weight);
}

function scoreHarness(picked: Picked, rows: HarnessRow[]): Scored[] {
  return rows.map((r) => ({
    week: r.week, actual: r.actual,
    line: lineUnder(picked, rows, r.ours, r.sleeper, r.week),
  }));
}

/** the quarterback weight with the best pair accuracy on these seasons */
function pickWeight(train: HarnessRow[][]): number {
  const slates: { ours: number; sleeper: number; actual: number }[][] = [];

  for (const rows of train) {
    for (const week of new Set(rows.map((r) => r.week))) {
      slates.push(rows.filter((r) => r.week === week)
        .map((r) => ({ ours: r.ours, sleeper: r.sleeper, actual: r.actual })));
    }
  }

  return fitBlendWeight(slates);
}

/**
 * The error at each shrink on the seasons it may see, each of them scored
 * with its prior taken from the others, so no season's prior contains its
 * own answer.
 */
function shrinkCurve(train: HarnessRow[][]): [number, number][] {
  return SHRINK_GRID.map((shrink) => {
    const errors: number[] = [];

    train.forEach((rows, i) => {
      const prior = sleeperBias(train.filter((_, j) => j !== i).flat());
      const picked = { debias: prior, weight: EVEN, prior, shrink };

      errors.push(...scoreHarness(picked, rows).map((r) => Math.abs(r.line - r.actual)));
    });

    return [shrink, mean(errors)];
  });
}

/** the shrink with the smallest error; ties go to the smaller one */
function pickShrink(train: HarnessRow[][]): number {
  return shrinkCurve(train).reduce((a, b) => (b[1] < a[1] - 1e-9 ? b : a))[0];
}

const CANDIDATES: Candidate[] = [
  { name: "shipped", pick: () => ({ debias: SHIPPED_DEBIAS, weight: EVEN }) },
  { name: "no debias", pick: () => ({ debias: 0, weight: EVEN }) },
  {
    name: "debias refit",
    pick: (train) => ({ debias: sleeperBias(train.flat()), weight: EVEN }),
  },
  {
    name: "qb weight refit",
    pick: (train) => ({ debias: SHIPPED_DEBIAS, weight: pickWeight(train) }),
  },
  {
    name: "both refit",
    pick: (train) => ({ debias: sleeperBias(train.flat()), weight: pickWeight(train) }),
  },
  {
    name: "debias in season",
    pick: (train) => {
      const prior = sleeperBias(train.flat());

      return { debias: prior, weight: EVEN, prior, shrink: pickShrink(train) };
    },
  },
  {
    // the shrink curve is flat, so this is the same with the prior held
    // to about one week of slates whatever the fit picks
    name: "same, held at 32",
    pick: (train) => {
      const prior = sleeperBias(train.flat());

      return { debias: prior, weight: EVEN, prior, shrink: HELD_SHRINK };
    },
  },
];

function describe(picked: Picked): string {
  const debias = picked.shrink === undefined
    ? `debias ${fixed(picked.debias)}`
    : `prior ${fixed(picked.prior!)}, ${picked.shrink === Infinity ? "never moves" : `counts as ${picked.shrink} wks`}`;

  return `${debias}, weight ${fixed(picked.weight)}`;
}

function median(xs: number[]): number {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);

  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** a scored week with the 80% band moved by as much as its line moved */
interface Banded extends Scored {
  floor: number;
  ceiling: number;
}

function candidateTable(
  title: string,
  rows: (c: Candidate) => { picked: Picked; scored: Scored[] | Banded[] },
): void {
  console.log(`\n${title}`);

  const banded = (scored: Scored[] | Banded[]): scored is Banded[] =>
    scored.length > 0 && "floor" in scored[0]!;
  let header = false;

  for (const candidate of CANDIDATES) {
    const { picked, scored } = rows(candidate);
    const band = banded(scored)
      ? `${pct(mean(scored.map((r) => Number(r.actual < r.floor)))).padStart(7)}` +
        `${pct(mean(scored.map((r) => Number(r.actual > r.ceiling)))).padStart(7)}`
      : "";

    if (!header) {
      console.log(`  ${"candidate".padEnd(18)}${"n".padStart(5)}${"bias".padStart(8)}${"median".padStart(8)}` +
        `${"mae".padStart(7)}${"qb pairs".padStart(10)}${band ? "  under   over" : ""}   picked`);
      header = true;
    }

    console.log(`  ${candidate.name.padEnd(18)}${String(scored.length).padStart(5)}` +
      `${signed(biasOf(scored)).padStart(8)}` +
      `${signed(median(scored.map((r) => r.line - r.actual))).padStart(8)}` +
      `${fixed(maeOf(scored), 3).padStart(7)}` +
      `${pct(weekPairs(scored)).padStart(10)}${band}   ${describe(picked)}`);
  }
}

console.log("\nthe candidates, each season scored with constants picked on the other two");

for (const season of SEASONS) {
  const others = SEASONS.filter((s) => s !== season);
  const train = others.map(seasonRows);

  candidateTable(`${season}, picked on ${others.join(" and ")}`, (candidate) => {
    const picked = candidate.pick(train);

    return { picked, scored: scoreHarness(picked, seasonRows(season)) };
  });
  console.log(`  the in-season shrink's mae on ${others.join(" and ")}: ` + shrinkCurve(train)
    .map(([shrink, error]) => `${shrink === Infinity ? "never" : shrink} ${fixed(error, 3)}`).join("  "));
}

/* ---------- 4. the 2026 slates under each candidate ---------- */

console.log(`\n=== 4. the ${LIVE} slates at kickoff under each candidate, picked on the seasons before ===`);

const before = SEASONS.filter((s) => s < LIVE).map(seasonRows);
const liveHarness = seasonRows(LIVE);

candidateTable(
  `${LIVE}, the in-season debias reading the harness's ${LIVE} weeks before each one; ` +
    "the share under the floor and over the ceiling\nwith the shipped 80% band moved by as much as the line moves",
  (candidate) => {
    const picked = candidate.pick(before);

    return {
      picked,
      // each candidate as a move from the number that shipped, so the
      // tenths the slate rounds its parts to cannot move the shipped row
      scored: shipped.map((r) => {
        const move = lineUnder(picked, liveHarness, r.ours, r.sleeper, r.week) -
          blendPoints(r.ours, r.sleeper - SHIPPED_DEBIAS, EVEN);

        return {
          week: r.week, actual: r.actual, line: r.shipped + move,
          floor: r.floor + move, ceiling: r.ceiling + move,
        };
      }),
    };
  },
);

// the debias each in-season candidate would have run in each week
for (const name of ["debias in season", "same, held at 32"]) {
  const picked = CANDIDATES.find((c) => c.name === name)!.pick(before);

  console.log(`\n  ${name}, the debias by week: ` + weeksShipped
    .map((w) => `${w} ${fixed(inSeasonDebias(picked, liveHarness, w), 1)}`).join("  "));
}
