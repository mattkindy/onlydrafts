/**
 * How much room there is above the weekly line.
 *
 * Pair accuracy has a ceiling well short of 100%, because most of one
 * week's score is luck no line can know. This puts three lines that cheat
 * beside the shipped one, on the same rows, to show where the room is:
 *
 *   - his average over the rest of this season, the weeks before and after
 *     with the scored week left out: what a line would say if it knew
 *     exactly how good his season was, and nothing about this week;
 *   - the points his workload in the scored week was worth at league rates
 *     (ffopportunity's expected points: every target, carry and pass priced
 *     by where on the field it came): what a line would say if it knew his
 *     exact workload in advance, and nothing about what he did with it;
 *   - both together, half each.
 *
 * None of these can be built before kickoff. They say how much of the miss
 * is not knowing the player's level, how much is not knowing his workload
 * that week, and how much is what he did with it.
 *
 * Run: npx tsx scripts/lineCeiling.ts
 * Needs data/raw/ep_weekly_{season}.csv from ffverse/ffopportunity.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { addPairs, emptyTally, pairRate } from "../src/backtest/pairs.js";
import { parseCsv } from "../src/data/csv.js";
import { blendPoints } from "../src/features/sleeperBlend.js";
import {
  BLEND_POSITIONS as POSITIONS,
  BLEND_SEASONS as SEASONS,
  loadBlendRows,
  type BlendRow,
} from "./blendRows.js";

const ROOT = join(import.meta.dirname, "..");
const SHIPPED = 0.8;

interface Row extends BlendRow {
  /** his average in his other games this season, NaN with fewer than three */
  restOfSeason: number;
  /** what this week's workload was worth at league rates */
  workload: number;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = (n: number) => (Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "–");

const games = new Map<string, { week: number; expected: number; scored: number }[]>();

for (const season of SEASONS) {
  for (const row of parseCsv(readFileSync(join(ROOT, `data/raw/ep_weekly_${season}.csv`), "utf8"))) {
    const key = `${season}|${row["player_id"]}`;
    const num = (name: string) => Number(row[name] ?? 0) || 0;

    if (!games.has(key)) {
      games.set(key, []);
    }

    games.get(key)!.push({
      week: Number(row["week"]),
      expected: num("total_fantasy_points_exp") - 0.5 * num("receptions_exp"),
      scored: num("total_fantasy_points") - 0.5 * num("receptions"),
    });
  }
}

const { rows: blendRows } = await loadBlendRows();
const every: Row[] = blendRows.map((r) => {
  const all = games.get(`${r.season}|${r.playerId}`) ?? [];
  const others = all.filter((g) => g.week !== r.week);
  const now = all.find((g) => g.week === r.week);

  return {
    ...r,
    restOfSeason: others.length >= 3 ? mean(others.map((g) => g.scored)) : NaN,
    workload: now ? now.expected : NaN,
  };
});

const rows = every.filter((r) => Number.isFinite(r.restOfSeason) && Number.isFinite(r.workload));

function pairs(at: Row[], line: (r: Row) => number): number {
  const tally = emptyTally();
  const slates = new Map<string, Row[]>();

  for (const r of at) {
    const key = `${r.season}|${r.week}|${r.position}`;

    slates.set(key, [...(slates.get(key) ?? []), r]);
  }

  for (const slate of slates.values()) {
    addPairs(tally, slate.map((r) => ({ predicted: line(r), actual: r.actual })));
  }

  return pairRate(tally, "all");
}

const LINES: [string, (r: Row) => number][] = [
  ["the 0.8 line", (r) => blendPoints(r.ours, r.sleeper, SHIPPED)],
  ["knowing his season", (r) => r.restOfSeason],
  ["knowing his workload this week", (r) => r.workload],
  ["knowing both", (r) => 0.5 * r.restOfSeason + 0.5 * r.workload],
];

console.log(`${rows.length} of ${every.length} rows have both cheating lines (three other games this season and a workload row)\n`);
console.log(`  ${"line".padEnd(32)}` + SEASONS.map((s) => String(s).padStart(8)).join("") + "   pooled" +
  POSITIONS.map((p) => p.padStart(8)).join(""));

for (const [name, line] of LINES) {
  console.log(`  ${name.padEnd(32)}` +
    SEASONS.map((s) => pct(pairs(rows.filter((r) => r.season === s), line)).padStart(8)).join("") +
    `   ${pct(pairs(rows, line)).padStart(6)}` +
    POSITIONS.map((p) => pct(pairs(rows.filter((r) => r.position === p), line)).padStart(8)).join(""));
}
