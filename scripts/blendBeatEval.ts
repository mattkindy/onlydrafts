/**
 * Whether anything beats the shipped weekly line: 0.8 of Sleeper's number
 * and 0.2 of ours.
 *
 * The rows are blendWeightEval's (see blendRows.ts): 2024 to 2026, every
 * quarterback, back, receiver and tight end Sleeper projected with a line
 * of five points or more. Each way of combining the two lines is fitted on
 * two seasons and scored on the third, so no season is scored by a fit that
 * saw it. 2026 is scored by a fit on 2024 and 2025 only, which is the test
 * the live site would have faced.
 *
 * The ways tried:
 *   1. one weight for weeks 1 to 4 and another after;
 *   2. a weight per position;
 *   3. a weight per position and stretch of season;
 *   4. a weight by how many of this season's games he has played;
 *   5. a weight by how far Sleeper's number moved since his last week;
 *   6. a weight by the size of the line;
 *   7. the blend taken on the log of each line, not the points;
 *   8. a linear fit with the two lines and where they disagree, by week,
 *      position, games played, Sleeper's move and projected volume;
 *   9. a boosted tree fitted to what the 0.8 line missed;
 *  10. a ridge per position fitted to what the 0.8 line missed, on every
 *      input the weekly model has, at two strengths of penalty.
 *
 * Pair accuracy is every two players at a position in a week. A gain is
 * against 0.8 on the same rows, with its standard error over the weeks.
 *
 * Run: npx tsx scripts/blendBeatEval.ts
 * Needs data/raw/games.csv and the stat files, which fetchData downloads.
 */

import { fitGbm, predictGbm } from "../src/backtest/gbm.js";
import { addPairs, emptyTally, pairRate } from "../src/backtest/pairs.js";
import { fitRidge } from "../src/backtest/ridge.js";
import { blendPoints } from "../src/features/sleeperBlend.js";
import {
  BLEND_POSITIONS as POSITIONS,
  BLEND_SEASONS as SEASONS,
  loadBlendRows,
  type BlendRow as Row,
} from "./blendRows.js";

const SHIPPED = 0.8;
const EARLY = 4;
const SWEEP = Array.from({ length: 21 }, (_, i) => i / 20);

/* ---------- small sums ---------- */

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = (n: number) => (Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "–");
const pts = (n: number) => (Number.isFinite(n) ? `${n >= 0 ? "+" : ""}${(n * 100).toFixed(2)}` : "–");
const fixed = (n: number, places = 2) => (Number.isFinite(n) ? n.toFixed(places) : "–");

function standardError(xs: number[]): number {
  const m = mean(xs);

  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)) / Math.max(1, xs.length - 1));
}

const slateKey = (r: Row) => `${r.season}|${r.week}|${r.position}`;
const weekKey = (r: Row) => `${r.season}|${r.week}`;

/** rows grouped by a key, in first-seen order */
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

/** a prediction for every row, in the order given */
type Line = (r: Row) => number;

function pairs(rows: Row[], line: Line): number {
  const tally = emptyTally();

  for (const slate of groupBy(rows, slateKey)) {
    addPairs(tally, slate.map((r) => ({ predicted: line(r), actual: r.actual })));
  }

  return pairRate(tally, "all");
}

const shipped: Line = (r) => blendPoints(r.ours, r.sleeper, SHIPPED);

/* ---------- the ways of combining ---------- */

/**
 * A weight per group, picked on the training rows by trying each weight in
 * turn for one group with the others held, twice round. Groups that split a
 * slate are scored on the whole slate, so a pair across two groups counts.
 */
function groupWeights(train: Row[], groupOf: (r: Row) => string): Line {
  const groups = [...new Set(train.map(groupOf))].sort();
  const weights = new Map(groups.map((g) => [g, SHIPPED]));
  const line: Line = (r) => blendPoints(r.ours, r.sleeper, weights.get(groupOf(r)) ?? SHIPPED);

  for (let pass = 0; pass < 2; pass++) {
    for (const group of groups) {
      // only the slates this group is in can move
      const touched = new Set(train.filter((r) => groupOf(r) === group).map(slateKey));
      const rows = train.filter((r) => touched.has(slateKey(r)));
      let best = { w: weights.get(group)!, rate: pairs(rows, line) };

      for (const w of SWEEP) {
        weights.set(group, w);

        const rate = pairs(rows, line);

        // ties go to the weight nearer the shipped one
        if (rate > best.rate + 1e-12 ||
          (Math.abs(rate - best.rate) <= 1e-12 && Math.abs(w - SHIPPED) < Math.abs(best.w - SHIPPED))) {
          best = { w, rate };
        }
      }

      weights.set(group, best.w);
    }
  }

  const fitted = new Map(weights);

  return Object.assign((r: Row) => blendPoints(r.ours, r.sleeper, fitted.get(groupOf(r)) ?? SHIPPED), {
    describe: () => groups.map((g) => `${g} ${fitted.get(g)!.toFixed(2)}`).join(", "),
  });
}

