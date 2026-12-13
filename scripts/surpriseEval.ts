/**
 * Whether our number sees the surprises coming.
 *
 * A week's surprise is what a player scored less what Sleeper and ESPN
 * said between them: the consensus, the even split of the two, which is
 * what the shipped mix is once our share is taken out. Our number is only
 * worth a share of the line if, where it disagrees with the consensus, the
 * week tends to go our way. The blend benches score that on average; this
 * asks where it is, in case it sits in a few kinds of week the average
 * hides:
 *
 * 1. how much of our disagreement comes true, season by season;
 * 2. the same by how far we disagree, and which way;
 * 3. the same in the weeks something has changed around a player: a
 *    teammate out, his quarterback out, on the report, in the wind;
 * 4. whether we see the big weeks and the busts coming, the tenth of
 *    weeks furthest above and below the consensus;
 * 5. whether the consensus itself misses in bad weather, which only our
 *    number is moved for;
 * 6. a line that leans on us more where we disagree most, or in the
 *    weeks of 3, picked on two seasons and scored on the third against
 *    the shipped mix.
 *
 * The rows are blendRows.ts's, cut to the ones our line came from the
 * weekly ridge for (week 5 on, since the ridge reads four weeks), with
 * ESPN set to Sleeper's level at each position as thirdSourceEval.ts does.
 *
 * Run: npx tsx scripts/surpriseEval.ts
 * Needs data/raw and data/curated/espnWeekly.csv.
 */

import { addPairs, emptyTally, pairRate } from "../src/backtest/pairs.js";
import { espnKey, espnPointsUnder, loadEspnWeekly } from "../src/data/espnProjections.js";
import { loadGames } from "../src/data/nflverse.js";
import { SHIPPED_MIX } from "../src/features/sleeperBlend.js";
import { settingLift } from "../src/features/weekSetting.js";
import { presets } from "../src/scoring/fantasyPoints.js";
import {
  BLEND_POSITIONS as POSITIONS,
  BLEND_SEASONS as SEASONS,
  loadBlendRows,
  type BlendRow,
} from "./blendRows.js";

interface Row extends BlendRow {
  espnRaw: number;
  /** ESPN at Sleeper's level for the position, Sleeper's own where ESPN has none */
  espn: number;
  /** the even split of Sleeper and ESPN */
  consensus: number;
  /** ours less the consensus */
  edge: number;
  /** what he scored less the consensus */
  surprise: number;
  /** wind of 15 or more or under 40 degrees at an outdoor kickoff */
  rough: boolean;
  /** what the shipped weather tables do to a line in that kickoff's wind and cold */
  lift: number;
}

/* ---------- small sums ---------- */

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = (n: number) => (Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "–");
const fixed = (n: number, places = 2) => (Number.isFinite(n) ? n.toFixed(places) : "–");
const signed = (n: number, places = 2) => (Number.isFinite(n) ? `${n >= 0 ? "+" : ""}${n.toFixed(places)}` : "–");

function groupBy<T>(rows: T[], key: (r: T) => string): T[][] {
  const groups = new Map<string, T[]>();

  for (const row of rows) {
    const k = key(row);

    groups.set(k, [...(groups.get(k) ?? []), row]);
  }

  return [...groups.values()];
}

/**
 * How much of our disagreement came true: the slope of the surprise on
 * the edge, with an intercept, and its standard error with the weeks as
 * clusters, since a week's rows share its games. A slope of 0.1 is what
 * the shipped share of 0.1 assumes; 0 is nothing; 1 is the consensus
 * moved all the way to us.
 */
