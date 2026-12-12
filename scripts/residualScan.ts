/**
 * Where the weekly line misses, slice by slice.
 *
 * The benches that tried one idea at a time mostly scored it as one pooled
 * number, and a pooled number can hide an effect that lives in a slice: a
 * position, a stretch of the season, a size of line, or only the extremes
 * of a signal. This scans every signal known before kickoff against what
 * the line missed, inside each slice, and corrects for having looked in
 * that many places.
 *
 * The rows are blendRows.ts's: 2024 to 2026, a line of five points or more.
 * The miss is what a player scored less his line. The miss and each signal
 * are taken from their slate's average (a position in a week) first, since
 * only the order inside a slate is scored.
 *
 * For a signal and a slice it reports the slope of the miss on the signal
 * with a standard error from leaving out one week at a time, the slope in
 * each season on its own, and the Benjamini-Hochberg adjusted p over the
 * whole scan. A find is then put to the real test: the slope is fitted on
 * two seasons, the line corrected with it in the third, and the gain in
 * pair accuracy counted.
 *
 * Each signal is scanned three ways: as it is, and as a flag for its top
 * and its bottom tenth at the position, so an effect that lives only in the
 * extremes shows.
 *
 * With --target workload the miss scanned is not the points but the
 * workload: what his targets, carries and passes that week were worth at
 * league rates (ffopportunity's expected points) less what his line implied.
 * lineCeiling.ts shows the room above the line is nearly all workload, and
 * a workload has no touchdown luck in it, so a real signal stands out of
 * much less noise. A find is still scored on the points: the correction is
 * fitted to the workload miss and the pairs are counted on what he scored.
 *
 * Run: npx tsx scripts/residualScan.ts [--line espn|mix] [--target workload] [--rate 0.1] [--show 40]
 *   --line espn scans what is left after ESPN's line is mixed in
 *   --line mix scans the line as it ships from 10 December 2026
 * Needs data/curated/espnWeekly.csv and data/raw/ep_weekly_{season}.csv
 * (ffverse/ffopportunity's expected points; the signals from it are left
 * out where a file is missing).
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { addPairs, emptyTally, pairRate } from "../src/backtest/pairs.js";
import { adjustedP, clusteredSlope, type Effect } from "../src/backtest/strata.js";
import { parseCsv } from "../src/data/csv.js";
import { espnKey, espnPointsUnder, loadEspnWeekly } from "../src/data/espnProjections.js";
import { blendPoints, publishedLine } from "../src/features/sleeperBlend.js";
import { presets } from "../src/scoring/fantasyPoints.js";
import {
  BLEND_POSITIONS as POSITIONS,
  BLEND_SEASONS as SEASONS,
  loadBlendRows,
  type BlendRow,
} from "./blendRows.js";

const ROOT = join(import.meta.dirname, "..");
const SHIPPED = 0.8;

function argOf(name: string): string | undefined {
  const at = process.argv.indexOf(name);

  return at >= 0 ? process.argv[at + 1] : undefined;
}

const WHICH = argOf("--line") ?? "shipped";
const TARGET = argOf("--target") ?? "points";
const RATE = Number(argOf("--rate") ?? 0.1);
/** how many finds to print */
const SHOW = Number(argOf("--show") ?? 40);

interface Row extends BlendRow {
  espn: number;
  /** the line being scanned */
  line: number;
  /** expected and scored points per game over his last four games this season, NaN under two */
  usage: number;
  scoredLately: number;
  /** his last game's expected points less the average of up to three before it */
  usageTrend: number;
  /** what this week's workload was worth at league rates, NaN without a row for it */
  workload: number;
}

/* ---------- small sums ---------- */

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const sd = (xs: number[]) => {
  const m = mean(xs);

  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
const pct = (n: number) => (Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "–");
const pts = (n: number, places = 2) => (Number.isFinite(n) ? `${n >= 0 ? "+" : ""}${n.toFixed(places)}` : "–");

function standardError(xs: number[]): number {
  const m = mean(xs);

  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)) / Math.max(1, xs.length - 1));
}

