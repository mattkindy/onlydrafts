/**
 * Whether the weekly line should lean further toward Sleeper's number.
 *
 * The shipped line is an even blend of ours and Sleeper's. On the 2026
 * slates as they went out, Sleeper alone ordered pairs of players a little
 * better than the blend, 65.6% against 65.2%, so this asks whether that
 * holds on the seasons the weight was fitted on, with the same harness for
 * all three.
 *
 * The harness is the one the quarterback debias was refitted on, widened
 * to every position: every quarterback, back, receiver and tight end stat
 * row of weeks 1 to 17 that Sleeper projected, with our line the weekly
 * ridge fitted on the seasons before each one, and last season's points a
 * game for a player the ridge has no row for. Sleeper's quarterbacks have
 * the shipped in-season debias taken off. Scored at half a point a catch.
 *
 * The rows are loaded by blendRows.ts, which blendBeatEval.ts reads too.
 *
 * Rows count only where the shipped blend is five points or more, as the
 * slate scorecard does. Pair accuracy is every two players at a position
 * in a week, pooled. A weight is picked on two seasons and scored on the
 * third, so no season is scored with a weight that saw it.
 *
 * Run: npx tsx scripts/blendWeightEval.ts
 * Needs data/raw/games.csv and the stat files, which fetchData downloads.
 */

import { addPairs, emptyTally, pairRate } from "../src/backtest/pairs.js";
import {
  blendPoints,
  fitBlendWeight,
  type BlendEntry,
} from "../src/features/sleeperBlend.js";
import {
  BLEND_POSITIONS as POSITIONS,
  BLEND_SEASONS as SEASONS,
  loadBlendRows,
  type BlendRow as Row,
} from "./blendRows.js";

const SWEEP = Array.from({ length: 11 }, (_, i) => i / 10);
/** early weeks, where our line has the fewest of this season's games to read */
const EARLY = 4;
/**
 * The even blend this bench was written against, which shipped until 10
 * December 2026. Kept here so its tables read as they did once the
 * shipped weight moved to 0.8.
 */
const EVEN = 0.5;

/* ---------- small sums ---------- */

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = (n: number) => (Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "–");
const pts = (n: number) => (Number.isFinite(n) ? `${n >= 0 ? "+" : ""}${(n * 100).toFixed(1)}` : "–");
const fixed = (n: number, places = 2) => (Number.isFinite(n) ? n.toFixed(places) : "–");

/** the slates a weight is fitted on and scored on: one position in one week */
function slatesOf(rows: Row[]): Row[][] {
  const groups = new Map<string, Row[]>();

  for (const row of rows) {
    const key = `${row.season}|${row.week}|${row.position}`;

    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  return [...groups.values()];
}

function pairsAt(rows: Row[], weight: number, gap = "all"): number {
  const tally = emptyTally();

  for (const slate of slatesOf(rows)) {
    addPairs(tally, slate.map((r) => ({
      predicted: blendPoints(r.ours, r.sleeper, weight),
      actual: r.actual,
    })));
  }

  return pairRate(tally, gap);
}

const maeAt = (rows: Row[], weight: number) =>
  mean(rows.map((r) => Math.abs(blendPoints(r.ours, r.sleeper, weight) - r.actual)));

/** each week's pair accuracy at one weight less at another, for a standard error over the weeks */
function weekGaps(rows: Row[], weight: number, against: number): number[] {
  const weeks = [...new Set(rows.map((r) => `${r.season}|${r.week}`))];

  return weeks.map((key) => {
    const at = rows.filter((r) => `${r.season}|${r.week}` === key);

    return pairsAt(at, weight) - pairsAt(at, against);
  }).filter(Number.isFinite);
}

function standardError(xs: number[]): number {
  const m = mean(xs);

  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)) / Math.max(1, xs.length - 1));
}

/* ---------- the rows ---------- */

const { rows: every, notes } = await loadBlendRows();

for (const note of notes) {
  console.log(note);
}

const seasonRows = (season: number) => every.filter((r) => r.season === season);

/* ---------- 1. the sweep, season by season ---------- */

console.log("\n=== 1. pair accuracy at each weight (0 all ours, 1 all Sleeper) ===\n");
console.log(`  ${"weight".padEnd(8)}` + SEASONS.map((s) => String(s).padStart(9)).join("") + "   pooled");

for (const weight of SWEEP) {
  const cells = SEASONS.map((s) => pct(pairsAt(seasonRows(s), weight)).padStart(9)).join("");

  console.log(`  ${weight.toFixed(1).padEnd(8)}${cells}   ${pct(pairsAt(every, weight)).padStart(6)}` +
    (weight === EVEN ? "   shipped until December" : weight === 0.8 ? "   ships" : ""));
}