function slope(rows: Row[]): { b: number; se: number } {
  const n = rows.length;

  if (n < 20) {
    return { b: NaN, se: NaN };
  }

  const me = mean(rows.map((r) => r.edge));
  const ms = mean(rows.map((r) => r.surprise));
  const sxx = rows.reduce((t, r) => t + (r.edge - me) ** 2, 0);
  const b = rows.reduce((t, r) => t + (r.edge - me) * (r.surprise - ms), 0) / sxx;
  const a = ms - b * me;
  let meat = 0;

  for (const week of groupBy(rows, (r) => `${r.season}|${r.week}`)) {
    const s = week.reduce((t, r) => t + (r.edge - me) * (r.surprise - a - b * r.edge), 0);

    meat += s * s;
  }

  return { b, se: Math.sqrt(meat) / sxx };
}

/** the share of rows where the week went the way we leaned, against the consensus */
const ourWay = (rows: Row[]) =>
  mean(rows.filter((r) => r.edge !== 0 && r.surprise !== 0)
    .map((r) => (Math.sign(r.edge) === Math.sign(r.surprise) ? 1 : 0)));

const slateKey = (r: Row) => `${r.season}|${r.week}|${r.position}`;
const weekKey = (r: Row) => `${r.season}|${r.week}`;

type Line = (r: Row) => number;

function pairs(rows: Row[], line: Line): number {
  const tally = emptyTally();

  for (const slate of groupBy(rows, slateKey)) {
    addPairs(tally, slate.map((r) => ({ predicted: line(r), actual: r.actual })));
  }

  return pairRate(tally, "all");
}

const shipped: Line = (r) =>
  SHIPPED_MIX.ours * r.ours + SHIPPED_MIX.sleeper * r.sleeper + SHIPPED_MIX.espn * r.espn;

function standardError(xs: number[]): number {
  const m = mean(xs);

  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)) / Math.max(1, xs.length - 1));
}

/* ---------- the rows ---------- */

const { rows: blendRows, notes } = await loadBlendRows();
const espnLines = await loadEspnWeekly();
const games = await loadGames();

for (const note of notes) {
  console.log(note);
}

/**
 * The kickoff's wind and cold, outdoors only. The games file writes a
 * temperature of 0 where nobody recorded one, and has no rain or snow.
 */
const skyAt = new Map<string, { wind: number; temp: number }>();

for (const g of games) {
  if (g.indoors) {
    continue;
  }

  const sky = { wind: g.wind ?? 0, temp: g.temp && g.temp !== 0 ? g.temp : 60 };

  skyAt.set(`${g.season}|${g.week}|${g.homeTeamId}`, sky);
  skyAt.set(`${g.season}|${g.week}|${g.awayTeamId}`, sky);
}

const withEspn = blendRows.filter((r) => r.fromRidge && r.example).map((r) => {
  const projection = espnLines.get(espnKey(r.season, r.week, r.playerId));

  return { ...r, espnRaw: projection ? espnPointsUnder(projection, presets.half) : NaN };
});

// one level move per position, measured on every row, as thirdSourceEval.ts does
const shift = new Map(POSITIONS.map((p) => {
  const both = withEspn.filter((r) => r.position === p && Number.isFinite(r.espnRaw));

  return [p, mean(both.map((r) => r.sleeper - r.espnRaw))];
}));

const every: Row[] = withEspn.map((r) => {
  const espn = Number.isFinite(r.espnRaw) ? r.espnRaw + (shift.get(r.position) ?? 0) : r.sleeper;
  const consensus = (r.sleeper + espn) / 2;
  const e = r.example!;

  const sky = skyAt.get(`${r.season}|${r.week}|${e.teamId}`);
  const touches = e.targetsRecent + e.carriesRecent;
  const lift = sky
    ? settingLift(
      r.position,
      { indoors: false, night: false, restDays: 7, weather: { wind: sky.wind, temperature: sky.temp, soaked: false } },
      touches > 0 ? e.targetsRecent / touches : 0,
    )
    : 1;

  return {
    ...r,
    espn,
    consensus,
    edge: r.ours - consensus,
    surprise: r.actual - consensus,
    rough: sky !== undefined && (sky.wind >= 15 || sky.temp < 40),
    lift,
  };
});

console.log(`\n${every.length} rows off the ridge, ${every.filter((r) => Number.isFinite(r.espnRaw)).length} with an ESPN line`);

