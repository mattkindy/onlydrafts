/**
 * Whether a second published projection, ESPN's, adds to the weekly line.
 *
 * The shipped line is 0.8 of Sleeper's number and 0.2 of ours. The blend
 * benches found nothing in our own inputs that beats it, so this asks for
 * a source neither line reads. ESPN publishes a projected stat line for
 * every player and week, past seasons included, and fetchEspnProjections
 * stores it. Here it is scored at half a point per catch, the same as the
 * other two.
 *
 * The rows are blendRows.ts's: 2024 to 2026, a line of five points or more.
 * A row ESPN has no line for takes Sleeper's number in ESPN's place, so
 * every row is scored and a mix never compares a three-way number with a
 * two-way one on different scales. ESPN's level at each position is set to
 * Sleeper's first, on the fitting seasons, for the same reason.
 *
 * Every mix is picked on two seasons and scored on the third.
 *
 * Run: npx tsx scripts/thirdSourceEval.ts
 * Needs data/curated/espnWeekly.csv, which fetchEspnProjections writes.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { addPairs, emptyTally, pairRate } from "../src/backtest/pairs.js";
import { parseCsv } from "../src/data/csv.js";
import { espnKey, espnPointsUnder, loadEspnWeekly } from "../src/data/espnProjections.js";
import { bestMix, type MixEntry } from "../src/features/mixWeights.js";
import { blendPoints } from "../src/features/sleeperBlend.js";
import { presets } from "../src/scoring/fantasyPoints.js";
import {
  BLEND_POSITIONS as POSITIONS,
  BLEND_SEASONS as SEASONS,
  loadBlendRows,
  type BlendRow,
} from "./blendRows.js";

const SHIPPED = 0.8;
const EARLY = 4;
/** shares in twentieths: ours, Sleeper, ESPN */
const STEPS = 20;

interface Row extends BlendRow {
  /** ESPN's points at half a point per catch, NaN where it has no line */
  espnRaw: number;
  /** ESPN at Sleeper's level for the position, Sleeper's number where ESPN has none */
  espn: number;
}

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

type Line = (r: Row) => number;

function pairs(rows: Row[], line: Line, gap = "all"): number {
  const tally = emptyTally();

  for (const slate of groupBy(rows, slateKey)) {
    addPairs(tally, slate.map((r) => ({ predicted: line(r), actual: r.actual })));
  }

  return pairRate(tally, gap);
}

const shipped: Line = (r) => blendPoints(r.ours, r.sleeper, SHIPPED);
const mixOf = (w: number[]): Line => (r) => w[0]! * r.ours + w[1]! * r.sleeper + w[2]! * r.espn;

/* ---------- the rows ---------- */

const { rows: blendRows, notes } = await loadBlendRows();
const espn = await loadEspnWeekly();

for (const note of notes) {
  console.log(note);
}

const every: Row[] = blendRows.map((r) => {
  const projection = espn.get(espnKey(r.season, r.week, r.playerId));

  return { ...r, espnRaw: projection ? espnPointsUnder(projection, presets.half) : NaN, espn: NaN };
});

/**
 * ESPN's number moved to Sleeper's level at each position, with the move
 * measured on the rows given. The move is one number per position, so it
 * changes no order among the rows ESPN projects.
 */
function levelled(rows: Row[], fitOn: Row[]): Row[] {
  const shift = new Map(POSITIONS.map((p) => {
    const both = fitOn.filter((r) => r.position === p && Number.isFinite(r.espnRaw));

    return [p, mean(both.map((r) => r.sleeper - r.espnRaw))];
  }));

  return rows.map((r) => ({
    ...r,
    espn: Number.isFinite(r.espnRaw) ? r.espnRaw + (shift.get(r.position) ?? 0) : r.sleeper,
  }));
}

/* ---------- 1. how much ESPN covers, and how it does alone ---------- */

console.log("\n=== 1. ESPN alone, on the rows it has a line for ===\n");
console.log("  season   rows   with an ESPN line      ours   Sleeper    ESPN   0.8 line   ESPN less scored: QB    RB    WR    TE");