const slateKey = (r: Row) => `${r.season}|${r.week}|${r.position}`;
const weekKey = (r: Row) => `${r.season}|${r.week}`;

function groupBy<T>(rows: T[], key: (r: T) => string): T[][] {
  const groups = new Map<string, T[]>();

  for (const row of rows) {
    const k = key(row);

    if (!groups.has(k)) {
      groups.set(k, []);
    }

    groups.get(k)!.push(row);
  }

  return [...groups.values()];
}

/* ---------- the rows ---------- */

/** expected and scored points per player-week at half a point per catch, from ffopportunity */
function loadExpected(): Map<string, { week: number; expected: number; scored: number }[]> {
  const by = new Map<string, { week: number; expected: number; scored: number }[]>();

  for (const season of SEASONS) {
    const path = join(ROOT, `data/raw/ep_weekly_${season}.csv`);

    if (!existsSync(path)) {
      continue;
    }

    for (const row of parseCsv(readFileSync(path, "utf8"))) {
      const key = `${season}|${row["player_id"]}`;
      const num = (name: string) => Number(row[name] ?? 0) || 0;

      if (!by.has(key)) {
        by.set(key, []);
      }

      by.get(key)!.push({
        week: Number(row["week"]),
        expected: num("total_fantasy_points_exp") - 0.5 * num("receptions_exp"),
        scored: num("total_fantasy_points") - 0.5 * num("receptions"),
      });
    }
  }

  for (const list of by.values()) {
    list.sort((a, b) => a.week - b.week);
  }

  return by;
}

const { rows: blendRows, notes } = await loadBlendRows();
const espn = await loadEspnWeekly();
const expected = loadExpected();

for (const note of notes) {
  console.log(note);
}

/** ESPN's level at each position set to Sleeper's, Sleeper's number where ESPN has none */
const espnShift = new Map(POSITIONS.map((p) => {
  const gaps = blendRows
    .filter((r) => r.position === p)
    .map((r) => ({ r, e: espn.get(espnKey(r.season, r.week, r.playerId)) }))
    .filter(({ e }) => e !== undefined)
    .map(({ r, e }) => r.sleeper - espnPointsUnder(e!, presets.half));

  return [p, mean(gaps)];
}));

const every: Row[] = blendRows.map((r) => {
  const e = espn.get(espnKey(r.season, r.week, r.playerId));
  const espnLine = e ? espnPointsUnder(e, presets.half) + (espnShift.get(r.position) ?? 0) : r.sleeper;
  const before = (expected.get(`${r.season}|${r.playerId}`) ?? []).filter((g) => g.week < r.week);
  const last4 = before.slice(-4);
  const earlier = before.slice(-4, -1);
  const now = (expected.get(`${r.season}|${r.playerId}`) ?? []).find((g) => g.week === r.week);

  return {
    ...r,
    espn: espnLine,
    line: WHICH === "mix"
      ? publishedLine(r.ours, r.sleeper, e ? espnPointsUnder(e, presets.half) : undefined)
      : WHICH === "espn"
        ? 0.2 * r.ours + 0.4 * r.sleeper + 0.4 * espnLine
        : blendPoints(r.ours, r.sleeper, SHIPPED),
    usage: last4.length >= 2 ? mean(last4.map((g) => g.expected)) : NaN,
    scoredLately: last4.length >= 2 ? mean(last4.map((g) => g.scored)) : NaN,
    usageTrend: earlier.length >= 2 ? before.at(-1)!.expected - mean(earlier.map((g) => g.expected)) : NaN,
    workload: now ? now.expected : NaN,
  };
});

/**
 * What the scan calls the miss. For points it is the score less the line.
 * For workload it is the week's workload less the share of the line a
 * workload usually follows at the position, since a point of line is not
 * worth a whole point of workload: the best players do more with theirs.
 */