/* ---------- 1. how much of our disagreement comes true ---------- */

console.log("\n=== 1. the surprise on our edge: how much of where we disagree comes true ===\n");
console.log("  season   rows    typical edge   slope (se)       our way   consensus miss    ours miss   shipped miss");

for (const season of [...SEASONS, 0]) {
  const rows = every.filter((r) => season === 0 || r.season === season);
  const { b, se } = slope(rows);
  const mae = (line: Line) => mean(rows.map((r) => Math.abs(r.actual - line(r))));

  console.log(`  ${(season === 0 ? "all" : String(season)).padEnd(8)} ${String(rows.length).padStart(5)}   ` +
    `${fixed(mean(rows.map((r) => Math.abs(r.edge)))).padStart(12)}   ` +
    `${`${fixed(b, 3)} (${fixed(se, 3)})`.padStart(14)}   ${pct(ourWay(rows)).padStart(7)}   ` +
    `${fixed(mae((r) => r.consensus)).padStart(14)}   ${fixed(mae((r) => r.ours)).padStart(10)}   ${fixed(mae(shipped)).padStart(12)}`);
}

console.log("\n  by position, every season:");

for (const position of POSITIONS) {
  const rows = every.filter((r) => r.position === position);
  const { b, se } = slope(rows);

  console.log(`    ${position.padEnd(4)} ${String(rows.length).padStart(5)} rows   slope ${fixed(b, 3)} (${fixed(se, 3)})   our way ${pct(ourWay(rows))}`);
}

/* ---------- 2. by how far we disagree ---------- */

const BANDS: [string, (e: number) => boolean][] = [
  ["4 or more under", (e) => e <= -4],
  ["2 to 4 under", (e) => e > -4 && e <= -2],
  ["1 to 2 under", (e) => e > -2 && e <= -1],
  ["within 1", (e) => Math.abs(e) < 1],
  ["1 to 2 over", (e) => e >= 1 && e < 2],
  ["2 to 4 over", (e) => e >= 2 && e < 4],
  ["4 or more over", (e) => e >= 4],
];

console.log("\n=== 2. by how far and which way we disagree ===\n");
console.log("  ours against the consensus   rows   mean edge   mean surprise   came true   our way");

for (const [name, inBand] of BANDS) {
  const rows = every.filter((r) => inBand(r.edge));
  const e = mean(rows.map((r) => r.edge));
  const s = mean(rows.map((r) => r.surprise));

  console.log(`  ${name.padEnd(28)} ${String(rows.length).padStart(5)}   ${signed(e).padStart(9)}   ${signed(s).padStart(13)}   ` +
    `${(Math.abs(e) >= 1 ? pct(s / e) : "–").padStart(9)}   ${(Math.abs(e) >= 1 ? pct(ourWay(rows)) : "–").padStart(7)}`);
}

console.log("\n  \"came true\" is the mean surprise over the mean edge: the share of the gap the week closed our way.");
console.log(`  A week falls short of the consensus on ${pct(mean(every.map((r) => (r.surprise < 0 ? 1 : 0))))} of rows, since a ` +
  "few big weeks hold the mean up, so \"our way\" for a lean under starts that high and for a lean over that much lower.");

/* ---------- 3. in the weeks something changed around him ---------- */

const SITUATIONS: [string, (r: Row) => boolean][] = [
  ["every row", () => true],
  ["a teammate out (a sixth of his group's work)", (r) => r.example!.absenceShare >= 1 / 6],
  ["his quarterback out", (r) => r.example!.qbAbsenceShare >= 0.5],
  ["questionable", (r) => r.example!.questionable],
  ["limited in practice", (r) => r.example!.limitedPractice],
  ["back from missing games", (r) => r.example!.gamesMissedRecent >= 1],
  ["two games or fewer behind him", (r) => r.example!.gamesBehind <= 2],
  ["snaps moved 15 points in two games", (r) => Math.abs(r.ours - r.oursBefore) >= 3],
  ["wind 15+ or under 40, outdoors", (r) => r.rough],
  ["weeks 5 to 8", (r) => r.week <= 8],
  ["weeks 13 to 17", (r) => r.week >= 13],
];