console.log("\n  mae at 0, 0.5 and 1: " + SEASONS.map((s) =>
  `${s} ${[0, 0.5, 1].map((w) => fixed(maeAt(seasonRows(s), w))).join("/")}`).join(", "));

/* ---------- 2. picked on two seasons, scored on the third ---------- */

console.log("\n=== 2. the weight picked on the other two seasons ===\n");
console.log("  scored on   picked   pairs at pick   pairs at 0.5   gap    se over weeks   weeks pick ahead / behind");

for (const held of SEASONS) {
  const train = every.filter((r) => r.season !== held);
  const test = seasonRows(held);
  const picked = fitBlendWeight(slatesOf(train).map((slate) =>
    slate.map((r): BlendEntry => ({ ours: r.ours, sleeper: r.sleeper, actual: r.actual }))));
  const gaps = weekGaps(test, picked, EVEN);
  const ahead = gaps.filter((g) => g > 0).length;
  const behind = gaps.filter((g) => g < 0).length;

  console.log(`  ${String(held).padEnd(11)}${picked.toFixed(2).padStart(6)}   ` +
    `${pct(pairsAt(test, picked)).padStart(13)}   ${pct(pairsAt(test, EVEN)).padStart(12)}   ` +
    `${pts(pairsAt(test, picked) - pairsAt(test, EVEN)).padStart(5)}   ` +
    `${pts(standardError(gaps)).padStart(13)}   ${String(ahead).padStart(10)} / ${behind}`);
}

/* ---------- 3. all Sleeper against the even blend, week by week ---------- */

console.log("\n=== 3. all Sleeper against the even blend ===\n");
console.log("  season   gap in pairs   se over weeks   weeks Sleeper ahead / behind / level   0-2     2-5     5+");

for (const season of SEASONS) {
  const rows = seasonRows(season);
  const gaps = weekGaps(rows, 1, EVEN);
  const byGap = ["0-2", "2-5", "5+"].map((g) =>
    pts(pairsAt(rows, 1, g) - pairsAt(rows, EVEN, g)).padStart(6)).join("  ");

  console.log(`  ${String(season).padEnd(8)} ${pts(pairsAt(rows, 1) - pairsAt(rows, EVEN)).padStart(12)}` +
    `   ${pts(standardError(gaps)).padStart(13)}   ` +
    `${String(gaps.filter((g) => g > 0).length).padStart(13)} / ${gaps.filter((g) => g < 0).length} / ` +
    `${gaps.filter((g) => g === 0).length}`.padEnd(16) + `   ${byGap}`);
}

/* ---------- 4. where the best weight sits ---------- */

console.log("\n=== 4. the best weight by position and by stretch of season ===\n");

const bestOf = (rows: Row[]) => SWEEP
  .map((w) => ({ w, rate: pairsAt(rows, w) }))
  .reduce((a, b) => (b.rate > a.rate ? b : a));

console.log(`  ${"".padEnd(12)}` + SEASONS.map((s) => String(s).padStart(22)).join(""));

const groups: [string, (r: Row) => boolean][] = [
  ...POSITIONS.map((p): [string, (r: Row) => boolean] => [p, (r) => r.position === p]),
  [`weeks 1-${EARLY}`, (r) => r.week <= EARLY],
  [`weeks ${EARLY + 1} on`, (r) => r.week > EARLY],
];

for (const [name, keep] of groups) {
  const cells = SEASONS.map((s) => {
    const rows = seasonRows(s).filter(keep);
    const best = bestOf(rows);

    return `${best.w.toFixed(1)} ${pct(best.rate)} (0.5 ${pct(pairsAt(rows, 0.5))})`.padStart(22);
  }).join("");

  console.log(`  ${name.padEnd(12)}${cells}`);
}

/* ---------- 5. the candidates, from week 5 on ---------- */

console.log(`\n=== 5. from week ${EARLY + 1} on, where our line has this season's games to read ===\n`);
console.log("  scored on   picked on the others   pairs at pick   at 0.8   at 0.5   mae at 0.8 / 0.5");

for (const held of SEASONS) {
  const late = (r: Row) => r.week > EARLY;
  const train = every.filter((r) => r.season !== held && late(r));
  const test = seasonRows(held).filter(late);
  const picked = fitBlendWeight(slatesOf(train).map((slate) =>
    slate.map((r): BlendEntry => ({ ours: r.ours, sleeper: r.sleeper, actual: r.actual }))));

  console.log(`  ${String(held).padEnd(11)}${picked.toFixed(2).padStart(20)}   ` +
    `${pct(pairsAt(test, picked)).padStart(13)}   ${pct(pairsAt(test, 0.8)).padStart(6)}   ` +
    `${pct(pairsAt(test, 0.5)).padStart(6)}   ${fixed(maeAt(test, 0.8))} / ${fixed(maeAt(test, 0.5))}`);
}