for (const season of SEASONS) {
  const rows = every.filter((r) => r.season === season);
  const has = levelled(rows.filter((r) => Number.isFinite(r.espnRaw)), []);
  const bias = POSITIONS.map((p) =>
    fixed(mean(has.filter((r) => r.position === p).map((r) => r.espnRaw - r.actual)), 1).padStart(5)).join(" ");

  console.log(`  ${String(season).padEnd(8)} ${String(rows.length).padStart(4)}   ` +
    `${`${has.length} (${pct(has.length / rows.length)})`.padStart(17)}   ` +
    `${pct(pairs(has, (r) => r.ours)).padStart(7)}   ${pct(pairs(has, (r) => r.sleeper)).padStart(7)}   ` +
    `${pct(pairs(has, (r) => r.espnRaw)).padStart(5)}   ${pct(pairs(has, shipped)).padStart(8)}                     ${bias}`);
}

const hasAll = every.filter((r) => Number.isFinite(r.espnRaw));
const corr = (a: number[], b: number[]) => {
  const ma = mean(a);
  const mb = mean(b);
  const cov = mean(a.map((x, i) => (x - ma) * (b[i]! - mb)));

  return cov / Math.sqrt(mean(a.map((x) => (x - ma) ** 2)) * mean(b.map((x) => (x - mb) ** 2)));
};

console.log(`\n  how alike the lines are, on ${hasAll.length} rows (correlation): ` +
  `Sleeper and ESPN ${fixed(corr(hasAll.map((r) => r.sleeper), hasAll.map((r) => r.espnRaw)), 3)}, ` +
  `ours and Sleeper ${fixed(corr(hasAll.map((r) => r.ours), hasAll.map((r) => r.sleeper)), 3)}, ` +
  `ours and ESPN ${fixed(corr(hasAll.map((r) => r.ours), hasAll.map((r) => r.espnRaw)), 3)}`);
console.log(`  each line with the points scored: ours ${fixed(corr(hasAll.map((r) => r.ours), hasAll.map((r) => r.actual)), 3)}, ` +
  `Sleeper ${fixed(corr(hasAll.map((r) => r.sleeper), hasAll.map((r) => r.actual)), 3)}, ` +
  `ESPN ${fixed(corr(hasAll.map((r) => r.espnRaw), hasAll.map((r) => r.actual)), 3)}`);

/**
 * A check that the stored line is the one from before kickoff. If ESPN
 * marked a line down once a player left a game hurt, its number would sit
 * well under Sleeper's for the players who scored next to nothing, and it
 * would look better than it was.
 */
const busts = hasAll.filter((r) => r.actual < 0.25 * shipped(r));
const rest = hasAll.filter((r) => r.actual >= 0.25 * shipped(r));
const ratio = (rows: Row[]) => mean(rows.map((r) => r.espnRaw)) / mean(rows.map((r) => r.sleeper));

console.log(`  ESPN's line over Sleeper's: ${fixed(ratio(busts), 3)} for the ${busts.length} rows that scored under a quarter of their line, ` +
  `${fixed(ratio(rest), 3)} for the other ${rest.length}`);

/* ---------- 2. the sweep between Sleeper and ESPN ---------- */

console.log("\n=== 2. pairs with ours at 0.2 and the rest split between Sleeper and ESPN ===\n");
console.log(`  ${"ESPN's share".padEnd(14)}` + SEASONS.map((s) => String(s).padStart(9)).join("") + "   pooled");

const all = levelled(every, every);

for (const share of [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8]) {
  const line = mixOf([0.2, 0.8 - share, share]);

  console.log(`  ${share.toFixed(1).padEnd(14)}` +
    SEASONS.map((s) => pct(pairs(all.filter((r) => r.season === s), line)).padStart(9)).join("") +
    `   ${pct(pairs(all, line)).padStart(6)}${share === 0 ? "   ships" : ""}`);
}

/* ---------- 3. picked on two seasons, scored on the third ---------- */

const candidates: number[][] = [];

for (let a = 0; a <= STEPS; a++) {
  for (let b = 0; a + b <= STEPS; b++) {
    candidates.push([a / STEPS, b / STEPS, (STEPS - a - b) / STEPS]);
  }
}

