/**
 * Whether the depth chart for the week beats the preseason one.
 *
 * From 2025 the depth chart release is dated snapshots, and the weekly
 * model used to hand every week the last chart before the opener. The
 * chart decides who takes a ruled-out teammate's work in the weekly volume
 * model (weeklyVolume.ts), and surpriseEval.ts found that channel to be
 * where our number runs ahead of the consensus. DEPTH_DATED=1 makes a week
 * read the last snapshot before each side's game instead.
 *
 * The rows are blendRows.ts's for 2025 and 2026, built once each way. Each
 * build writes its rows to a file and the compare step scores both on the
 * player-weeks they share: pair accuracy for our line alone and for 0.8 of
 * Sleeper's with 0.2 of ours, over every row and over the rows where some
 * of his position group's work was ruled out; and how well our expected
 * touches order what he got. A gain carries its standard error over weeks.
 *
 * DEPTH_FEATURES=1 also gives the weekly model the chart itself as two
 * columns, starter and third or lower, which it has and does not use.
 *
 * Run:
 *   npx tsx scripts/depthWeekEval.ts build <file>              (preseason chart)
 *   DEPTH_DATED=1 npx tsx scripts/depthWeekEval.ts build <file>
 *   npx tsx scripts/depthWeekEval.ts compare <preseason file> <dated file>
 */

import { readFileSync, writeFileSync } from "node:fs";

import { addPairs, emptyTally, pairRate } from "../src/backtest/pairs.js";
import { loadPlayerStats } from "../src/data/nflverse.js";
import { POSITION_EXTRAS } from "../src/features/fitWeeklyByPosition.js";
import { loadBlendRows } from "./blendRows.js";

const SEASONS = [2025, 2026];
const POSITIONS = ["QB", "RB", "WR", "TE"];

interface Kept {
  season: number;
  week: number;
  position: string;
  playerId: string;
  ours: number;
  sleeper: number;
  actual: number;
  touches: number;
  oursTouches: number;
  /** the share of his position group's work ruled out this week */
  absence: number;
}

const [mode, first, second] = process.argv.slice(2);

