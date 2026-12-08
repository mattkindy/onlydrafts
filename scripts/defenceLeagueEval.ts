/**
 * The 2026 defence weeks against the slate's defence rows, paid two ways:
 * under the standard ladder the rows are built on, and under a league's
 * own scoring, which can pay for things the standard ladder does not
 * (return yards, fourth-down stops, special teams scores).
 *
 *   npx tsx scripts/defenceLeagueEval.ts --stats <dir> --last <dir> --league <file>
 *
 * --stats   Sleeper's weekly stats for this season, s<week>.json, from
 *           api.sleeper.app/v1/stats/nfl/regular/<season>/<week>
 * --last    the same for last season, for the league-wide rates a line
 *           could have known before this season began
 * --league  a Sleeper league file, for its scoring_settings
 *
 * The slate rows are read from docs/data/slate-<season>-<week>.json.
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { readSlate, slateUnder, type SlateRow } from "../app/lib/slate.ts";
import { STANDARD_DEFENCE } from "../app/lib/defenceExtras.ts";
import { payFor } from "../app/lib/scoring.ts";
import { defenceWeeks } from "../app/lib/spread.ts";
import { loadGames } from "../src/data/nflverse.js";
import { defenceSlateRows } from "./defenceRows.js";

type Stats = Record<string, number>;

const { values: args } = parseArgs({
  options: {
    stats: { type: "string" },
    last: { type: "string" },
    league: { type: "string" },
    season: { type: "string", default: "2026" },
    weeks: { type: "string", default: "13" },
    "last-weeks": { type: "string", default: "18" },
  },
});

if (!args.stats || !args.last || !args.league) {
  throw new Error("give --stats, --last and --league");
}

const SEASON = Number(args.season);
const WEEKS = Number(args.weeks);
const LAST_WEEKS = Number(args["last-weeks"]);

/** the ladder the slate's defence rows are paid under */
const STANDARD: Stats = {
  sack: 1, int: 2, fum_rec: 2, def_td: 6, safe: 2, blk_kick: 2,
  pts_allow_0: 10, pts_allow_1_6: 7, pts_allow_7_13: 4, pts_allow_14_20: 1,
  pts_allow_21_27: 0, pts_allow_28_34: -1, pts_allow_35p: -4,
};
const BRACKETS: [number, string][] = [
  [0, "pts_allow_0"], [6, "pts_allow_1_6"], [13, "pts_allow_7_13"],
  [20, "pts_allow_14_20"], [27, "pts_allow_21_27"], [34, "pts_allow_28_34"],
  [Infinity, "pts_allow_35p"],
];
/** what a skill player or kicker is paid for, which a defence's line never holds */
const NOT_DEFENCE = /^(pass|rush|rec|fg|xp|bonus)/;

const league = (JSON.parse(await readFile(args.league, "utf8")) as {
  scoring_settings: Stats;
}).scoring_settings;

const standardPaid = (s: Stats) =>
  Object.entries(STANDARD)
    .filter(([k]) => !k.startsWith("pts_allow"))
    .reduce((sum, [k, v]) => sum + (s[k] ?? 0) * v, 0) +
  STANDARD[BRACKETS.find(([upTo]) => (s["pts_allow"] ?? 0) <= upTo)![1]]!;

const leaguePaid = (s: Stats) =>
  Object.entries(league)
    .filter(([k]) => !NOT_DEFENCE.test(k) && s[k] !== undefined)
    .reduce((sum, [k, v]) => sum + s[k]! * v, 0);