// the shipped mix first, so a flat curve keeps it
candidates.sort((x, y) =>
  (Math.abs(x[0]! - 0.2) + Math.abs(x[2]!)) - (Math.abs(y[0]! - 0.2) + Math.abs(y[2]!)));

interface Scored {
  name: string;
  fit: (train: Row[]) => { line: Line; says: string };
}

const WAYS: Scored[] = [
  {
    name: "three shares picked",
    fit: (train) => {
      const w = bestMix(groupBy(train, slateKey).map((slate) =>
        slate.map((r): MixEntry => ({ parts: [r.ours, r.sleeper, r.espn], actual: r.actual }))), candidates);

      return { line: mixOf(w), says: `ours ${w[0]!.toFixed(2)}, Sleeper ${w[1]!.toFixed(2)}, ESPN ${w[2]!.toFixed(2)}` };
    },
  },
  { name: "0.2 ours, 0.4 each", fit: () => ({ line: mixOf([0.2, 0.4, 0.4]), says: "fixed" }) },
  { name: "0.2 ours, 0.5 Sleeper, 0.3 ESPN", fit: () => ({ line: mixOf([0.2, 0.5, 0.3]), says: "fixed" }) },
  { name: "0.1 ours, 0.45 each", fit: () => ({ line: mixOf([0.1, 0.45, 0.45]), says: "fixed" }) },
  { name: "0.1 ours, 0.3 Sleeper, 0.6 ESPN", fit: () => ({ line: mixOf([0.1, 0.3, 0.6]), says: "fixed" }) },
  { name: "no ours, half each", fit: () => ({ line: mixOf([0, 0.5, 0.5]), says: "fixed" }) },
  { name: "ESPN in Sleeper's place", fit: () => ({ line: mixOf([0.2, 0, 0.8]), says: "fixed" }) },
];

console.log("\n=== 3. gain in pairs against the 0.8 line, each season scored by a pick on the other two ===\n");
console.log(`  ${"mix".padEnd(34)}` + SEASONS.map((s) => `${s} gain (se) weeks +/-`.padStart(28)).join("") + "   mean gain");

const picked = new Map<string, { season: number; line: Line; says: string; rows: Row[] }[]>();

for (const way of WAYS) {
  const cells: string[] = [];
  const gains: number[] = [];
  const kept: { season: number; line: Line; says: string; rows: Row[] }[] = [];

  for (const held of SEASONS) {
    // ESPN's level is set on the fitting seasons only
    const fitOn = every.filter((r) => r.season !== held);
    const train = levelled(fitOn, fitOn);
    const test = levelled(every.filter((r) => r.season === held), fitOn);
    const { line, says } = way.fit(train);
    const gaps = groupBy(test, weekKey).map((w) => pairs(w, line) - pairs(w, shipped)).filter(Number.isFinite);
    const gain = pairs(test, line) - pairs(test, shipped);

    gains.push(gain);
    kept.push({ season: held, line, says, rows: test });
    cells.push(`${pts(gain)} (${pts(standardError(gaps)).replace("+", "")}) ` +
      `${gaps.filter((g) => g > 0).length}/${gaps.filter((g) => g < 0).length}`);
  }

  picked.set(way.name, kept);
  console.log(`  ${way.name.padEnd(34)}${cells.map((c) => c.padStart(28)).join("")}   ${pts(mean(gains)).padStart(8)}`);
}

console.log("\n  what was picked: " + picked.get("three shares picked")!.map((p) => `${p.season}: ${p.says}`).join("; "));

/* ---------- 4. where the gain is ---------- */

console.log("\n=== 4. the picked mix against the 0.8 line, by position and stretch ===\n");
console.log(`  ${"".padEnd(14)}` + SEASONS.map((s) => `${s} mix / 0.8`.padStart(22)).join("") + "   average miss, mix / 0.8");

const three = picked.get("three shares picked")!;
const cuts: [string, (r: Row) => boolean][] = [
  ["all", () => true],
  ...POSITIONS.map((p): [string, (r: Row) => boolean] => [p, (r) => r.position === p]),
  [`weeks 1-${EARLY}`, (r) => r.week <= EARLY],
  [`weeks ${EARLY + 1} on`, (r) => r.week > EARLY],
];