console.log("\n=== 3. where something has changed around him ===\n");
console.log(`  ${"the week".padEnd(46)} rows   slope (se)        our way   where we disagree by 2+: rows, came true, our way`);

for (const [name, holds] of SITUATIONS) {
  const rows = every.filter(holds);
  const { b, se } = slope(rows);
  const wide = rows.filter((r) => Math.abs(r.edge) >= 2);
  const came = mean(wide.map((r) => r.surprise * Math.sign(r.edge))) / mean(wide.map((r) => Math.abs(r.edge)));

  console.log(`  ${name.padEnd(46)} ${String(rows.length).padStart(5)}   ${`${fixed(b, 3)} (${fixed(se, 3)})`.padStart(14)}   ` +
    `${pct(ourWay(rows)).padStart(7)}   ${String(wide.length).padStart(5)}, ${pct(came).padStart(6)}, ${pct(ourWay(wide)).padStart(6)}`);
}

console.log("\n  \"snaps moved\" is our own line moving 3 points or more since his last week, the nearest thing the rows carry to a change in role.");

/* ---------- 4. the big weeks and the busts ---------- */

const sorted = [...every].sort((a, b) => a.surprise - b.surprise);
const bustAt = sorted[Math.floor(sorted.length * 0.1)]!.surprise;
const boomAt = sorted[Math.floor(sorted.length * 0.9)]!.surprise;

console.log("\n=== 4. the big weeks and the busts, the tenth furthest above and below the consensus ===\n");
console.log(`  a boom is ${signed(boomAt, 1)} or more over the consensus, a bust ${signed(bustAt, 1)} or less\n`);
console.log("  where we stood                rows   booms    busts");

const LEANS: [string, (e: number) => boolean][] = [
  ["2 or more under", (e) => e <= -2],
  ["within 2", (e) => Math.abs(e) < 2],
  ["2 or more over", (e) => e >= 2],
];

for (const [name, leans] of LEANS) {
  const rows = every.filter((r) => leans(r.edge));

  console.log(`  ${name.padEnd(28)} ${String(rows.length).padStart(5)}   ${pct(mean(rows.map((r) => (r.surprise >= boomAt ? 1 : 0)))).padStart(6)}   ` +
    `${pct(mean(rows.map((r) => (r.surprise <= bustAt ? 1 : 0)))).padStart(6)}`);
}

console.log("  every row is 10.0% of each by construction, so a lean that sees them coming sits above it.");

/* ---------- 5. does the consensus miss in bad weather ---------- */

console.log("\n=== 5. the consensus in rough weather, which only our number is moved for ===\n");
console.log("  position   rough rows   mean surprise (se)     mild rows   mean surprise");

for (const position of POSITIONS) {
  const rough = every.filter((r) => r.position === position && r.rough);
  const mild = every.filter((r) => r.position === position && !r.rough);

  console.log(`  ${position.padEnd(10)} ${String(rough.length).padStart(10)}   ` +
    `${`${signed(mean(rough.map((r) => r.surprise)))} (${fixed(standardError(rough.map((r) => r.surprise)))})`.padStart(19)}   ` +
    `${String(mild.length).padStart(9)}   ${signed(mean(mild.map((r) => r.surprise))).padStart(13)}`);
}

console.log("  The weather is the game's at kickoff, not a forecast, so this is the most the consensus could be missing.");

const moved = every.filter((r) => Math.abs(r.lift - 1) >= 0.01);
const onOurs: Line = (r) => SHIPPED_MIX.ours * r.ours * r.lift + SHIPPED_MIX.sleeper * r.sleeper + SHIPPED_MIX.espn * r.espn;
const onAll: Line = (r) => shipped(r) * r.lift;