/** what the league pays a week beyond the standard ladder, a part each */
function extraParts(s: Stats): Stats {
  const out: Stats = {};

  for (const [k, v] of Object.entries(league)) {
    const more = v - (STANDARD[k] ?? 0);

    if (!NOT_DEFENCE.test(k) && more && s[k]) {
      out[k] = s[k]! * more;
    }
  }

  return out;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
const isTeam = (key: string, s: Stats) =>
  /^[A-Z]{2,3}$/.test(key) && (s["gp"] ?? 0) > 0;

async function weeksOf(dir: string, weeks: number) {
  const out = new Map<number, Map<string, Stats>>();

  for (let w = 1; w <= weeks; w++) {
    const all = JSON.parse(await readFile(join(dir, `s${w}.json`), "utf8")) as
      Record<string, Stats>;

    out.set(w, new Map(Object.entries(all).filter(([k, s]) => isTeam(k, s))));
  }

  return out;
}

const thisSeason = await weeksOf(args.stats, WEEKS);
const lastSeason = await weeksOf(args.last, LAST_WEEKS);

// what the league paid a defence beyond the standard ladder last season
const lastExtras = [...lastSeason.values()].flatMap((teams) =>
  [...teams.values()].map((s) => sum(Object.values(extraParts(s)))));
const LEAGUE_EXTRA = mean(lastExtras);

interface Row {
  w: number;
  team: string;
  ours: number;
  sleeper: number;
  blend: number;
  floor: number;
  q1: number;
  q3: number;
  ceiling: number;
  standard: number;
  paid: number;
  extra: number;
  ownExtra: number;
}

const rows: Row[] = [];

for (let w = 1; w <= WEEKS; w++) {
  const slate = JSON.parse(await readFile(join(import.meta.dirname, "..", "docs",
    "data", `slate-${SEASON}-${w}.json`), "utf8")) as {
    players: {
      position: string; team: string; ours: number; sleeper: number | null;
      average: number; floor: number; q1: number; q3: number; ceiling: number;
    }[];
  };

  for (const r of slate.players.filter((r) => r.position === "DEF")) {
    const s = thisSeason.get(w)!.get(r.team);

    if (!s) {
      continue;
    }

    // its own extras so far this season, pulled toward last season's
    // league-wide figure as if that were six games of its own
    const before = [...thisSeason.entries()]
      .filter(([v, teams]) => v < w && teams.has(r.team))
      .map(([, teams]) => sum(Object.values(extraParts(teams.get(r.team)!))));

    rows.push({
      w, team: r.team, ours: r.ours, sleeper: r.sleeper ?? r.ours, blend: r.average,
      floor: r.floor, q1: r.q1, q3: r.q3, ceiling: r.ceiling,
      standard: standardPaid(s), paid: leaguePaid(s),
      extra: sum(Object.values(extraParts(s))),
      ownExtra: (sum(before) + 6 * LEAGUE_EXTRA) / (before.length + 6),
    });
  }
}

/** Spearman within one week, ties sharing their rank */
function rankCorr(a: number[], b: number[]): number {
  const ranks = (xs: number[]) => {
    const order = xs.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0]);
    const out = new Array<number>(xs.length);

    for (let i = 0; i < order.length;) {
      let j = i;

      while (j + 1 < order.length && order[j + 1]![0] === order[i]![0]) {
        j++;
      }

      for (let k = i; k <= j; k++) {
        out[order[k]![1]] = (i + j) / 2;
      }

      i = j + 1;
    }

    return out;
  };
  const ra = ranks(a);
  const rb = ranks(b);
  const ma = mean(ra);
  const mb = mean(rb);
  const top = sum(ra.map((x, i) => (x - ma) * (rb[i]! - mb)));
  const bottom = Math.sqrt(sum(ra.map((x) => (x - ma) ** 2)) * sum(rb.map((y) => (y - mb) ** 2)));

  return bottom ? top / bottom : 0;
}

function score(sel: Row[], line: (r: Row) => number, truth: (r: Row) => number) {
  const weeks = [...new Set(sel.map((r) => r.w))];

  return {
    bias: mean(sel.map((r) => truth(r) - line(r))),
    mae: mean(sel.map((r) => Math.abs(truth(r) - line(r)))),
    rank: mean(weeks.map((w) => {
      const these = sel.filter((r) => r.w === w);

      return rankCorr(these.map(line), these.map(truth));
    })),
  };
}