for (const [name, keep] of cuts) {
  const cells = three.map((p) => {
    const rows = p.rows.filter(keep);

    return `${pct(pairs(rows, p.line))} / ${pct(pairs(rows, shipped))}`.padStart(22);
  }).join("");
  const rows = three.flatMap((p) => p.rows.filter(keep).map((r) => ({ r, line: p.line })));

  console.log(`  ${name.padEnd(14)}${cells}   ` +
    `${fixed(mean(rows.map(({ r, line }) => Math.abs(line(r) - r.actual))))} / ` +
    `${fixed(mean(rows.map(({ r }) => Math.abs(shipped(r) - r.actual))))}`);
}

/* ---------- 5. how far apart the two published lines are ---------- */

console.log("\n=== 5. where Sleeper and ESPN are 3 points or more apart ===\n");
console.log("  season   rows apart   share of rows   closer to the score: Sleeper / ESPN");

for (const season of SEASONS) {
  const rows = all.filter((r) => r.season === season && Number.isFinite(r.espnRaw));
  const apart = rows.filter((r) => Math.abs(r.sleeper - r.espn) >= 3);
  const sleeperCloser = apart.filter((r) => Math.abs(r.sleeper - r.actual) < Math.abs(r.espn - r.actual)).length;

  console.log(`  ${String(season).padEnd(8)} ${String(apart.length).padStart(10)}   ${pct(apart.length / rows.length).padStart(13)}   ` +
    `${sleeperCloser} (${pct(sleeperCloser / apart.length)}) / ${apart.length - sleeperCloser} (${pct(1 - sleeperCloser / apart.length)})`);
}

/* ---------- 6. FantasyPros expert rankings, where they are on disk ---------- */

/**
 * The expert consensus rank at each position, as dynastyprocess scraped it
 * each Friday. The history on disk stops in December 2024, so only weeks 4
 * to 17 of 2024 overlap these rows, and a Friday list has no players from
 * Thursday's game. One season cannot hold a pick out, so the mixes below
 * are fixed in advance and the sweep is there to show the shape.
 *
 * A rank is turned into points by handing the slate's 0.8 lines out again
 * in the experts' order, so the best-ranked player gets the highest line.
 */
const FP_FILE = join(import.meta.dirname, "..", "data/raw/fpWeekly.csv");

if (existsSync(FP_FILE)) {
  const rankOf = new Map(parseCsv(readFileSync(FP_FILE, "utf8"))
    .map((row) => [`${row["season"]}|${row["week"]}|${row["gsisId"]}|${row["position"]}`, Number(row["ecr"])]));
  const ranked = all
    .map((r) => ({ ...r, rank: rankOf.get(`${r.season}|${r.week}|${r.playerId}|${r.position}`) ?? NaN }))
    .filter((r) => Number.isFinite(r.rank));
  const experts = new Map<Row, number>();

  for (const slate of groupBy(ranked, slateKey)) {
    const lines = slate.map(shipped).sort((a, b) => b - a);

    [...slate].sort((a, b) => a.rank - b.rank).forEach((r, i) => experts.set(r, lines[i]!));
  }

  const weeks = [...new Set(ranked.map((r) => r.week))].sort((a, b) => a - b);
  const published: Line = (r) => 0.5 * r.sleeper + 0.5 * r.espn;
  const withExperts = (base: Line, share: number): Line => (r) => (1 - share) * base(r) + share * experts.get(r)!;

  console.log("\n=== 6. FantasyPros expert ranks, 2024 only ===\n");
  console.log(`  ${ranked.length} rows with a rank, weeks ${weeks[0]}-${weeks.at(-1)} of 2024 ` +
    `(${pct(ranked.length / all.filter((r) => r.season === 2024 && weeks.includes(r.week)).length)} of the rows in those weeks)`);
  console.log(`  alone: ours ${pct(pairs(ranked, (r) => r.ours))}, Sleeper ${pct(pairs(ranked, (r) => r.sleeper))}, ` +
    `ESPN ${pct(pairs(ranked, (r) => r.espn))}, experts ${pct(pairs(ranked, (r) => experts.get(r)!))}, ` +
    `0.8 line ${pct(pairs(ranked, shipped))}, Sleeper and ESPN half each ${pct(pairs(ranked, published))}`);
  console.log("\n  experts' share    with the 0.8 line    with Sleeper and ESPN half each");

  for (const share of [0, 0.2, 0.33, 0.5, 0.67, 0.8, 1]) {
    console.log(`  ${share.toFixed(2).padEnd(17)} ${pct(pairs(ranked, withExperts(shipped, share))).padStart(17)}    ` +
      `${pct(pairs(ranked, withExperts(published, share))).padStart(17)}`);
  }

  for (const [name, line] of [
    ["0.8 line and experts half each", withExperts(shipped, 0.5)],
    ["Sleeper, ESPN and experts a third each", withExperts(published, 1 / 3)],
  ] as const) {
    const gaps = groupBy(ranked, weekKey).map((w) => pairs(w, line) - pairs(w, shipped)).filter(Number.isFinite);

    console.log(`\n  ${name}: ${pts(pairs(ranked, line) - pairs(ranked, shipped))} against the 0.8 line ` +
      `(se over weeks ${pts(standardError(gaps)).replace("+", "")}, ahead in ${gaps.filter((g) => g > 0).length} weeks, ` +
      `behind in ${gaps.filter((g) => g < 0).length})`);
  }
} else {
  console.log("\n(no data/raw/fpWeekly.csv, so the FantasyPros section is left out)");
}