if (mode === "build" && first) {
  // DEPTH_FEATURES=1 also hands the weekly model where he is listed, as
  // starter and as third or lower, which it has columns for and does not use
  const extras = process.env["DEPTH_FEATURES"]
    ? Object.fromEntries(Object.entries(POSITION_EXTRAS).map(([position, names]) =>
      [position, [...names, "depthStarter", "depthReserve"]]))
    : POSITION_EXTRAS;
  const { rows } = await loadBlendRows(SEASONS, extras);
  const kept: Kept[] = rows.filter((r) => r.fromRidge && r.example).map((r) => ({
    season: r.season,
    week: r.week,
    position: r.position,
    playerId: r.playerId,
    ours: r.ours,
    sleeper: r.sleeper,
    actual: r.actual,
    touches: NaN,
    oursTouches: r.oursTargets + r.oursCarries,
    absence: r.example!.absenceShare,
  }));

  writeFileSync(first, JSON.stringify(kept));
  console.log(`${kept.length} rows written to ${first} (DEPTH_DATED ${process.env["DEPTH_DATED"] ? "on" : "off"}, ` +
    `DEPTH_FEATURES ${process.env["DEPTH_FEATURES"] ? "on" : "off"})`);
} else if (mode === "compare" && first && second) {
  const before = new Map((JSON.parse(readFileSync(first, "utf8")) as Kept[]).map((r) => [`${r.season}|${r.week}|${r.playerId}`, r]));
  const after = new Map((JSON.parse(readFileSync(second, "utf8")) as Kept[]).map((r) => [`${r.season}|${r.week}|${r.playerId}`, r]));
  const touchesOf = new Map<string, number>();

  for (const season of SEASONS) {
    for (const s of await loadPlayerStats(season)) {
      touchesOf.set(`${season}|${s.week}|${s.playerId}`, s.carries + s.targets);
    }
  }

  const pairs = [...before.keys()].filter((k) => after.has(k)).map((k) => {
    const b = before.get(k)!;
    const a = after.get(k)!;
    const touches = touchesOf.get(k) ?? NaN;

    return { b: { ...b, touches }, a: { ...a, touches } };
  });
  const changed = pairs.filter(({ a, b }) => Math.abs(a.ours - b.ours) > 1e-9);

  console.log(`${pairs.length} player-weeks in both builds; our line differs on ${changed.length}, ` +
    `by ${(changed.reduce((t, { a, b }) => t + Math.abs(a.ours - b.ours), 0) / Math.max(1, changed.length)).toFixed(3)} points on average`);

  type Line = (r: Kept) => number;
  const LINES: [string, Line][] = [
    ["ours alone", (r) => r.ours],
    ["0.8 Sleeper + 0.2 ours", (r) => 0.8 * r.sleeper + 0.2 * r.ours],
  ];

  const weekly = (rows: { a: Kept; b: Kept }[], line: Line, got: (r: Kept) => number) => {
    const weeks = new Map<string, { a: Kept; b: Kept }[]>();

    for (const row of rows) {
      const key = `${row.a.season}|${row.a.week}`;

      weeks.set(key, [...(weeks.get(key) ?? []), row]);
    }

    const totalA = emptyTally();
    const totalB = emptyTally();
    const gains: number[] = [];

    for (const week of weeks.values()) {
      const tallyA = emptyTally();
      const tallyB = emptyTally();

      for (const position of POSITIONS) {
        const here = week.filter((r) => r.a.position === position && Number.isFinite(got(r.a)));

        for (const [tally, total, side] of [[tallyA, totalA, "a"], [tallyB, totalB, "b"]] as const) {
          const entries = here.map((r) => ({ predicted: line(r[side]), actual: got(r[side]) }));

          addPairs(tally, entries);
          addPairs(total, entries);
        }
      }

      const rateA = pairRate(tallyA, "all");
      const rateB = pairRate(tallyB, "all");

      if (Number.isFinite(rateA) && Number.isFinite(rateB)) {
        gains.push(rateA - rateB);
      }
    }

    const mean = gains.reduce((t, g) => t + g, 0) / gains.length;
    const se = Math.sqrt(gains.reduce((t, g) => t + (g - mean) ** 2, 0) / (gains.length - 1) / gains.length);

    return {
      before: pairRate(totalB, "all"),
      after: pairRate(totalA, "all"),
      gain: pairRate(totalA, "all") - pairRate(totalB, "all"),
      se,
      won: gains.filter((g) => g > 1e-12).length,
      lost: gains.filter((g) => g < -1e-12).length,
    };
  };

  const pct = (n: number) => (n * 100).toFixed(2);
  const show = (label: string, rows: { a: Kept; b: Kept }[], line: Line, got: (r: Kept) => number) => {
    const r = weekly(rows, line, got);

    console.log(`  ${label.padEnd(44)} ${String(rows.length).padStart(5)}   ${pct(r.before).padStart(6)}  ${pct(r.after).padStart(6)}   ` +
      `${(r.gain >= 0 ? "+" : "") + pct(r.gain)} ± ${pct(r.se)}   weeks ${r.won} won, ${r.lost} lost`);
  };

  for (const season of [...SEASONS, 0]) {
    const these = pairs.filter(({ a }) => season === 0 || a.season === season);
    const out = these.filter(({ a }) => a.absence > 0);

    console.log(`\n${season || "both seasons"}: pair accuracy, the first file's build then the second's\n`);
    console.log("  line                                           rows   before   after   gain");

    for (const [name, line] of LINES) {
      show(`${name}, every row`, these, line, (r) => r.actual);
      show(`${name}, where some of his group is out`, out, line, (r) => r.actual);
    }

    show("our expected touches, by touches (RB WR TE)", these.filter(({ a }) => a.position !== "QB"), (r) => r.oursTouches, (r) => r.touches);
    show("  where some of his group is out", out.filter(({ a }) => a.position !== "QB"), (r) => r.oursTouches, (r) => r.touches);
  }
} else {
  console.log("usage: depthWeekEval.ts build <file> | compare <preseason file> <dated file>");
  process.exitCode = 1;
}