const say = (label: string, s: ReturnType<typeof score>) =>
  console.log(`  ${label.padEnd(34)} ${s.bias >= 0 ? "+" : ""}${s.bias.toFixed(2).padStart(5)}` +
    `  ${s.mae.toFixed(2)}  ${s.rank.toFixed(3)}`);

const early = rows.filter((r) => r.w <= 4);
const later = rows.filter((r) => r.w >= 5);

console.log(`${rows.length} defence weeks, ${SEASON} weeks 1 to ${WEEKS}`);
console.log(`last season the league paid ${LEAGUE_EXTRA.toFixed(2)} a week beyond the standard ladder`);

for (const [label, sel] of [["weeks 1 to 4", early], ["weeks 5 on", later], ["every week", rows]] as const) {
  console.log(`\nstandard ladder, ${label}      bias   MAE   rank corr`);
  say("ours", score(sel, (r) => r.ours, (r) => r.standard));
  say("sleeper's parts", score(sel, (r) => r.sleeper, (r) => r.standard));
  say("what ships", score(sel, (r) => r.blend, (r) => r.standard));
  say("half each", score(sel, (r) => (r.ours + r.sleeper) / 2, (r) => r.standard));
}

for (const [label, sel] of [["every week", rows], ["weeks 5 on", later]] as const) {
  console.log(`\nthis league's scoring, ${label}  bias   MAE   rank corr`);
  say("what ships", score(sel, (r) => r.blend, (r) => r.paid));
  say("+ last season's league extra", score(sel, (r) => r.blend + LEAGUE_EXTRA, (r) => r.paid));
  say("+ its own extras, pulled in", score(sel, (r) => r.blend + r.ownExtra, (r) => r.paid));
}

console.log("\nwhat this league pays beyond the standard ladder, a week");
const parts: Stats = {};

for (const teams of thisSeason.values()) {
  for (const s of teams.values()) {
    for (const [k, v] of Object.entries(extraParts(s))) {
      parts[k] = (parts[k] ?? 0) + v;
    }
  }
}

const games = sum([...thisSeason.values()].map((t) => t.size));

for (const [k, v] of Object.entries(parts).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))) {
  console.log(`  ${k.padEnd(18)} ${v >= 0 ? "+" : ""}${(v / games).toFixed(2)}`);
}

console.log(`  ${"all of it".padEnd(18)} +${(sum(Object.values(parts)) / games).toFixed(2)}`);

const sd = (xs: number[]) => Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));

console.log(`  week to week it moves by ${sd(rows.map((r) => r.extra)).toFixed(2)} (sd)`);

const bands = (label: string, truth: (r: Row) => number, shift: number) => {
  const share = (f: (r: Row) => boolean) => `${(100 * rows.filter(f).length / rows.length).toFixed(1)}%`;

  console.log(`  ${label.padEnd(36)} ${share((r) => truth(r) < r.floor + shift).padStart(6)}` +
    ` ${share((r) => truth(r) < r.q1 + shift).padStart(6)}` +
    ` ${share((r) => truth(r) > r.q3 + shift).padStart(6)}` +
    ` ${share((r) => truth(r) > r.ceiling + shift).padStart(6)}`);
};

console.log("\nthe range against the weeks       <floor    <q1    >q3  >ceil");
console.log("  (should read                         10%    25%    25%    10%)");
bands("standard ladder", (r) => r.standard, 0);
bands("this league, as shipped", (r) => r.paid, 0);
bands("this league, moved by the extra", (r) => r.paid, LEAGUE_EXTRA);

console.log("\nthe floor and ceiling stretched from the middle, standard ladder");