const missFor: (r: Row) => number = (() => {
  if (TARGET !== "workload") {
    return (r: Row) => r.actual - r.line;
  }

  const share = new Map(POSITIONS.map((p) => {
    const obs: { x: number; y: number }[] = [];
    const at = every.filter((r) => r.position === p && Number.isFinite(r.workload));

    for (const slate of groupBy(at, (r) => `${r.season}|${r.week}`)) {
      const mx = mean(slate.map((r) => r.line));
      const my = mean(slate.map((r) => r.workload));

      slate.forEach((r) => obs.push({ x: r.line - mx, y: r.workload - my }));
    }

    return [p, obs.reduce((a, o) => a + o.x * o.y, 0) / obs.reduce((a, o) => a + o.x * o.x, 0)];
  }));

  console.log("\nworkload per point of line: " + POSITIONS.map((p) => `${p} ${share.get(p)!.toFixed(2)}`).join(", "));

  return (r: Row) => r.workload - share.get(r.position)! * r.line;
})();

const SCANNED = WHICH === "mix"
  ? "the mix as it ships (0.1 ours, 0.45 Sleeper, 0.45 ESPN)"
  : WHICH === "espn" ? "0.2 ours, 0.4 Sleeper, 0.4 ESPN" : "the 0.8 line";

console.log(`\nscanning ${TARGET === "workload" ? "the workload miss of " : ""}${SCANNED}: ` +
  `${every.length} rows, ${new Set(every.map(weekKey)).size} weeks`);

/* ---------- signals and slices ---------- */

interface Signal {
  name: string;
  of: (r: Row) => number;
  /** a yes or no signal has no tails to scan */
  flag?: boolean;
}

const eg = (f: (e: NonNullable<Row["example"]>) => number) => (r: Row) => (r.example ? f(r.example) : NaN);

const SIGNALS: Signal[] = [
  { name: "the line itself", of: (r) => r.line },
  { name: "ESPN above Sleeper", of: (r) => r.espn - r.sleeper },
  { name: "ours above Sleeper", of: (r) => r.ours - r.sleeper },
  { name: "Sleeper up on his last week", of: (r) => r.sleeper - r.sleeperBefore },
  { name: "last four games above the line", of: (r) => r.last4 - r.line },
  { name: "season average above the line", of: (r) => (r.example && r.example.gamesBehind >= 3 ? r.example.seasonPpg - r.line : NaN) },
  { name: "usage above the line", of: (r) => r.usage - r.line },
  { name: "scored above his usage", of: (r) => r.scoredLately - r.usage },
  { name: "usage rising", of: (r) => r.usageTrend },
  { name: "soft opponent", of: eg((e) => e.oppIndex) },
  { name: "side's implied total", of: eg((e) => e.impliedTotal) },
  { name: "spread", of: eg((e) => e.spread) },
  { name: "at home", of: eg((e) => (e.home ? 1 : 0)), flag: true },
  { name: "questionable", of: eg((e) => (e.questionable ? 1 : 0)), flag: true },
  { name: "limited in practice", of: eg((e) => (e.limitedPractice ? 1 : 0)), flag: true },
  { name: "missed a game lately", of: eg((e) => (e.gamesMissedRecent > 0 ? 1 : 0)), flag: true },
  { name: "teammates' work out", of: eg((e) => e.absenceShare) },
  { name: "usual passer out", of: eg((e) => e.qbAbsenceShare) },
  { name: "snap share", of: eg((e) => e.snapRecent) },
  { name: "target share", of: eg((e) => e.targetShareRecent) },
  { name: "backfield share", of: eg((e) => e.backfieldShareRecent) },
  { name: "no last season", of: eg((e) => (e.prevPpg === 0 ? 1 : 0)), flag: true },
  { name: "Sleeper's targets above ours", of: (r) => r.sleeperTargets - r.oursTargets },
  { name: "Sleeper's carries above ours", of: (r) => r.sleeperCarries - r.oursCarries },
];

interface Slice {
  name: string;
  keep: (r: Row) => boolean;
}

const tierOf = (r: Row) => (r.line < 9 ? "5-9" : r.line < 13 ? "9-13" : "13 up");
const stretchOf = (r: Row) => (r.week <= 4 ? "weeks 1-4" : r.week <= 9 ? "weeks 5-9" : "weeks 10 on");
const TIERS = ["5-9", "9-13", "13 up"];