const stretchOf = (r: Row) => (r.week <= EARLY ? `weeks 1-${EARLY}` : `weeks ${EARLY + 1} on`);

function gamesOf(r: Row): string {
  if (!r.fromRidge) {
    return "a: no row this season";
  }

  return r.gamesBehind <= 1 ? "b: 0-1 games" : r.gamesBehind <= 3 ? "c: 2-3 games" : "d: 4 or more";
}

function moveOf(r: Row): string {
  if (!Number.isFinite(r.sleeperBefore)) {
    return "a: first week";
  }

  const move = Math.abs(r.sleeper - r.sleeperBefore);

  return move < 1.5 ? "b: under 1.5" : move < 3 ? "c: 1.5-3" : "d: 3 or more";
}

function sizeOf(r: Row): string {
  const line = shipped(r);

  return line < 9 ? "a: under 9" : line < 13 ? "b: 9-13" : line < 17 ? "c: 13-17" : "d: 17 or more";
}

/** the blend taken on the log of each line */
function logBlend(train: Row[]): Line & { describe: () => string } {
  const at = (w: number): Line => (r) =>
    Math.exp((1 - w) * Math.log(Math.max(0.5, r.ours)) + w * Math.log(Math.max(0.5, r.sleeper)));
  let best = { w: SHIPPED, rate: -1 };

  for (const w of SWEEP) {
    const rate = pairs(train, at(w));

    if (rate > best.rate) {
      best = { w, rate };
    }
  }

  return Object.assign(at(best.w), { describe: () => `weight ${best.w.toFixed(2)}` });
}

/** what the linear fit reads for each row */
function stackFeatures(r: Row): number[] {
  const gap = r.sleeper - r.ours;
  const moved = Number.isFinite(r.sleeperBefore) ? r.sleeper - r.sleeperBefore : 0;
  const ourMove = Number.isFinite(r.oursBefore) ? r.ours - r.oursBefore : 0;
  const volumeGap = r.fromRidge
    ? (r.position === "RB" ? r.sleeperCarries - r.oursCarries : 0) +
      (r.position === "QB" ? 0 : r.sleeperTargets - r.oursTargets)
    : 0;

  return [
    r.ours,
    r.sleeper,
    gap * (r.week <= EARLY ? 1 : 0),
    gap * (r.fromRidge ? 0 : 1),
    gap * (r.fromRidge && r.gamesBehind <= 1 ? 1 : 0),
    gap * (r.position === "QB" ? 1 : 0),
    gap * (r.position === "RB" ? 1 : 0),
    gap * (r.position === "TE" ? 1 : 0),
    moved,
    gap * (Math.abs(moved) >= 3 ? 1 : 0),
    ourMove,
    volumeGap,
  ];
}

const STACK_NAMES = [
  "ours", "Sleeper", "gap, weeks 1-4", "gap, no row this season", "gap, 0-1 games",
  "gap, QB", "gap, RB", "gap, TE", "Sleeper's move", "gap, Sleeper moved 3+", "our move", "volume gap",
];

/**
 * Least squares on the actual points, with every column and the target
 * taken from its slate's average first: only the order inside a slate is
 * scored, so a week's or a position's level is not the fit's to learn.
 */
function demeaned(rows: Row[], columns: (r: Row) => number[], target: (r: Row) => number) {
  const X: number[][] = [];
  const y: number[] = [];

  for (const slate of groupBy(rows, slateKey)) {
    const cols = slate.map(columns);
    const means = cols[0]!.map((_, j) => mean(cols.map((c) => c[j]!)));
    const t = slate.map(target);
    const tMean = mean(t);

    cols.forEach((c, i) => {
      X.push(c.map((v, j) => v - means[j]!));
      y.push(t[i]! - tMean);
    });
  }

  return { X, y };
}

/**
 * The same centring when a fit is used: a row's columns less the average
 * of the rows in its slate that the fit reads. Those are other players'
 * numbers from the same week, all known before kickoff.
 */
