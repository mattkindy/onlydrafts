/**
 * Whether a defence's counting stats should be drawn apart from the
 * points it allows, or with them.
 *
 *   npx tsx scripts/defenceLinkEval.ts
 *
 * Every defence week of 2024, 2025 and 2026 so far is built again with
 * its line (the same rows the slate ships) and set against what
 * happened: sacks, takeaways, scores and points allowed from the
 * nflverse weekly stats and the schedule. It prints
 *
 *  - each part's average against the line's, and how far it swings
 *    against a Poisson draw at the line's rate;
 *  - the slope of each part on how far the points allowed landed from the
 *    line, in standard deviations, fitted on 2024 and 2025 and on 2026
 *    alone (DAY_LINK in src/features/defenceWeek.ts is the first);
 *  - where each real week landed in its drawn range, in tenths, with the
 *    parts drawn apart and drawn with the link. Ten in each is right.
 *    Defence scores are whole numbers and many weeks land exactly on a
 *    quantile, so a tie counts half on each side.
 */

import { loadGames, loadTeamDefenceWeeks } from "../src/data/nflverse.js";
import {
  ALLOWED_SPREAD, bracketOf, DAY_LINK, DEFENCE_PARTS, drawDefenceWeeks,
  payDefence, probit, seedOfName, STANDARD_DEFENCE_PAYS, type Parts,
} from "../src/features/defenceWeek.js";
import { defenceSlateRows } from "./defenceRows.js";

interface Row {
  season: number;
  team: string;
  parts: Parts;
  got: Parts;
  gave: number;
  /** points allowed against the line, in standard deviations */
  day: number;
  paid: number;
}

const SEASONS: [number, number][] = [[2024, 18], [2025, 18], [2026, 13]];
const games = await loadGames();
const rows: Row[] = [];

for (const [season, lastWeek] of SEASONS) {
  const got = new Map((await loadTeamDefenceWeeks(season))
    .map((w) => [`${w.week}|${w.teamId}`, w.parts]));
  const gave = new Map<string, number>();

  for (const g of games) {
    if (g.season === season && g.homeScore !== undefined && g.awayScore !== undefined) {
      gave.set(`${g.week}|${g.homeTeamId}`, g.awayScore);
      gave.set(`${g.week}|${g.awayTeamId}`, g.homeScore);
    }
  }

  for (let week = 1; week <= lastWeek; week++) {
    for (const row of await defenceSlateRows(season, week, games)) {
      const its = got.get(`${week}|${row.team}`);
      const allowed = gave.get(`${week}|${row.team}`);

      if (!its || allowed === undefined || !row.parts) {
        continue;
      }

      // the line's centre, read back off its chance of 13 or fewer
      const held = ["pts_allow_0", "pts_allow_1_6", "pts_allow_7_13"]
        .reduce((sum, b) => sum + (row.parts![b] ?? 0), 0);
      const centre = 13.5 - ALLOWED_SPREAD * probit(held);

      rows.push({
        season, team: row.team, parts: row.parts, got: its, gave: allowed,
        day: (allowed - centre) / ALLOWED_SPREAD,
        paid: payDefence(its, STANDARD_DEFENCE_PAYS) +
          (STANDARD_DEFENCE_PAYS[bracketOf(allowed)] ?? 0),
      });
    }
  }
}

const fitted = rows.filter((r) => r.season <= 2025);
const held = rows.filter((r) => r.season === 2026);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

/** a Poisson fit of a part on the day, with the line's rate as offset */
function slopeOf(part: string, these: Row[]): number {
  let level = 0;
  let slope = 0;

  for (let step = 0; step < 50; step++) {
    let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;

    for (const r of these) {
      const mu = (r.parts[part] ?? 0) * Math.exp(level + slope * r.day);
      const miss = (r.got[part] ?? 0) - mu;

      g0 += miss; g1 += miss * r.day;
      h00 += mu; h01 += mu * r.day; h11 += mu * r.day * r.day;
    }

    const det = h00 * h11 - h01 * h01;

    if (!det) {
      break;
    }

    level += (h11 * g0 - h01 * g1) / det;
    slope += (h00 * g1 - h01 * g0) / det;
  }

  return slope;
}

console.log(`${rows.length} defence weeks: ${fitted.length} in 2024 and 2025, ${held.length} in 2026\n`);
console.log("part       line   real  swing against Poisson   slope 2024-25   slope 2026");

for (const part of DEFENCE_PARTS) {
  const line = rows.map((r) => r.parts[part] ?? 0);
  const real = rows.map((r) => r.got[part] ?? 0);
  const swing = rows.reduce((s, r) => s + ((r.got[part] ?? 0) - (r.parts[part] ?? 0)) ** 2, 0) /
    line.reduce((a, b) => a + b, 0);

  console.log(`${part.padEnd(9)} ${mean(line).toFixed(3)}  ${mean(real).toFixed(3)}` +
    `  ${swing.toFixed(2).padStart(10)}            ${slopeOf(part, fitted).toFixed(3).padStart(7)}` +
    `       ${slopeOf(part, held).toFixed(3).padStart(7)}`);
}

const apart: Parts = {};

function tenths(these: Row[], link: Parts) {
  const counts = new Array<number>(10).fill(0);
  let drawnVar = 0;
  let realVar = 0;

  for (const r of these) {
    const weeks = drawDefenceWeeks(r.parts, STANDARD_DEFENCE_PAYS, seedOfName(r.team), 4000, link);
    const centre = mean(weeks);
    const under = weeks.filter((w) => w < r.paid).length;
    const tied = weeks.filter((w) => w === r.paid).length;
    const at = (under + tied / 2) / weeks.length;

    counts[Math.min(9, Math.floor(at * 10))]!++;
    drawnVar += mean(weeks.map((w) => (w - centre) ** 2));
    realVar += (r.paid - centre) ** 2;
  }

  return {
    tenths: counts.map((n) => (100 * n / these.length).toFixed(1).padStart(5)).join(""),
    drawn: drawnVar / these.length,
    real: realVar / these.length,
  };
}

for (const [label, these] of [["2024 and 2025", fitted], ["2026, not fitted on", held]] as const) {
  console.log(`\n${label}: where the real week landed in its drawn range, by tenths`);

  for (const [name, link] of [["drawn apart", apart], ["drawn with the link", DAY_LINK]] as const) {
    const t = tenths(these, link);

    console.log(`  ${name.padEnd(20)}${t.tenths}   drawn variance ${t.drawn.toFixed(1)}, real ${t.real.toFixed(1)}`);
  }
}