const SLICES: Slice[] = [
  { name: "all", keep: () => true },
  ...POSITIONS.map((p) => ({ name: p, keep: (r: Row) => r.position === p })),
  ...["weeks 1-4", "weeks 5-9", "weeks 10 on"].map((s) => ({ name: s, keep: (r: Row) => stretchOf(r) === s })),
  ...TIERS.map((t) => ({ name: `line ${t}`, keep: (r: Row) => tierOf(r) === t })),
  ...POSITIONS.flatMap((p) => TIERS.map((t) => ({
    name: `${p} line ${t}`, keep: (r: Row) => r.position === p && tierOf(r) === t,
  }))),
];

/** a signal as it is, or as a flag for its top or bottom tenth at the position */
interface Reading {
  name: string;
  values: Map<Row, number>;
}

function tenth(rows: Row[], of: (r: Row) => number, top: boolean): Map<Row, number> {
  const out = new Map<Row, number>();

  for (const position of POSITIONS) {
    const at = rows.filter((r) => r.position === position && Number.isFinite(of(r)));
    const sorted = at.map(of).sort((a, b) => a - b);
    const cut = sorted[Math.floor(sorted.length * (top ? 0.9 : 0.1))] ?? NaN;

    for (const r of at) {
      out.set(r, (top ? of(r) >= cut : of(r) <= cut) ? 1 : 0);
    }
  }

  return out;
}

const READINGS: Reading[] = SIGNALS.flatMap((signal) => {
  const plain: Reading = {
    name: signal.name,
    values: new Map(every.filter((r) => Number.isFinite(signal.of(r))).map((r) => [r, signal.of(r)])),
  };

  if (signal.flag) {
    return [plain];
  }

  return [
    plain,
    { name: `${signal.name}: top tenth`, values: tenth(every, signal.of, true) },
    { name: `${signal.name}: bottom tenth`, values: tenth(every, signal.of, false) },
  ];
});

/**
 * A reading and the miss, each taken from its slate's average over the
 * rows that have the reading.
 */
function centred(reading: Reading): Map<Row, { x: number; y: number }> {
  const out = new Map<Row, { x: number; y: number }>();

  const have = [...reading.values.keys()].filter((r) => Number.isFinite(missFor(r)));

  for (const slate of groupBy(have, slateKey)) {
    const mx = mean(slate.map((r) => reading.values.get(r)!));
    const my = mean(slate.map((r) => missFor(r)));

    for (const r of slate) {
      out.set(r, { x: reading.values.get(r)! - mx, y: missFor(r) - my });
    }
  }

  return out;
}

/* ---------- the scan ---------- */

interface Find {
  reading: Reading;
  slice: Slice;
  effect: Effect;
  /** the slope times a typical move of the signal in the slice, in points */
  typical: number;
  bySeason: number[];
  q: number;
}

const finds: Find[] = [];
const centredOf = new Map<Reading, Map<Row, { x: number; y: number }>>();

for (const reading of READINGS) {
  const c = centred(reading);

  centredOf.set(reading, c);

  for (const slice of SLICES) {
    const rows = [...c.keys()].filter(slice.keep);

    if (rows.length < 150) {
      continue;
    }

    const obs = rows.map((r) => ({ ...c.get(r)!, cluster: weekKey(r) }));
    const effect = clusteredSlope(obs);

    if (!Number.isFinite(effect.z)) {
      continue;
    }

    finds.push({
      reading,
      slice,
      effect,
      typical: effect.slope * sd(obs.map((o) => o.x)),
      bySeason: SEASONS.map((s) => clusteredSlope(obs.filter((_, i) => rows[i]!.season === s)).slope),
      q: NaN,
    });
  }
}

adjustedP(finds.map((f) => f.effect.p)).forEach((q, i) => {
  finds[i]!.q = q;
});

const line: (r: Row) => number = (r) => r.line;

function pairs(rows: Row[], of: (r: Row) => number): number {
  const tally = emptyTally();

  for (const slate of groupBy(rows, slateKey)) {
    addPairs(tally, slate.map((r) => ({ predicted: of(r), actual: r.actual })));
  }

  return pairRate(tally, "all");
}