function centring(columns: (r: Row) => number[], reads: (r: Row) => boolean = () => true) {
  const means = new Map<string, number[]>();

  for (const slate of groupBy(every.filter(reads), slateKey)) {
    const cols = slate.map(columns);

    means.set(slateKey(slate[0]!), cols[0]!.map((_, j) => mean(cols.map((c) => c[j]!))));
  }

  return (r: Row): number[] => {
    const m = means.get(slateKey(r))!;

    return columns(r).map((v, j) => v - m[j]!);
  };
}

/** the 0.8 line's average over each slate, so a centred fit keeps the week's level */
const shippedLevel = (() => {
  let levels: Map<string, number> | undefined;

  return (r: Row): number => {
    levels ??= new Map(groupBy(every, slateKey).map((slate) =>
      [slateKey(slate[0]!), mean(slate.map(shipped))]));

    return levels.get(slateKey(r))!;
  };
})();

function stacked(train: Row[]): Line & { describe: () => string } {
  const { X, y } = demeaned(train, stackFeatures, (r) => r.actual);
  const w = fitRidge(X, y, 50);
  const centred = centring(stackFeatures);
  const line: Line = (r) => shippedLevel(r) + centred(r).reduce((sum, v, j) => sum + v * w[j]!, 0);

  return Object.assign(line, {
    describe: () => w.map((v, j) => `${STACK_NAMES[j]} ${v.toFixed(2)}`).join(", "),
  });
}

const POSITION_CODE: Record<string, number> = { QB: 0, RB: 1, WR: 2, TE: 3 };

function treeFeatures(r: Row): number[] {
  return [
    shipped(r),
    r.sleeper - r.ours,
    r.week,
    POSITION_CODE[r.position]!,
    r.fromRidge ? r.gamesBehind : -1,
    Number.isFinite(r.sleeperBefore) ? r.sleeper - r.sleeperBefore : 0,
    Number.isFinite(r.oursBefore) ? r.ours - r.oursBefore : 0,
    Number.isFinite(r.last4) ? r.last4 - r.ours : 0,
    r.sleeperTargets,
    r.sleeperCarries,
  ];
}

/**
 * A boosted tree on what the 0.8 line missed, the miss taken from its
 * slate's average. The tree reads each row's own numbers, not centred
 * ones, so a split means the same when it is fitted and when it is used.
 */
function boosted(train: Row[]): Line & { describe: () => string } {
  const X: number[][] = [];
  const y: number[] = [];

  for (const slate of groupBy(train, slateKey)) {
    const misses = slate.map((r) => r.actual - shipped(r));
    const level = mean(misses);

    slate.forEach((r, i) => {
      X.push(treeFeatures(r));
      y.push(misses[i]! - level);
    });
  }

  const model = fitGbm(X, y, { trees: 120, depth: 3, rate: 0.05, minLeaf: 150 });
  const line: Line = (r) => shipped(r) + predictGbm(model, treeFeatures(r)) - model.base;

  return Object.assign(line, { describe: () => "120 trees, depth 3, 150 rows per leaf at least" });
}

/** every input the weekly model has, for a row on the ridge */
function inputsOf(r: Row): number[] {
  const e = r.example!;

  return [
    r.sleeper,
    r.ours,
    r.sleeperTargets,
    r.sleeperCarries,
    e.last4,
    e.seasonPpg,
    e.prevPpg,
    e.snapRecent,
    e.oppIndex,
    e.home ? 1 : 0,
    e.impliedTotal,
    e.spread,
    e.targetsRecent,
    e.carriesRecent,
    e.airYardsRecent,
    e.targetsExpected,
    e.carriesExpected,
    e.targetShareRecent,
    e.backfieldShareRecent,
    e.receptionsRecent,
    e.recYdsRecent,
    e.rushYdsRecent,
    e.gamesMissedRecent,
    e.absenceShare,
    e.qbAbsenceShare,
    e.questionable ? 1 : 0,
    e.limitedPractice ? 1 : 0,
    e.depthKnown && e.depthRank === 1 ? 1 : 0,
    e.depthKnown && e.depthRank >= 3 ? 1 : 0,
    Math.min(e.gamesBehind, 4),
    e.passTendency,
  ];
}