for (const stretch of [1, 1.1, 1.2, 1.3]) {
  const under = rows.filter((r) => r.standard < r.blend - (r.blend - r.floor) * stretch).length;
  const over = rows.filter((r) => r.standard > r.blend + (r.ceiling - r.blend) * stretch).length;

  console.log(`  x${stretch.toFixed(1)}  under the floor ${(100 * under / rows.length).toFixed(1)}%,` +
    ` over the ceiling ${(100 * over / rows.length).toFixed(1)}%`);
}

/*
 * The app's own pricing: each week's defence rows built again with their
 * parts, which the slates before December 2026 did not carry, then paid
 * under the league's scoring by the same `slateUnder` the page runs.
 */
const allGames = await loadGames();
const priced = new Map<string, { blend: number; floor: number; q1: number; q3: number; ceiling: number }>();
/** each row's drawn weeks under the league, centred as the app centres them */
const drawnHere = new Map<string, number[]>();
const drift: number[] = [];

for (let w = 1; w <= WEEKS; w++) {
  const built = await defenceSlateRows(SEASON, w, allGames);
  const shipped = new Map(rows.filter((r) => r.w === w).map((r) => [r.team, r]));

  for (const row of built) {
    const was = shipped.get(row.team);

    if (was) {
      drift.push(Math.abs(row.ours - was.ours));
    }
  }

  const slate = slateUnder(readSlate({
    season: SEASON, week: w, perCatch: league["rec"] ?? 0, players: built,
  }), league);

  for (const row of built) {
    const parts = row.parts!;
    const centre = row.average - payFor(parts, STANDARD_DEFENCE);

    drawnHere.set(`${w}|${row.team}`,
      defenceWeeks(parts, league, row.key).map((n) => n + centre));
  }

  for (const row of slate.rows as SlateRow[]) {
    priced.set(`${w}|${row.team}`, { ...row, q1: row.q1 ?? row.floor, q3: row.q3 ?? row.ceiling });
  }
}

console.log(`\nthe app's pricing under this league's scoring, every defence row built again`);
console.log(`  rebuilt lines sit ${mean(drift).toFixed(2)} from the shipped ones on average,` +
  ` ${drift.filter((d) => d > 0.15).length} of ${drift.length} by more than 0.15`);

const inApp = rows.filter((r) => priced.has(`${r.w}|${r.team}`));
const app = (r: Row) => priced.get(`${r.w}|${r.team}`)!;

for (const [label, sel] of [["every week", inApp], ["weeks 5 on", inApp.filter((r) => r.w >= 5)]] as const) {
  console.log(`\n  ${label}                         bias   MAE   rank corr`);
  say("the app, as of now", score(sel, (r) => app(r).blend, (r) => r.paid));
}

const share = (f: (r: Row) => boolean) =>
  `${(100 * inApp.filter(f).length / inApp.length).toFixed(1)}%`;

console.log("\n  the range against the weeks       <floor    <q1    >q3  >ceil");
console.log(`  ${"the app, this league".padEnd(36)} ${share((r) => r.paid < app(r).floor).padStart(6)}` +
  ` ${share((r) => r.paid < app(r).q1).padStart(6)}` +
  ` ${share((r) => r.paid > app(r).q3).padStart(6)}` +
  ` ${share((r) => r.paid > app(r).ceiling).padStart(6)}`);


// tenths: whole-number scores tie with a quantile often, so a tie counts half
const tenthCounts = new Array<number>(10).fill(0);

for (const r of inApp) {
  const weeks = drawnHere.get(`${r.w}|${r.team}`)!;
  const at = (weeks.filter((n) => n < r.paid).length +
    weeks.filter((n) => n === r.paid).length / 2) / weeks.length;

  tenthCounts[Math.min(9, Math.floor(at * 10))]!++;
}

console.log("\n  where the real week landed in the app's range, by tenths (10 each is right)");
console.log("  " + tenthCounts.map((n) => (100 * n / inApp.length).toFixed(1).padStart(5)).join(""));