/** the slope fitted on two seasons, the line corrected with it in the third */
function heldOut(find: Find): { gains: number[]; ses: number[] } {
  const c = centredOf.get(find.reading)!;
  const gains: number[] = [];
  const ses: number[] = [];

  for (const held of SEASONS) {
    const train = [...c.keys()].filter((r) => r.season !== held && find.slice.keep(r));
    const slope = clusteredSlope(train.map((r) => ({ ...c.get(r)!, cluster: weekKey(r) }))).slope;
    const fixed = (r: Row) => r.line + (c.has(r) && find.slice.keep(r) ? slope * c.get(r)!.x : 0);
    const test = every.filter((r) => r.season === held);
    const gaps = groupBy(test, weekKey).map((w) => pairs(w, fixed) - pairs(w, line)).filter(Number.isFinite);

    gains.push(pairs(test, fixed) - pairs(test, line));
    ses.push(standardError(gaps));
  }

  return { gains, ses };
}

const signs = (xs: number[]) => xs.map((x) => (Number.isFinite(x) ? (x > 0 ? "+" : "-") : "?")).join(" ");
const sameSign = (xs: number[]) => xs.every((x) => x > 0) || xs.every((x) => x < 0);

console.log(`${finds.length} tests: ${READINGS.length} readings of ${SIGNALS.length} signals in up to ${SLICES.length} slices`);

const kept = finds.filter((f) => f.q < RATE).sort((a, b) => Math.abs(b.effect.z) - Math.abs(a.effect.z));

console.log(`\n=== finds at a false find rate of ${pct(RATE)}: ${kept.length} ===\n`);
console.log(`  ${"signal".padEnd(44)} ${"slice".padEnd(14)} ${"rows".padStart(5)}  typical  ${"slope (se)".padStart(15)}      z   adj p   seasons   held out pairs: 2024   2025   2026   mean`);

for (const f of kept.slice(0, SHOW)) {
  const { gains } = heldOut(f);

  console.log(`  ${f.reading.name.padEnd(44)} ${f.slice.name.padEnd(14)} ${String(f.effect.n).padStart(5)}  ` +
    `${pts(f.typical).padStart(7)}  ${`${pts(f.effect.slope, 3)} (${f.effect.se.toFixed(3)})`.padStart(15)}  ` +
    `${pts(f.effect.z, 1).padStart(5)}  ${f.q.toFixed(3).padStart(6)}   ${signs(f.bySeason).padEnd(7)}   ` +
    `               ${gains.map((g) => pts(g * 100).padStart(6)).join(" ")}  ${pts(mean(gains) * 100).padStart(6)}`);
}

if (kept.length > SHOW) {
  console.log(`  (${kept.length - SHOW} more, weaker; --show ${kept.length} prints them)`);
}

/* ---------- the pooled answer for each signal, find or not ---------- */

console.log("\n=== every signal on all rows, find or not ===\n");
console.log(`  ${"signal".padEnd(34)} ${"rows".padStart(5)}  typical  ${"slope (se)".padStart(15)}      z   adj p   seasons   smallest typical effect it could have seen`);

for (const signal of SIGNALS) {
  const f = finds.find((x) => x.reading.name === signal.name && x.slice.name === "all");

  if (!f) {
    continue;
  }

  // two standard errors, in points for a typical move of the signal
  const floor = Math.abs(f.typical / f.effect.z) * 2;

  console.log(`  ${signal.name.padEnd(34)} ${String(f.effect.n).padStart(5)}  ${pts(f.typical).padStart(7)}  ` +
    `${`${pts(f.effect.slope, 3)} (${f.effect.se.toFixed(3)})`.padStart(15)}  ${pts(f.effect.z, 1).padStart(5)}  ` +
    `${f.q.toFixed(3).padStart(6)}   ${signs(f.bySeason).padEnd(7)}   ${floor.toFixed(2)} points`);
}

/* ---------- the finds that hold ---------- */