/** a ridge per position on what the 0.8 line missed, for rows on the ridge */
function missRidge(lambda: number) {
  return (train: Row[]): Line & { describe: () => string } => {
    const fits = new Map<string, { w: number[]; scale: number[] }>();

    for (const position of POSITIONS) {
      const rows = train.filter((r) => r.position === position && r.example);
      const { X, y } = demeaned(rows, inputsOf, (r) => r.actual - shipped(r));
      // each column on one scale, so one penalty means the same for all
      const scale = X[0]!.map((_, j) => Math.sqrt(mean(X.map((x) => x[j]! ** 2))) || 1);
      const w = fitRidge(X.map((x) => x.map((v, j) => v / scale[j]!)), y, lambda);

      fits.set(position, { w, scale });
    }

    const centred = centring(inputsOf, (r) => r.example !== undefined);
    const line: Line = (r) => {
      const fit = fits.get(r.position);

      if (!r.example || !fit) {
        return shipped(r);
      }

      return shipped(r) + centred(r).reduce((sum, v, j) => sum + (v / fit.scale[j]!) * fit.w[j]!, 0);
    };

    return Object.assign(line, { describe: () => `penalty ${lambda}` });
  };
}

/* ---------- scoring ---------- */

interface Way {
  name: string;
  fit: (train: Row[]) => Line & { describe?: () => string };
}

const WAYS: Way[] = [
  { name: "1. by stretch of season", fit: (t) => groupWeights(t, stretchOf) },
  { name: "2. by position", fit: (t) => groupWeights(t, (r) => r.position) },
  { name: "3. by position and stretch", fit: (t) => groupWeights(t, (r) => `${r.position} ${stretchOf(r)}`) },
  { name: "4. by games played", fit: (t) => groupWeights(t, gamesOf) },
  { name: "5. by Sleeper's move", fit: (t) => groupWeights(t, moveOf) },
  { name: "6. by size of line", fit: (t) => groupWeights(t, sizeOf) },
  { name: "7. on the log of each line", fit: logBlend },
  { name: "8. linear fit", fit: stacked },
  { name: "9. boosted tree on the miss", fit: boosted },
  { name: "10a. ridge on the miss, light", fit: missRidge(100) },
  { name: "10b. ridge on the miss, heavy", fit: missRidge(2000) },
];

const { rows: every, notes } = await loadBlendRows();

for (const note of notes) {
  console.log(note);
}

console.log(`\n0.8 line, pairs by season: ` +
  SEASONS.map((s) => `${s} ${pct(pairs(every.filter((r) => r.season === s), shipped))}`).join(", "));

interface Score {
  season: number;
  gain: number;
  se: number;
  ahead: number;
  behind: number;
  mae: number;
  maeShipped: number;
  fitted: string;
}

const results = new Map<string, Score[]>();

for (const way of WAYS) {
  const scores: Score[] = [];

  for (const held of SEASONS) {
    const train = every.filter((r) => r.season !== held);
    const test = every.filter((r) => r.season === held);
    const line = way.fit(train);
    const weeks = groupBy(test, weekKey);
    const gaps = weeks.map((w) => pairs(w, line) - pairs(w, shipped)).filter(Number.isFinite);

    scores.push({
      season: held,
      gain: pairs(test, line) - pairs(test, shipped),
      se: standardError(gaps),
      ahead: gaps.filter((g) => g > 0).length,
      behind: gaps.filter((g) => g < 0).length,
      mae: mean(test.map((r) => Math.abs(line(r) - r.actual))),
      maeShipped: mean(test.map((r) => Math.abs(shipped(r) - r.actual))),
      fitted: line.describe?.() ?? "",
    });
  }

  results.set(way.name, scores);
}

console.log("\n=== gain in pairs against the 0.8 line, each season scored by a fit on the other two ===\n");
console.log(`  ${"way".padEnd(30)}` + SEASONS.map((s) => `${s} gain (se) weeks +/-`.padStart(28)).join("") + "   mean gain");

for (const way of WAYS) {
  const scores = results.get(way.name)!;
  const cells = scores.map((s) =>
    `${pts(s.gain)} (${pts(s.se).replace("+", "")}) ${s.ahead}/${s.behind}`.padStart(28)).join("");

  console.log(`  ${way.name.padEnd(30)}${cells}   ${pts(mean(scores.map((s) => s.gain))).padStart(8)}`);
}

console.log("\n=== average miss in points per player-week (0.8 line in brackets) ===\n");

for (const way of WAYS) {
  const scores = results.get(way.name)!;

  console.log(`  ${way.name.padEnd(30)}` +
    scores.map((s) => `${s.season} ${fixed(s.mae)} (${fixed(s.maeShipped)})`.padStart(22)).join(""));
}

console.log("\n=== what each fit chose, for 2026 (fitted on 2024 and 2025) ===\n");

for (const way of WAYS) {
  console.log(`  ${way.name}: ${results.get(way.name)!.find((s) => s.season === 2026)!.fitted}`);
}

console.log(`\n  positions: ${POSITIONS.join(", ")}`);