/* ---------- 7. the mix as it ships ---------- */

/**
 * The shipped mix reads ESPN's number as ESPN publishes it, with no move
 * to Sleeper's level, and falls back to the 0.8 line for a player ESPN has
 * no line for. Two things the sections above do not show: whether each
 * position's level is right, and whether backs, receivers and tight ends
 * are ordered against each other, which is the flex call.
 */
const asShips: Line = (r) => (Number.isFinite(r.espnRaw)
  ? 0.1 * r.ours + 0.45 * r.sleeper + 0.45 * r.espnRaw
  : shipped(r));

function flexPairs(rows: Row[], line: Line): number {
  const tally = emptyTally();

  for (const week of groupBy(rows.filter((r) => r.position !== "QB"), weekKey)) {
    addPairs(tally, week.map((r) => ({ predicted: line(r), actual: r.actual })));
  }

  return pairRate(tally, "all");
}

console.log("\n=== 7. 0.1 ours, 0.45 Sleeper, 0.45 ESPN as it ships, against the 0.8 line ===\n");
console.log("  each cell is the mix, then the 0.8 line\n");
console.log("  season   pairs at a position   flex pairs (RB, WR, TE together)       average miss   line less scored: QB              RB              WR              TE");

for (const season of [...SEASONS, 0]) {
  const rows = every.filter((r) => season === 0 || r.season === season);
  const both = (f: (line: Line) => string) => `${f(asShips)} / ${f(shipped)}`;
  const bias = POSITIONS.map((p) => both((line) =>
    fixed(mean(rows.filter((r) => r.position === p).map((r) => line(r) - r.actual)), 1))).map((s) => s.padStart(16)).join("");

  console.log(`  ${(season === 0 ? "all" : String(season)).padEnd(8)} ${both((line) => pct(pairs(rows, line))).padStart(19)}   ` +
    `${both((line) => pct(flexPairs(rows, line))).padStart(27)}   ${both((line) => fixed(mean(rows.map((r) => Math.abs(line(r) - r.actual))))).padStart(18)}   ${bias}`);
}

const shipGaps = groupBy(every, weekKey).map((w) => flexPairs(w, asShips) - flexPairs(w, shipped)).filter(Number.isFinite);

console.log(`\n  flex pairs, mix less 0.8 line by week: mean ${pts(mean(shipGaps))} (se ${pts(standardError(shipGaps)).replace("+", "")}), ` +
  `ahead in ${shipGaps.filter((g) => g > 0).length} weeks, behind in ${shipGaps.filter((g) => g < 0).length}`);
