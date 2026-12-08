/**
 * How well a week's five figures describe the weeks that were played.
 *
 * Reads every slate of a season the site has shipped, and the board's
 * played weeks for the same players, and asks three things of the rows for
 * players who took the field with a line of three points or more:
 *
 *   - how often a week lands under each shipped percentile, and under the
 *     line itself, which the matchup odds read as the middle week;
 *   - whether a player's miss in one week carries into his next ones, as
 *     the correlation of his quantile a week apart, two, three and four;
 *   - and whether weeks added up on their own, one draw a week, give a range
 *     for the total that holds, over runs of three to five weeks.
 *
 * Kickers and defences are left out, since their weeks are drawn another way.
 *
 *   npx tsx scripts/weekBandsEval.ts [--season 2026] [--weeks 13]
 */

import { readFileSync } from "node:fs";

import { payFor } from "../app/lib/scoring.ts";
import {
  normalQuantile, pointsOf, quantileOf, streamFor, weekAt, type Spread,
} from "../app/lib/spread.ts";

const flag = (name: string, fallback: number) => {
  const at = process.argv.indexOf(`--${name}`);

  return at > 0 ? Number(process.argv[at + 1]) : fallback;
};
const season = flag("season", 2026);
const lastWeek = flag("weeks", 13);
const root = "docs/data/";
const board = JSON.parse(readFileSync(`${root}board-${season}.json`, "utf8"));
const players = new Map<string, any>(board.players.map((p: any) => [p.key, p]));

interface Seen { z: number; got: number; spread: Spread }

const seen = new Map<string, Map<number, Seen>>();
const share: Record<string, number> = {};
const count = (what: string) => (share[what] = (share[what] ?? 0) + 1);

for (let w = 1; w <= lastWeek; w++) {
  const slate = JSON.parse(readFileSync(`${root}slate-${season}-${w}.json`, "utf8"));
  const pays = { rec: slate.perCatch ?? 0.5 };

  for (const r of slate.players) {
    const p = players.get(r.key);
    const week = p?.weeks?.find((x: any) => x.w === w);

    if (!week?.played || r.ruledOut || ["K", "DEF"].includes(r.position) ||
      (r.average ?? 0) < 3 || r.q1 == null) {
      continue;
    }

    const got = payFor(week.played, pays);
    const spread = {
      ev: r.average, mid: r.average, low: r.floor, high: r.ceiling, q1: r.q1, q3: r.q3,
    };

    count("weeks");
    if (got < r.floor) count("under the floor (10%)");
    if (got < r.q1) count("under the lower quartile (25%)");
    if (got < r.average) count("under the line (50% if it were the middle)");
    if (got > r.q3) count("over the upper quartile (25%)");
    if (got > r.ceiling) count("over the ceiling (10%)");

    const u = Math.min(0.999, Math.max(0.001, quantileOf(spread, got)));
    const his = seen.get(r.key) ?? new Map<number, Seen>();

    his.set(w, { z: normalQuantile(u), got, spread });
    seen.set(r.key, his);
  }
}

console.log(`${season}, weeks 1-${lastWeek}: ${share["weeks"]} player-weeks`);
for (const [what, n] of Object.entries(share)) {
  if (what !== "weeks") {
    console.log(`  ${what.padEnd(46)} ${((100 * n) / share["weeks"]!).toFixed(1)}%`);
  }
}

console.log("\na miss carried on: correlation of his quantile so many weeks apart");
for (const lag of [1, 2, 3, 4]) {
  const pairs: [number, number][] = [];

  for (const his of seen.values()) {
    for (const [w, one] of his) {
      const later = his.get(w + lag);

      if (later) {
        pairs.push([one.z, later.z]);
      }
    }
  }

  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const mx = mean(pairs.map((p) => p[0]));
  const my = mean(pairs.map((p) => p[1]));
  const cov = mean(pairs.map(([x, y]) => (x - mx) * (y - my)));
  const sx = Math.sqrt(mean(pairs.map(([x]) => (x - mx) ** 2)));
  const sy = Math.sqrt(mean(pairs.map(([, y]) => (y - my) ** 2)));

  console.log(`  ${lag} apart  ${String(pairs.length).padStart(5)} pairs  ${(cov / (sx * sy)).toFixed(3)}`);
}

console.log("\nweeks added up on their own: real totals outside the drawn range");
for (const span of [3, 4, 5]) {
  let runs = 0;
  let out80 = 0;
  let out50 = 0;
  let under = 0;

  for (const [key, his] of seen) {
    for (let start = 1; start + span - 1 <= lastWeek; start++) {
      const weeks = Array.from({ length: span }, (_, i) => his.get(start + i));

      if (weeks.some((one) => !one)) {
        continue;
      }

      runs++;
      const us = streamFor(`${key}|${start}|${span}`, 2000 * span);
      const totals = Array.from({ length: 2000 }, (_, d) => weeks.reduce(
        (sum, one, i) => sum + Math.max(0, weekAt(pointsOf(one!.spread), us[d * span + i]!)), 0));

      totals.sort((a, b) => a - b);
      const q = (f: number) => totals[Math.floor(f * totals.length)]!;
      const got = weeks.reduce((sum, one) => sum + one!.got, 0);

      if (got < q(0.1) || got > q(0.9)) out80++;
      if (got < q(0.25) || got > q(0.75)) out50++;
      if (got < q(0.5)) under++;
    }
  }

  console.log(`  ${span} weeks  ${String(runs).padStart(5)} runs  outside 80% ${((100 * out80) / runs).toFixed(1)}%` +
    `  outside 50% ${((100 * out50) / runs).toFixed(1)}%  under the middle ${((100 * under) / runs).toFixed(1)}%`);
}