console.log(`\n  the shipped weather tables move ${moved.length} rows; pairs on the slates they sit in, against no weather at all:`);

for (const season of [...SEASONS, 0]) {
  const rows = every.filter((r) => season === 0 || r.season === season);
  const gain = (line: Line) => signed((pairs(rows, line) - pairs(rows, shipped)) * 100);
  const mae = (line: Line) => fixed(mean(moved.filter((r) => season === 0 || r.season === season)
    .map((r) => Math.abs(r.actual - line(r)))));

  console.log(`    ${(season === 0 ? "all" : String(season)).padEnd(6)} on ours only (as the site does) ${gain(onOurs).padStart(6)}, ` +
    `on the whole line ${gain(onAll).padStart(6)}; miss on the moved rows ${mae(shipped)} / ${mae(onOurs)} / ${mae(onAll)}`);
}

/* ---------- 6. leaning on us more where we disagree most ---------- */

interface Way {
  name: string;
  /** the share our edge gets on a row, given the shares picked */
  share: (r: Row, w: number[]) => number;
  grid: number[][];
}

const SHARES = [0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1];
const grid2 = SHARES.flatMap((a) => SHARES.map((b) => [a, b]));

const ways: Way[] = [
  { name: "one share (the shipped way)", share: (_, w) => w[0]!, grid: SHARES.map((a) => [a]) },
  ...[1, 2, 3, 4].map((k): Way => ({
    name: `one share within ${k}, another past it`,
    share: (r, w) => (Math.abs(r.edge) < k ? w[0]! : w[1]!),
    grid: grid2,
  })),
  {
    name: "another share where a teammate is out",
    share: (r, w) => (r.example!.absenceShare >= 1 / 6 ? w[1]! : w[0]!),
    grid: grid2,
  },
  {
    name: "another share where his QB is out",
    share: (r, w) => (r.example!.qbAbsenceShare >= 0.5 ? w[1]! : w[0]!),
    grid: grid2,
  },
  {
    name: "another share when our line moved 3+",
    share: (r, w) => (Math.abs(r.ours - r.oursBefore) >= 3 ? w[1]! : w[0]!),
    grid: grid2,
  },
];

const lineOf = (way: Way, w: number[]): Line => (r) => r.consensus + way.share(r, w) * r.edge;

console.log("\n=== 6. gain in pairs over the shipped mix, each season scored by shares picked on the other two ===\n");
console.log(`  ${"way".padEnd(42)}` + SEASONS.map((s) => `${s} gain (se) weeks +/-`.padStart(27)).join("") + "   mean    picked");

for (const way of ways) {
  const cells: string[] = [];
  const gains: number[] = [];
  const picks: string[] = [];

  for (const held of SEASONS) {
    const train = every.filter((r) => r.season !== held);
    const test = every.filter((r) => r.season === held);
    let best = way.grid[0]!;
    let bestRate = -Infinity;

    for (const w of way.grid) {
      const rate = pairs(train, lineOf(way, w));

      if (rate > bestRate + 1e-9) {
        best = w;
        bestRate = rate;
      }
    }

    const line = lineOf(way, best);
    const gaps = groupBy(test, weekKey).map((wk) => pairs(wk, line) - pairs(wk, shipped)).filter(Number.isFinite);
    const gain = pairs(test, line) - pairs(test, shipped);

    gains.push(gain);
    picks.push(best.map((x) => x.toFixed(2)).join("/"));
    cells.push(`${signed(gain * 100)} (${fixed(standardError(gaps) * 100)}) ` +
      `${gaps.filter((g) => g > 0).length}/${gaps.filter((g) => g < 0).length}`);
  }

  console.log(`  ${way.name.padEnd(42)}${cells.map((c) => c.padStart(27)).join("")}   ${signed(mean(gains) * 100).padStart(5)}    ${picks.join(", ")}`);
}

console.log("\n  Gains are points of pair accuracy. The shipped mix is 0.1 of ours, which is the consensus plus 0.1 of our edge.");