const holding = kept
  .filter((f) => sameSign(f.bySeason))
  .map((f) => ({ f, ...heldOut(f) }))
  .filter(({ gains }) => mean(gains) > 0 && gains.filter((g) => g > 0).length >= 2);

console.log(`\n=== finds with one sign in all three seasons and a held out gain in two or more: ${holding.length} ===\n`);

for (const { f, gains, ses } of holding.sort((a, b) => mean(b.gains) - mean(a.gains)).slice(0, 25)) {
  console.log(`  ${f.reading.name} in ${f.slice.name}: ${pts(f.typical)} points for a typical move, ` +
    `held out pairs ${gains.map((g, i) => `${pts(g * 100)} (${(ses[i]! * 100).toFixed(2)})`).join(", ")}, mean ${pts(mean(gains) * 100)}`);
}

/* ---------- the scan as a method, held out ---------- */

/**
 * The finds above were chosen with all three seasons in view, so their
 * held out gains flatter them a little. This runs the whole procedure the
 * way it would have to be used: scan two seasons, keep the readings that
 * pass on all rows at the same false find rate, fit them together, and
 * correct the third season's line with the result.
 */
const { fitRidge } = await import("../src/backtest/ridge.js");

console.log("\n=== the scan as a method: found on two seasons, used on the third ===\n");

const missOf = new Map<Row, number>();

for (const slate of groupBy(every.filter((r) => Number.isFinite(missFor(r))), slateKey)) {
  const m = mean(slate.map((r) => missFor(r)));

  for (const r of slate) {
    missOf.set(r, missFor(r) - m);
  }
}

const nestedGains: number[] = [];

for (const held of SEASONS) {
  const train = every.filter((r) => r.season !== held && missOf.has(r));
  const tests = READINGS.map((reading) => {
    const c = centredOf.get(reading)!;
    const rows = train.filter((r) => c.has(r));

    return { reading, effect: clusteredSlope(rows.map((r) => ({ ...c.get(r)!, cluster: weekKey(r) }))) };
  }).filter((t) => Number.isFinite(t.effect.z));
  const qs = adjustedP(tests.map((t) => t.effect.p));
  const chosen = tests.filter((_, i) => qs[i]! < RATE).map((t) => t.reading);

  if (chosen.length === 0) {
    console.log(`  ${held}: nothing passed on the other two seasons`);
    nestedGains.push(0);
    continue;
  }

  const column = (r: Row) => chosen.map((reading) => centredOf.get(reading)!.get(r)?.x ?? 0);
  const scale = chosen.map((_, j) => sd(train.map((r) => column(r)[j]!)) || 1);
  const scaled = (r: Row) => column(r).map((v, j) => v / scale[j]!);
  const w = fitRidge(train.map(scaled), train.map((r) => missOf.get(r)!), 50);
  const fixed = (r: Row) => r.line + scaled(r).reduce((sum, v, j) => sum + v * w[j]!, 0);
  const test = every.filter((r) => r.season === held);
  const gaps = groupBy(test, weekKey).map((wk) => pairs(wk, fixed) - pairs(wk, line)).filter(Number.isFinite);
  const gain = pairs(test, fixed) - pairs(test, line);
  const shippedLine = (r: Row) => blendPoints(r.ours, r.sleeper, SHIPPED);

  nestedGains.push(gain);
  console.log(`  ${held}: ${pts(gain * 100)} points of pair accuracy on the scanned line (se over weeks ${(standardError(gaps) * 100).toFixed(2)}, ` +
    `ahead in ${gaps.filter((g) => g > 0).length} weeks, behind in ${gaps.filter((g) => g < 0).length}); ` +
    `${pct(pairs(test, fixed))} against ${pct(pairs(test, shippedLine))} for the 0.8 line; ` +
    `average miss ${mean(test.map((r) => Math.abs(fixed(r) - r.actual))).toFixed(2)} against ${mean(test.map((r) => Math.abs(r.line - r.actual))).toFixed(2)}`);
  console.log(`        kept: ${chosen.map((reading, j) => `${reading.name} ${pts(w[j]!)}`).join("; ")}`);
}

console.log(`\n  mean gain ${pts(mean(nestedGains) * 100)}`);
