/**
 * Whether a player's workload for the week can be projected better than
 * the published lines already do, and whether a better projection of it
 * turns into a better points line.
 *
 * lineCeiling.ts found that a line which knew every target and carry in
 * advance would order about 13 points more pairs right than the line that
 * ships, and that knowing how good the player's season was would add
 * nothing. So the room above the line is the week's workload. This bench
 * asks how much of that room can be reached before kickoff.
 *
 * Workload is ffopportunity's expected fantasy points for the week at half
 * a point per catch: every target, carry and pass priced by where on the
 * field it came, so it holds the volume and the quality of a player's
 * looks and none of what he did with them.
 *
 * The rows are blendRows.ts's: 2024 to 2026, a line of five points or
 * more. "The mix" is the line as it ships from 10 December 2026: a tenth
 * ours and the rest split evenly between Sleeper and ESPN, the 0.8 line
 * for a player ESPN has no number for.
 *
 * Five parts:
 *   1. how well each line, and his recent workload, orders the week's
 *      workload, and how close the projected targets and carries come;
 *   2. what the mix's workload miss is made of (the side's total, his
 *      share of it, the worth of each look) and how much of each part can
 *      be seen before kickoff;
 *   3. a workload projection from a short list of inputs, a ridge and a
 *      small boosted tree, fitted on two seasons and scored on the third;
 *   4. that projection turned back into points three ways, scored on the
 *      points pairs against the mix, beside a direct points fit on the
 *      same inputs and a cheat that knows the true workload;
 *   5. what it all says.
 *
 * Nothing reads the scored week: a recent average is over earlier weeks,
 * the week's workload is only ever a target, and every fitted number
 * (slopes, penalties, shrinks, shares) comes from the two seasons that are
 * not being scored. The inputs, the tree's settings and the penalties
 * tried were fixed before any of it was scored.
 *
 * Run: npx tsx scripts/workloadEval.ts
 * Needs data/curated/espnWeekly.csv and data/raw/ep_weekly_{2023..2026}.csv
 * (ffverse/ffopportunity's expected points).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fitGbm, predictGbm } from "../src/backtest/gbm.js";
import { addPairs, emptyTally, pairRate } from "../src/backtest/pairs.js";
import { fitRidge } from "../src/backtest/ridge.js";
import { clusteredSlope } from "../src/backtest/strata.js";
import { parseCsv } from "../src/data/csv.js";
import { espnKey, espnPointsUnder, loadEspnWeekly } from "../src/data/espnProjections.js";
import { loadGames } from "../src/data/nflverse.js";
import { RECENT_GAMES } from "../src/features/recentWindow.js";
import { blendPoints } from "../src/features/sleeperBlend.js";
import {
  clusteredCorrelation,
  recentWork,
  shrunkRate,
  splitByQuality,
  splitMiss,
  varianceShares,
  type Correlation,
} from "../src/features/workloadLine.js";
import { presets } from "../src/scoring/fantasyPoints.js";
import {
  BLEND_POSITIONS as POSITIONS,
  BLEND_SEASONS as SEASONS,
  loadBlendRows,
  type BlendRow,
} from "./blendRows.js";

const ROOT = join(import.meta.dirname, "..");
/** the line that shipped until 10 December 2026 */
const SHIPPED = 0.8;
/** the line that ships from then, where ESPN has a number */
const MIX = { ours: 0.1, sleeper: 0.45, espn: 0.45 };
const LAST_WEEK = 17;
/** the season before the first scored one, for last season's efficiency and the usual worth of a look */
const EP_SEASONS = [SEASONS[0]! - 1, ...SEASONS];
/** earlier games this season before a recent share or a side's recent total counts */
const MIN_RECENT = 2;
/** ridge penalties tried, on columns scaled to one; the pick is made on the two fitting seasons */
const PENALTIES = [30, 100, 300, 1000, 3000];
/** the boosted tree, fixed before scoring: small, slow and with big leaves */
const TREE = { trees: 150, depth: 3, rate: 0.05, minLeaf: 100 };
/** points of workload at the position's rate added to a player's own, tried for his efficiency */
const SHRINKS = [25, 50, 100, 200, 400, 800, 1600, Infinity];

/* ---------- small sums ---------- */

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const sd = (xs: number[]) => {
  const m = mean(xs);

  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
const pct = (n: number) => (Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "–");
const pts = (n: number) => (Number.isFinite(n) ? `${n >= 0 ? "+" : ""}${(n * 100).toFixed(2)}` : "–");
const fixed = (n: number, places = 2) => (Number.isFinite(n) ? n.toFixed(places) : "–");
const corrText = (c: Correlation) => `${fixed(c.r)} (${fixed(c.se)})`;

function standardError(xs: number[]): number {
  const m = mean(xs);

  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)) / Math.max(1, xs.length - 1));
}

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

/* ---------- ffopportunity's expected points ---------- */

interface EpGame {
  season: number;
  week: number;
  team: string;
  gameId: string;
  playerId: string;
  position: string;
  targets: number;
  carries: number;
  passes: number;
  /** what his targets, carries and passes were worth at league rates, each kind on its own */
  targetWork: number;
  carryWork: number;
  passWork: number;
  /** the three together: the week's workload */
  workload: number;
  /** what he scored, on the same scoring */
  scored: number;
}

interface SideGame {
  season: number;
  week: number;
  team: string;
  gameId: string;
  /** every player's workload on the side added up */
  total: number;
}

const epGames: EpGame[] = [];

for (const season of EP_SEASONS) {
  for (const row of parseCsv(readFileSync(join(ROOT, `data/raw/ep_weekly_${season}.csv`), "utf8"))) {
    const num = (name: string) => Number(row[name] ?? 0) || 0;
    const playerId = row["player_id"] ?? "";

    // a throwaway or a spike has no player on the end of it, so it is nobody's workload
    if (playerId === "" || playerId === "NA") {
      continue;
    }

    epGames.push({
      season,
      week: Number(row["week"]),
      team: row["posteam"] ?? "",
      gameId: row["game_id"] ?? "",
      playerId,
      position: row["position"] ?? "",
      targets: num("rec_attempt"),
      carries: num("rush_attempt"),
      passes: num("pass_attempt"),
      targetWork: num("rec_fantasy_points_exp") - 0.5 * num("receptions_exp"),
      carryWork: num("rush_fantasy_points_exp"),
      passWork: num("pass_fantasy_points_exp"),
      workload: num("total_fantasy_points_exp") - 0.5 * num("receptions_exp"),
      scored: num("total_fantasy_points") - 0.5 * num("receptions"),
    });
  }
}

/** a player's games in one season, oldest first */
const playerGames = new Map<string, EpGame[]>();
/** a side's games in one season, oldest first */
const sideGames = new Map<string, SideGame[]>();

for (const game of epGames) {
  const key = `${game.season}|${game.playerId}`;

  if (!playerGames.has(key)) {
    playerGames.set(key, []);
  }

  playerGames.get(key)!.push(game);
}

for (const list of playerGames.values()) {
  list.sort((a, b) => a.week - b.week);
}

for (const games of groupBy(epGames, (g) => `${g.season}|${g.team}|${g.week}`)) {
  const first = games[0]!;
  const key = `${first.season}|${first.team}`;

  if (!sideGames.has(key)) {
    sideGames.set(key, []);
  }

  sideGames.get(key)!.push({
    season: first.season,
    week: first.week,
    team: first.team,
    gameId: first.gameId,
    total: sum(games.map((g) => g.workload)),
  });
}

for (const list of sideGames.values()) {
  list.sort((a, b) => a.week - b.week);
}

const sideTotalOf = (season: number, team: string, week: number): number =>
  sideGames.get(`${season}|${team}`)?.find((g) => g.week === week)?.total ?? NaN;

/**
 * What a target, a carry and a pass are usually worth at each position,
 * from the season before the first scored one, so no scored week is in it.
 * A player's looks counted at these rates are his workload with the
 * quality taken out: only how many he got.
 */
const lookWorth = new Map(POSITIONS.map((position) => {
  const games = epGames.filter((g) => g.season === EP_SEASONS[0] && g.position === position);
  const per = (work: (g: EpGame) => number, count: (g: EpGame) => number) =>
    sum(games.map(work)) / Math.max(1, sum(games.map(count)));

  return [position, {
    target: per((g) => g.targetWork, (g) => g.targets),
    carry: per((g) => g.carryWork, (g) => g.carries),
    pass: per((g) => g.passWork, (g) => g.passes),
  }];
}));

function countedWork(game: EpGame, position: string): number {
  const worth = lookWorth.get(position)!;

  return worth.target * game.targets + worth.carry * game.carries + worth.pass * game.passes;
}

/** points scored per point of workload at each position in each season */
const positionRate = new Map<string, number>();

for (const season of EP_SEASONS) {
  for (const position of POSITIONS) {
    const games = epGames.filter((g) => g.season === season && g.position === position);

    positionRate.set(`${season}|${position}`, sum(games.map((g) => g.scored)) / sum(games.map((g) => g.workload)));
  }
}

/* ---------- the rows ---------- */

interface Row extends BlendRow {
  /** ESPN's points at half a point per catch, NaN where it has no line */
  espnRaw: number;
  /** ESPN's line and volume, Sleeper's where ESPN has none */
  espn: number;
  espnTargets: number;
  espnCarries: number;
  /** the line as it ships */
  mix: number;
  /** what this week's targets, carries and passes were worth at league rates, NaN without a row for it */
  workload: number;
  /** the real counts this week, NaN without a row */
  targets: number;
  carries: number;
  /** his workload in his last game, his last four and all his games this season before this week */
  workLast: number;
  workFour: number;
  workSeason: number;
  gamesBefore: number;
  /** his side's total workload this week and his share of it */
  sideTotal: number;
  share: number;
  /** the side's average total over its last four games and over its season so far, NaN under two games */
  sideRecent: number;
  sideSeason: number;
  /** his workload over his side's in his last four games and in all of them this season, NaN under two */
  shareRecent: number;
  shareSeason: number;
  /** this week's looks at the position's usual worth per look */
  counted: number;
  /** the same averaged over his last four games */
  countedRecent: number;
  /** his workload over his counted workload, last four games and season so far: above one is better looks */
  rateRecent: number;
  rateSeason: number;
  /** points scored and workload in his earlier games this season and all of last season */
  scoredBefore: number;
  workBefore: number;
}

const { rows: blendRows, notes } = await loadBlendRows();
const espnLines = await loadEspnWeekly();
const gameOf = new Map((await loadGames()).map((g) => [g.id, g]));

for (const note of notes) {
  console.log(note);
}

const every: Row[] = blendRows.map((r) => {
  const e = espnLines.get(espnKey(r.season, r.week, r.playerId));
  const espnRaw = e ? espnPointsUnder(e, presets.half) : NaN;
  const season = playerGames.get(`${r.season}|${r.playerId}`) ?? [];
  const now = season.find((g) => g.week === r.week);
  const before = season.filter((g) => g.week < r.week);
  const lastFour = before.slice(-RECENT_GAMES);
  const earlier = [...(playerGames.get(`${r.season - 1}|${r.playerId}`) ?? []), ...before];
  const work = recentWork(before.map((g) => g.workload));
  const sideBefore = now
    ? (sideGames.get(`${r.season}|${now.team}`) ?? []).filter((g) => g.week < r.week).map((g) => g.total)
    : [];
  const enough = before.length >= MIN_RECENT;
  const shareOver = (games: EpGame[]) =>
    sum(games.map((g) => g.workload)) / sum(games.map((g) => sideTotalOf(g.season, g.team, g.week)));
  const rateOver = (games: EpGame[]) => {
    const counted = sum(games.map((g) => countedWork(g, r.position)));

    return counted > 0 ? sum(games.map((g) => g.workload)) / counted : NaN;
  };
  const sideTotal = now ? sideTotalOf(r.season, now.team, r.week) : NaN;

  return {
    ...r,
    espnRaw,
    espn: e ? espnRaw : r.sleeper,
    espnTargets: e ? e.targets : r.sleeperTargets,
    espnCarries: e ? e.carries : r.sleeperCarries,
    mix: e
      ? MIX.ours * r.ours + MIX.sleeper * r.sleeper + MIX.espn * espnRaw
      : blendPoints(r.ours, r.sleeper, SHIPPED),
    workload: now ? now.workload : NaN,
    targets: now ? now.targets : NaN,
    carries: now ? now.carries : NaN,
    workLast: work.last,
    workFour: work.lastFour,
    workSeason: work.all,
    gamesBefore: work.games,
    sideTotal,
    share: now ? now.workload / sideTotal : NaN,
    sideRecent: sideBefore.length >= MIN_RECENT ? mean(sideBefore.slice(-RECENT_GAMES)) : NaN,
    sideSeason: sideBefore.length >= MIN_RECENT ? mean(sideBefore) : NaN,
    shareRecent: enough ? shareOver(lastFour) : NaN,
    shareSeason: enough ? shareOver(before) : NaN,
    counted: now ? countedWork(now, r.position) : NaN,
    countedRecent: enough ? mean(lastFour.map((g) => countedWork(g, r.position))) : NaN,
    rateRecent: enough ? rateOver(lastFour) : NaN,
    rateSeason: enough ? rateOver(before) : NaN,
    scoredBefore: sum(earlier.map((g) => g.scored)),
    workBefore: sum(earlier.map((g) => g.workload)),
  };
});

const slateKey = (r: Row) => `${r.season}|${r.week}|${r.position}`;
const weekKey = (r: Row) => `${r.season}|${r.week}`;

/** a number for every row */
type Line = (r: Row) => number;

const shipped: Line = (r) => blendPoints(r.ours, r.sleeper, SHIPPED);
const mix: Line = (r) => r.mix;
const points: Line = (r) => r.actual;
const workload: Line = (r) => r.workload;

/** how often the higher of two lines at a position in one week had the higher `actual` */
function pairs(rows: Row[], line: Line, actual: Line = points): number {
  const tally = emptyTally();

  for (const slate of groupBy(rows, slateKey)) {
    addPairs(tally, slate.map((r) => ({ predicted: line(r), actual: actual(r) })));
  }

  return pairRate(tally, "all");
}

/**
 * Each row's value less its slate's average over the rows given. A row
 * with no value stays out of the average and reads as the average, which
 * is to say it has nothing to add.
 */
function centredOver(rows: Row[], of: Line): Map<Row, number> {
  const out = new Map<Row, number>();

  for (const slate of groupBy(rows, slateKey)) {
    const values = slate.map(of);
    const level = mean(values.filter(Number.isFinite));

    slate.forEach((r, i) => out.set(r, Number.isFinite(values[i]!) ? values[i]! - level : 0));
  }

  return out;
}

/** the correlation of two lines inside a slate, over the rows that have both, with its error over the weeks */
function slateCorrelation(rows: Row[], a: Line, b: Line): Correlation {
  const have = rows.filter((r) => Number.isFinite(a(r)) && Number.isFinite(b(r)));
  const x = centredOver(have, a);
  const y = centredOver(have, b);

  return clusteredCorrelation(have.map((r) => ({ x: x.get(r)!, y: y.get(r)!, cluster: weekKey(r) })));
}

interface Gain {
  gain: number;
  /** standard error of the weekly gains */
  se: number;
  ahead: number;
  behind: number;
  weeks: number;
}

/** pair accuracy of one line less another's on the same rows, with the weeks won and lost */
function gainOver(rows: Row[], line: Line, base: Line, actual: Line = points): Gain {
  const gaps = groupBy(rows, weekKey)
    .map((w) => pairs(w, line, actual) - pairs(w, base, actual))
    .filter(Number.isFinite);

  return {
    gain: pairs(rows, line, actual) - pairs(rows, base, actual),
    se: standardError(gaps),
    ahead: gaps.filter((g) => g > 1e-12).length,
    behind: gaps.filter((g) => g < -1e-12).length,
    weeks: gaps.length,
  };
}

const gainText = (g: Gain) => `${pts(g.gain)} (${pts(g.se).replace("+", "")}) ${g.ahead}/${g.behind}`;

/**
 * The workload a line implies: the slope of the week's workload on the
 * line inside a slate at each position, since a point of line is not worth
 * a whole point of workload (the best players do more with theirs). The
 * intercept puts it on the workload's level.
 */
interface Implied {
  slope: number;
  intercept: number;
}

function impliedBy(rows: Row[], line: Line): Map<string, Implied> {
  return new Map(POSITIONS.map((position) => {
    const at = rows.filter((r) => r.position === position && Number.isFinite(r.workload));
    const x = centredOver(at, line);
    const y = centredOver(at, workload);
    const slope = sum(at.map((r) => x.get(r)! * y.get(r)!)) / sum(at.map((r) => x.get(r)! ** 2));

    return [position, { slope, intercept: mean(at.map(workload)) - slope * mean(at.map(line)) }];
  }));
}

const impliedWork = (implied: Map<string, Implied>, r: Row): number => {
  const at = implied.get(r.position)!;

  return at.intercept + at.slope * r.mix;
};

/* ---------- 1. how well workload is ordered now ---------- */

const worked = every.filter((r) => Number.isFinite(r.workload));
const played = worked.filter((r) => r.gamesBefore >= 1);

const PUBLISHED: [string, Line][] = [
  ["ours", (r) => r.ours],
  ["Sleeper", (r) => r.sleeper],
  ["ESPN", (r) => r.espn],
  ["the 0.8 line", shipped],
  ["the mix", mix],
];
const RECENT_LINES: [string, Line][] = [
  ["his last four games' workload", (r) => r.workFour],
  ["his season's workload so far", (r) => r.workSeason],
];

function orderTable(rows: Row[], lines: [string, Line][], actual: Line, cell: (at: Row[], line: Line) => string): void {
  console.log(`  ${"".padEnd(32)}` + SEASONS.map((s) => String(s).padStart(8)).join("") + "   pooled" +
    POSITIONS.map((p) => p.padStart(8)).join(""));

  for (const [name, line] of lines) {
    console.log(`  ${name.padEnd(32)}` +
      SEASONS.map((s) => cell(rows.filter((r) => r.season === s), line).padStart(8)).join("") +
      `   ${cell(rows, line).padStart(6)}` +
      POSITIONS.map((p) => cell(rows.filter((r) => r.position === p), line).padStart(8)).join(""));
  }

  void actual;
}

console.log("\n=== 1. how well the week's workload is ordered now ===\n");
console.log(`  ${worked.length} out of ${every.length} rows (${pct(worked.length / every.length)}) have a workload for the week; ` +
  `ESPN has a line for ${every.filter((r) => Number.isFinite(r.espnRaw)).length} of the ${every.length}.`);
console.log(`  For scale, on those rows the mix orders the POINTS scored right ${pct(pairs(worked, mix))} of the time, ` +
  `the 0.8 line ${pct(pairs(worked, shipped))}, and the true workload would ${pct(pairs(worked, workload))}.`);
console.log("  Below, the thing being ordered is the WORKLOAD, not the points.\n");
console.log(`  pairs ordered right by workload, all ${worked.length} rows`);
orderTable(worked, PUBLISHED, workload, (at, line) => pct(pairs(at, line, workload)));
console.log("\n  correlation with the workload inside a slate (a position in one week), the same rows");
orderTable(worked, PUBLISHED, workload, (at, line) => fixed(slateCorrelation(at, line, workload).r, 3));
console.log(`\n  pairs ordered right by workload, the ${played.length} rows where he has played this season, so his recent workload exists`);
orderTable(played, [...PUBLISHED, ...RECENT_LINES], workload, (at, line) => pct(pairs(at, line, workload)));
console.log("\n  correlation with the workload inside a slate, the same rows");
orderTable(played, [...PUBLISHED, ...RECENT_LINES], workload, (at, line) => fixed(slateCorrelation(at, line, workload).r, 3));

/** the best single line at ordering workload, on the rows every line has */
const bestSingle = [...PUBLISHED, ...RECENT_LINES]
  .map(([name, line]) => ({ name, line, rate: pairs(played, line, workload) }))
  .sort((a, b) => b.rate - a.rate)[0]!;

console.log(`\n  best single line at ordering workload: ${bestSingle.name} (${pct(bestSingle.rate)} on the rows every line has)`);

/* the raw volume: projected targets and carries against the real counts */

const plain = (xs: number[], ys: number[]) => {
  const mx = mean(xs);
  const my = mean(ys);

  return sum(xs.map((x, i) => (x - mx) * (ys[i]! - my))) /
    Math.sqrt(sum(xs.map((x) => (x - mx) ** 2)) * sum(ys.map((y) => (y - my) ** 2)));
};

interface Volume {
  name: string;
  targets: Line;
  carries: Line;
}

const VOLUMES: Volume[] = [
  { name: "Sleeper", targets: (r) => r.sleeperTargets, carries: (r) => r.sleeperCarries },
  { name: "ESPN", targets: (r) => r.espnTargets, carries: (r) => r.espnCarries },
  { name: "ours", targets: (r) => r.oursTargets, carries: (r) => r.oursCarries },
  {
    name: "average of the three",
    targets: (r) => (r.sleeperTargets + r.espnTargets + r.oursTargets) / 3,
    carries: (r) => (r.sleeperCarries + r.espnCarries + r.oursCarries) / 3,
  },
  {
    name: "his last four games",
    targets: (r) => r.example?.targetsRecent ?? NaN,
    carries: (r) => r.example?.carriesRecent ?? NaN,
  },
];

const counted = worked.filter((r) => r.example && Number.isFinite(r.espnRaw));

console.log(`\n  projected targets and carries against the real counts: correlation, and the average miss per game in brackets.`);
console.log(`  The ${counted.length} rows from week 5 on that all three sources project (ours starts in week 5).\n`);
console.log(`  ${"".padEnd(14)}${"rows".padStart(6)}` + VOLUMES.map((v) => v.name.padStart(24)).join(""));

for (const [what, position] of [["targets", "WR"], ["targets", "TE"], ["targets", "RB"], ["carries", "RB"], ["carries", "QB"]] as const) {
  const at = counted.filter((r) => r.position === position);
  const real = at.map((r) => (what === "targets" ? r.targets : r.carries));

  console.log(`  ${`${position} ${what}`.padEnd(14)}${String(at.length).padStart(6)}` + VOLUMES.map((v) => {
    const projected = at.map(what === "targets" ? v.targets : v.carries);

    return `${fixed(plain(projected, real), 3)} (${fixed(mean(projected.map((p, i) => Math.abs(p - real[i]!))))})`.padStart(24);
  }).join(""));
}

/* ---------- 2. what the workload miss is made of ---------- */

/**
 * The miss here is the week's workload less what the mix implied. The
 * slope is fitted on all three seasons, since this part describes the miss
 * and fits nothing to it; parts 3 and 4 fit it on the two seasons that
 * are not being scored.
 */
const impliedAll = impliedBy(every, mix);
const split = worked.filter((r) =>
  Number.isFinite(r.sideRecent) && Number.isFinite(r.shareRecent) && Number.isFinite(r.rateRecent));

interface Parts {
  miss: number;
  volume: number;
  share: number;
  both: number;
  usage: number;
  looks: number;
  quality: number;
}

const partsOf = new Map<Row, Parts>(split.map((r) => {
  const implied = impliedWork(impliedAll, r);
  const four = splitMiss({
    sideTotal: r.sideTotal, share: r.share, sideRecent: r.sideRecent, shareRecent: r.shareRecent, implied,
  });
  const two = splitByQuality({ workload: r.workload, counted: r.counted, rateRecent: r.rateRecent, implied });

  return [r, { miss: r.workload - implied, ...four, ...two }];
}));

/** a part of the miss, taken from its slate's average over the rows given */
const partColumn = (rows: Row[], part: keyof Parts): number[] => {
  const c = centredOver(rows, (r) => partsOf.get(r)![part]);

  return rows.map((r) => c.get(r)!);
};

console.log("\n=== 2. what the workload miss is made of ===\n");
console.log("  The miss is the week's workload less what the mix implied for it. Workload per point of the mix: " +
  POSITIONS.map((p) => `${p} ${fixed(impliedAll.get(p)!.slope)}`).join(", ") + ".");
console.log(`  ${split.length} rows: he and his side each have ${MIN_RECENT} or more games this season before the week (weeks 3 on).`);
console.log("  His workload is his side's total workload (every player's on the side added up) times his share of it.");
console.log("  The split is exact and in points of workload, not logs, because a workload can be nothing:");
console.log("    miss = his recent share x (side's total less its last-four average)        the side's volume");
console.log("         + side's last-four average x (his share less his last-four share)     his role");
console.log("         + the two differences multiplied                                      both at once");
console.log("         + his recent share x side's recent average, less what the mix implied  his recent usage against the mix");
console.log("  Each part's share of the variance of the miss is its covariance with the miss over the miss's variance,");
console.log("  inside a slate, so the four add up to 100%. The last part is known before kickoff; the first three are not.\n");
console.log(`  ${"".padEnd(6)}${"rows".padStart(6)}   sd of the miss   side's volume   his role   both at once   recent usage against the mix`);

const SPLIT_CUTS: [string, (r: Row) => boolean][] = [
  ["all", () => true],
  ...POSITIONS.map((p): [string, (r: Row) => boolean] => [p, (r) => r.position === p]),
];
const shareOfMiss = new Map<string, number[]>();

for (const [name, keep] of SPLIT_CUTS) {
  const at = split.filter(keep);
  const miss = partColumn(at, "miss");
  const shares = varianceShares(miss, (["volume", "share", "both", "usage"] as const).map((p) => partColumn(at, p)));

  shareOfMiss.set(name, shares);
  console.log(`  ${name.padEnd(6)}${String(at.length).padStart(6)}   ${fixed(sd(miss)).padStart(14)}   ` +
    `${pct(shares[0]!).padStart(13)}   ${pct(shares[1]!).padStart(8)}   ${pct(shares[2]!).padStart(12)}   ${pct(shares[3]!).padStart(28)}`);
}

console.log("\n  The same miss cut the other way: how many looks he got against what each look was worth.");
console.log(`  A look's usual worth is the position's ${EP_SEASONS[0]} average (` +
  POSITIONS.map((p) => {
    const w = lookWorth.get(p)!;

    return p === "QB"
      ? `QB pass ${fixed(w.pass)}, carry ${fixed(w.carry)}`
      : `${p} target ${fixed(w.target)}, carry ${fixed(w.carry)}`;
  }).join("; ") + ").");
console.log("    miss = his looks this week at his recent worth per look, less what the mix implied   number of looks");
console.log("         + his looks this week x (worth per look this week less his last-four worth)     quality of looks\n");
console.log(`  ${"".padEnd(6)}${"rows".padStart(6)}   number of looks   quality of looks`);

const qualityOfMiss = new Map<string, number[]>();

for (const [name, keep] of SPLIT_CUTS) {
  const at = split.filter(keep);
  const shares = varianceShares(partColumn(at, "miss"), [partColumn(at, "looks"), partColumn(at, "quality")]);

  qualityOfMiss.set(name, shares);
  console.log(`  ${name.padEnd(6)}${String(at.length).padStart(6)}   ${pct(shares[0]!).padStart(15)}   ${pct(shares[1]!).padStart(16)}`);
}

/* how much of each part can be seen before kickoff */

interface Scaled {
  w: number[];
  scale: number[];
}

/** a ridge with every column put on one scale first, so one penalty means the same for all */
function fitScaled(X: number[][], y: number[], lambda: number): Scaled {
  const scale = X[0]!.map((_, j) => Math.sqrt(mean(X.map((x) => x[j]! ** 2))) || 1);

  return { w: fitRidge(X.map((x) => x.map((v, j) => v / scale[j]!)), y, lambda), scale };
}

const readScaled = (fit: Scaled, x: number[]): number =>
  x.reduce((total, v, j) => total + (v / fit.scale[j]!) * fit.w[j]!, 0);

/**
 * A small least squares fit read held out: fitted on two seasons and read
 * on the third, for each season in turn. Columns and target are taken from
 * their group's average first (a slate, or a week for the sides). Returns
 * the fit's reading of each item's target, less the group's average.
 */
function heldOutFit<T>(
  items: T[],
  seasonOf: (t: T) => number,
  groupOf: (t: T) => string,
  columns: (t: T) => number[],
  target: (t: T) => number,
  fitBy: (t: T) => string = () => "",
): Map<T, number> {
  const X = new Map<T, number[]>();
  const y = new Map<T, number>();

  for (const group of groupBy(items, groupOf)) {
    const cols = group.map(columns);
    const means = cols[0]!.map((_, j) => mean(cols.map((c) => c[j]!)));
    const level = mean(group.map(target));

    group.forEach((t, i) => {
      X.set(t, cols[i]!.map((v, j) => v - means[j]!));
      y.set(t, target(t) - level);
    });
  }

  const out = new Map<T, number>();

  for (const part of groupBy(items, fitBy)) {
    for (const held of SEASONS) {
      const train = part.filter((t) => seasonOf(t) !== held);
      const fit = fitScaled(train.map((t) => X.get(t)!), train.map((t) => y.get(t)!), 1);

      for (const t of part.filter((u) => seasonOf(u) === held)) {
        out.set(t, readScaled(fit, X.get(t)!));
      }
    }
  }

  return out;
}

/* the side's total, one row per side per game */

interface SideWeek extends SideGame {
  recent: number;
  seasonAverage: number;
  impliedTotal: number;
  spread: number;
}

const sideWeeks: SideWeek[] = [];

for (const list of sideGames.values()) {
  list.forEach((game, i) => {
    const before = list.slice(0, i).map((g) => g.total);
    const fixture = gameOf.get(game.gameId);

    if (!SEASONS.includes(game.season) || game.week > LAST_WEEK || before.length < MIN_RECENT ||
      fixture?.totalLine === undefined || fixture.spreadLine === undefined) {
      return;
    }

    // spread_line is from the home side's view: positive means the home side is favoured
    const spread = fixture.homeTeamId === game.team ? fixture.spreadLine : -fixture.spreadLine;

    sideWeeks.push({
      ...game,
      recent: mean(before.slice(-RECENT_GAMES)),
      seasonAverage: mean(before),
      impliedTotal: fixture.totalLine / 2 + spread / 2,
      spread,
    });
  });
}

const sideWeekKey = (s: SideWeek) => `${s.season}|${s.week}`;

/** the correlation of two readings of a side's game, each from its week's average, with its error over the weeks */
function sideCorrelation(a: (s: SideWeek) => number, b: (s: SideWeek) => number): Correlation {
  return clusteredCorrelation(groupBy(sideWeeks, sideWeekKey).flatMap((week) => {
    const ma = mean(week.map(a));
    const mb = mean(week.map(b));

    return week.map((s) => ({ x: a(s) - ma, y: b(s) - mb, cluster: sideWeekKey(s) }));
  }));
}

const sideFit = heldOutFit(
  sideWeeks, (s) => s.season, sideWeekKey,
  (s) => [s.recent, s.seasonAverage, s.impliedTotal, s.spread], (s) => s.total,
);
/** the fit's reading of how far the side's total will be from its last-four average, against the week's other sides */
const sideOff = new Map<string, number>();

for (const week of groupBy(sideWeeks, sideWeekKey)) {
  const level = mean(week.map((s) => s.recent));

  for (const s of week) {
    sideOff.set(`${s.season}|${s.week}|${s.team}`, sideFit.get(s)! - (s.recent - level));
  }
}

const sideOffOf = (s: SideWeek) => sideOff.get(`${s.season}|${s.week}|${s.team}`)!;

console.log("\n  How much of each part can be seen before kickoff. Correlations are inside a week (sides) or a slate (players),");
console.log("  with a standard error from leaving out one week at a time. A fit is least squares on two seasons, read on the third.\n");
console.log(`  The side's total workload, ${sideWeeks.length} side-games with ${MIN_RECENT} or more earlier games this season and a betting line:`);
console.log(`    with its last-four average ${corrText(sideCorrelation((s) => s.total, (s) => s.recent))}, ` +
  `its season average ${corrText(sideCorrelation((s) => s.total, (s) => s.seasonAverage))}, ` +
  `its implied total ${corrText(sideCorrelation((s) => s.total, (s) => s.impliedTotal))}, ` +
  `the spread ${corrText(sideCorrelation((s) => s.total, (s) => s.spread))}`);
console.log(`    a fit on all four, held out: ${corrText(sideCorrelation((s) => s.total, (s) => sideFit.get(s)!))}`);
console.log(`    the part the miss is made of, the total less its last-four average: ` +
  `with the implied total ${corrText(sideCorrelation((s) => s.total - s.recent, (s) => s.impliedTotal))}, ` +
  `the spread ${corrText(sideCorrelation((s) => s.total - s.recent, (s) => s.spread))}, ` +
  `the fit ${corrText(sideCorrelation((s) => s.total - s.recent, sideOffOf))}`);

/* his share of the side's total, his role */

const roleRows = split.filter((r) => r.example !== undefined);
const ownShare = (r: Row) => (r.position === "RB" ? r.example!.backfieldShareRecent : r.example!.targetShareRecent);
const roleColumns = (r: Row) => [
  r.shareRecent,
  r.shareSeason - r.shareRecent,
  r.example!.snapRecent,
  ownShare(r),
  r.example!.absenceShare,
  r.example!.qbAbsenceShare,
];
/** the share of his side's recent total that the mix has him down for, less his recent share */
const mixShareOff = (r: Row) => impliedWork(impliedAll, r) / r.sideRecent - r.shareRecent;
const roleFit = heldOutFit(roleRows, (r) => r.season, slateKey, roleColumns, (r) => r.share - r.shareRecent, (r) => r.position);
const roleFitWithMix = heldOutFit(
  roleRows, (r) => r.season, slateKey, (r) => [...roleColumns(r), mixShareOff(r)],
  (r) => r.share - r.shareRecent, (r) => r.position,
);

/* the worth of each look */

const qualityColumns = (r: Row) => [
  r.rateRecent,
  r.rateSeason - r.rateRecent,
  r.example!.impliedTotal,
  r.example!.spread,
];
const rateOff = (r: Row) => r.workload / Math.max(r.counted, 0.5) - r.rateRecent;
const qualityFit = heldOutFit(roleRows, (r) => r.season, slateKey, qualityColumns, rateOff, (r) => r.position);

console.log(`\n  His share of the side's total, the ${roleRows.length} rows above from week 5 on (where the weekly model's inputs exist):`);
console.log(`  ${"".padEnd(6)}${"rows".padStart(6)}   share with: last-four share   season share     snap share   ` +
  `| share less last-four share with: teammates' work out   the fit, held out   the fit with the mix added`);

for (const [name, keep] of SPLIT_CUTS) {
  const at = roleRows.filter(keep);
  const change: Line = (r) => r.share - r.shareRecent;

  console.log(`  ${name.padEnd(6)}${String(at.length).padStart(6)}   ` +
    `${corrText(slateCorrelation(at, (r) => r.share, (r) => r.shareRecent)).padStart(27)}   ` +
    `${corrText(slateCorrelation(at, (r) => r.share, (r) => r.shareSeason)).padStart(12)}   ` +
    `${corrText(slateCorrelation(at, (r) => r.share, (r) => r.example!.snapRecent)).padStart(12)}   ` +
    `${corrText(slateCorrelation(at, change, (r) => r.example!.absenceShare)).padStart(55)}   ` +
    `${corrText(slateCorrelation(at, change, (r) => roleFit.get(r)!)).padStart(17)}   ` +
    `${corrText(slateCorrelation(at, change, (r) => roleFitWithMix.get(r)!)).padStart(26)}`);
}

console.log("    the fit reads his last-four share, his season share less it, snap share, target share (backfield share for a back),");
console.log("    teammates' work out and usual passer out; \"with the mix added\" also reads the share of the side's recent total the mix has him down for.");

console.log(`\n  The worth of each look (workload over the looks counted at the position's usual worth), the same rows:`);
console.log(`  ${"".padEnd(6)}${"rows".padStart(6)}   worth per look with: his last-four worth   his season's   ` +
  `| worth less last-four worth with: implied total   the fit, held out`);

for (const [name, keep] of SPLIT_CUTS) {
  const at = roleRows.filter(keep);
  const rate: Line = (r) => r.workload / Math.max(r.counted, 0.5);

  console.log(`  ${name.padEnd(6)}${String(at.length).padStart(6)}   ` +
    `${corrText(slateCorrelation(at, rate, (r) => r.rateRecent)).padStart(40)}   ` +
    `${corrText(slateCorrelation(at, rate, (r) => r.rateSeason)).padStart(12)}   ` +
    `${corrText(slateCorrelation(at, rateOff, (r) => r.example!.impliedTotal)).padStart(48)}   ` +
    `${corrText(slateCorrelation(at, rateOff, (r) => qualityFit.get(r)!)).padStart(17)}`);
}

console.log("    the fit reads his last-four worth per look, his season's less it, the side's implied total and the spread.");

/* each part's forecast against the part itself and against the mix's miss */

const FORECASTS: { name: string; part: keyof Parts; share: (name: string) => number; forecast: Line }[] = [
  {
    name: "the side's volume",
    part: "volume",
    share: (name) => shareOfMiss.get(name)![0]!,
    forecast: (r) => r.shareRecent * (sideOff.get(`${r.season}|${r.week}|${playerGames.get(`${r.season}|${r.playerId}`)!.find((g) => g.week === r.week)!.team}`) ?? NaN),
  },
  {
    name: "his role",
    part: "share",
    share: (name) => shareOfMiss.get(name)![1]!,
    forecast: (r) => r.sideRecent * roleFit.get(r)!,
  },
  {
    name: "quality of looks",
    part: "quality",
    share: (name) => qualityOfMiss.get(name)![1]!,
    forecast: (r) => r.countedRecent * qualityFit.get(r)!,
  },
];

console.log("\n  Each part's forecast from the fits above (none of which reads a published line), against the part itself and against the mix's whole miss:");
console.log(`  ${"".padEnd(20)}share of the miss's variance   forecast with the part itself   forecast with the mix's miss   by position (with the miss)`);

const forecastWithMiss = new Map<string, Correlation>();
const forecastWithPart = new Map<string, Correlation>();

for (const f of FORECASTS) {
  const at = roleRows.filter((r) => Number.isFinite(f.forecast(r)));
  const withPart = slateCorrelation(at, f.forecast, (r) => partsOf.get(r)![f.part]);
  const withMiss = slateCorrelation(at, f.forecast, (r) => partsOf.get(r)!.miss);

  forecastWithMiss.set(f.name, withMiss);
  forecastWithPart.set(f.name, withPart);
  console.log(`  ${f.name.padEnd(20)}${pct(f.share("all")).padStart(28)}   ${corrText(withPart).padStart(29)}   ${corrText(withMiss).padStart(28)}   ` +
    POSITIONS.map((p) => `${p} ${corrText(slateCorrelation(at.filter((r) => r.position === p), f.forecast, (r) => partsOf.get(r)!.miss))}`).join(", "));
}

const usageWithMiss = slateCorrelation(roleRows, (r) => partsOf.get(r)!.usage, (r) => partsOf.get(r)!.miss);

console.log(`  ${"recent usage against the mix".padEnd(20)}${pct(shareOfMiss.get("all")![3]!).padStart(20)}   ${"known before kickoff".padStart(29)}   ${corrText(usageWithMiss).padStart(28)}   ` +
  POSITIONS.map((p) => `${p} ${corrText(slateCorrelation(roleRows.filter((r) => r.position === p), (r) => partsOf.get(r)!.usage, (r) => partsOf.get(r)!.miss))}`).join(", "));

/* ---------- 3. a workload projection ---------- */

/** the rows the projection reads: the ones the weekly model has inputs for, which start in week 5 */
const readable = every.filter((r) => r.example !== undefined);

const INPUT_NAMES = [
  "Sleeper's line", "ESPN's line", "our line", "Sleeper's targets", "Sleeper's carries", "ESPN's targets", "ESPN's carries",
  "workload last game", "workload last four", "workload this season", "snap share", "target share (backfield share for a back)",
  "implied total", "spread", "teammates' work out", "usual passer out",
];

function inputsOf(r: Row): number[] {
  const e = r.example!;

  return [
    r.sleeper, r.espn, r.ours, r.sleeperTargets, r.sleeperCarries, r.espnTargets, r.espnCarries,
    r.workLast, r.workFour, r.workSeason, e.snapRecent, ownShare(r),
    e.impliedTotal, e.spread, e.absenceShare, e.qbAbsenceShare,
  ];
}

/**
 * Every input less its slate's average over the rows the projection reads.
 * Those are other players' numbers from the same week, all known before
 * kickoff, so this is the same for a fit and for its use.
 */
const centredInputs = new Map<Row, number[]>();

for (const slate of groupBy(readable, slateKey)) {
  const cols = slate.map(inputsOf);
  const means = cols[0]!.map((_, j) => mean(cols.map((c) => c[j]!).filter(Number.isFinite)));

  slate.forEach((r, i) => centredInputs.set(r, cols[i]!.map((v, j) => (Number.isFinite(v) ? v - means[j]! : 0))));
}

interface Projection {
  /** for a row of the fitting seasons, from a fit on the other fitting season */
  inner: Map<Row, number>;
  /** for a row of the held out season, from a fit on both fitting seasons */
  held: Map<Row, number>;
  says: string;
}

/**
 * A ridge per position on a target taken from its slate's average, with
 * the penalty picked on the fitting seasons: each is fitted alone and read
 * on the other, and the penalty with the smaller squared error wins. The
 * readings from that are kept, because whatever turns the projection into
 * points has to be fitted on readings no better than the held out ones.
 */
function nestedRidge(fitOn: Row[], heldOut: Row[], target: Line): Projection {
  const inner = new Map<Row, number>();
  const held = new Map<Row, number>();
  const said: string[] = [];
  const x = (r: Row) => centredInputs.get(r)!;

  for (const position of POSITIONS) {
    const at = fitOn.filter((r) => r.position === position);
    const train = at.filter((r) => Number.isFinite(target(r)));
    const y = centredOver(train, target);
    const seasons = [...new Set(train.map((r) => r.season))];
    let best: { lambda: number; error: number; read: Map<Row, number> } | undefined;

    for (const lambda of PENALTIES) {
      const read = new Map<Row, number>();
      let error = 0;

      for (const season of seasons) {
        const others = train.filter((r) => r.season !== season);
        const fit = fitScaled(others.map(x), others.map((r) => y.get(r)!), lambda);

        for (const r of at.filter((u) => u.season === season)) {
          read.set(r, readScaled(fit, x(r)));

          if (y.has(r)) {
            error += (y.get(r)! - read.get(r)!) ** 2;
          }
        }
      }

      if (!best || error < best.error) {
        best = { lambda, error, read };
      }
    }

    const fit = fitScaled(train.map(x), train.map((r) => y.get(r)!), best!.lambda);

    best!.read.forEach((v, r) => inner.set(r, v));
    heldOut.filter((r) => r.position === position).forEach((r) => held.set(r, readScaled(fit, x(r))));
    said.push(`${position} ${best!.lambda}`);
  }

  return { inner, held, says: `penalty ${said.join(", ")}` };
}

const POSITION_CODE: Record<string, number> = { QB: 0, RB: 1, WR: 2, TE: 3 };
const treeInputs = (r: Row) => [...inputsOf(r).map((v) => (Number.isFinite(v) ? v : 0)), r.mix, POSITION_CODE[r.position]!];

/**
 * One boosted tree over all four positions on the same target, reading
 * each row's own numbers, not centred ones, so a split means the same when
 * it is fitted and when it is used. The readings are taken from their
 * slate's average afterwards, as the ridge's are by construction.
 */
function nestedTree(fitOn: Row[], heldOut: Row[], target: Line): Projection {
  const train = fitOn.filter((r) => Number.isFinite(target(r)));
  const y = centredOver(train, target);
  const read = (from: Row[], to: Row[]): Map<Row, number> => {
    const model = fitGbm(from.map(treeInputs), from.map((r) => y.get(r)!), TREE);

    return centredOver(to, (r) => predictGbm(model, treeInputs(r)));
  };
  const inner = new Map<Row, number>();

  for (const season of new Set(train.map((r) => r.season))) {
    read(train.filter((r) => r.season !== season), fitOn.filter((r) => r.season === season))
      .forEach((v, r) => inner.set(r, v));
  }

  return {
    inner,
    held: read(train, heldOut),
    says: `${TREE.trees} trees, depth ${TREE.depth}, ${TREE.minLeaf} rows per leaf at least`,
  };
}

/** everything fitted with one season held out */
interface Fold {
  held: number;
  implied: Map<string, Implied>;
  ridge: Projection;
  tree: Projection;
  direct: Projection;
}

const folds: Fold[] = SEASONS.map((held) => {
  const fitOn = readable.filter((r) => r.season !== held);
  const heldOut = readable.filter((r) => r.season === held);
  const implied = impliedBy(every.filter((r) => r.season !== held), mix);
  // the target is the workload less what the mix implied, so a penalty pulls the projection toward the mix
  const miss: Line = (r) => r.workload - implied.get(r.position)!.slope * r.mix;

  return {
    held,
    implied,
    ridge: nestedRidge(fitOn, heldOut, miss),
    tree: nestedTree(fitOn, heldOut, miss),
    direct: nestedRidge(fitOn, heldOut, (r) => r.actual - r.mix),
  };
});

const foldOf = new Map(folds.map((f) => [f.held, f]));
/** the workload each row's own held out fit implies for the mix */
const impliedHeld: Line = (r) => impliedWork(foldOf.get(r.season)!.implied, r);
/** a projected workload: what the mix implies, plus the fit's correction where the fit reads the row */
const projected = (which: "ridge" | "tree"): Line => (r) =>
  impliedHeld(r) + (foldOf.get(r.season)![which].held.get(r) ?? 0);

const scoredWork = readable.filter((r) => Number.isFinite(r.workload));
const WORK_LINES: [string, Line][] = [
  ...PUBLISHED.filter(([name]) => name !== "ours" && name !== "the 0.8 line"),
  ...RECENT_LINES.slice(0, 1),
  ["the ridge", projected("ridge")],
  ["the boosted tree", projected("tree")],
];
/** the yardstick: the best single line of part 1, the mix where his recent workload is missing */
const yardstick: Line = (r) => (Number.isFinite(bestSingle.line(r)) ? bestSingle.line(r) : r.mix);

console.log("\n=== 3. a workload projection, fitted on two seasons and scored on the third ===\n");
console.log(`  Per position, from ${INPUT_NAMES.length} inputs fixed in advance: ${INPUT_NAMES.join(", ")}.`);
console.log("  The target is the week's workload less what the mix implied; inputs and target are taken from their slate's average.");
console.log(`  The ridge's penalty is picked from ${PENALTIES.join(", ")} on the two fitting seasons (one fitted, the other read, both ways).`);
console.log(`  The tree is one for all positions, fixed in advance: ${folds[0]!.tree.says}, rate ${TREE.rate}.`);
console.log(`  Scored on the ${scoredWork.length} rows it reads that have a workload (week 5 on). The thing ordered is the WORKLOAD.\n`);
console.log("  pairs ordered right by workload");
orderTable(scoredWork, WORK_LINES, workload, (at, line) => pct(pairs(at, line, workload)));
console.log("\n  correlation with the workload inside a slate");
orderTable(scoredWork, WORK_LINES, workload, (at, line) => fixed(slateCorrelation(at, line, workload).r, 3));

console.log(`\n  gain in workload pairs over the best single line of part 1 (${bestSingle.name}), with the standard error over the weeks and weeks ahead/behind`);
console.log(`  ${"".padEnd(20)}` + SEASONS.map((s) => String(s).padStart(24)).join("") + "all three".padStart(24) +
  POSITIONS.map((p) => p.padStart(16)).join(""));

const workGain = new Map<string, Gain>();

for (const [name, line] of WORK_LINES.slice(-2)) {
  const all = gainOver(scoredWork, line, yardstick, workload);

  workGain.set(name, all);
  console.log(`  ${name.padEnd(20)}` +
    SEASONS.map((s) => gainText(gainOver(scoredWork.filter((r) => r.season === s), line, yardstick, workload)).padStart(24)).join("") +
    gainText(all).padStart(24) +
    POSITIONS.map((p) => {
      const g = gainOver(scoredWork.filter((r) => r.position === p), line, yardstick, workload);

      return `${pts(g.gain)} (${pts(g.se).replace("+", "")})`.padStart(16);
    }).join(""));
}

const ridgeCorr = slateCorrelation(scoredWork, projected("ridge"), workload);
const treeCorr = slateCorrelation(scoredWork, projected("tree"), workload);
const yardCorr = slateCorrelation(scoredWork, yardstick, workload);

console.log(`\n  correlation with the workload, with its error: ${bestSingle.name} ${corrText(yardCorr)}, ` +
  `the ridge ${corrText(ridgeCorr)}, the boosted tree ${corrText(treeCorr)}`);
console.log(`  share of the variance of the mix's workload miss the ridge's correction explains, held out: ` +
  `${pct(slateCorrelation(scoredWork, (r) => foldOf.get(r.season)!.ridge.held.get(r)!, (r) => r.workload - impliedHeld(r)).r ** 2)}` +
  ` (the tree's ${pct(slateCorrelation(scoredWork, (r) => foldOf.get(r.season)!.tree.held.get(r)!, (r) => r.workload - impliedHeld(r)).r ** 2)})`);
console.log("  what the ridge chose: " + folds.map((f) => `${f.held} held out: ${f.ridge.says}`).join("; "));

/* the ridge's weights for the last season, in points of workload for a typical move of each input */

{
  const fitOn = readable.filter((r) => r.season !== SEASONS.at(-1) && Number.isFinite(r.workload));
  const fold = foldOf.get(SEASONS.at(-1)!)!;

  console.log(`\n  the ridge's weights with ${SEASONS.at(-1)} held out: points of workload for one standard deviation of each input inside a slate`);
  console.log(`  ${"".padEnd(44)}` + POSITIONS.map((p) => p.padStart(8)).join(""));

  const weights = POSITIONS.map((position) => {
    const train = fitOn.filter((r) => r.position === position);
    const y = centredOver(train, (r) => r.workload - fold.implied.get(position)!.slope * r.mix);
    const lambda = Number(fold.ridge.says.match(new RegExp(`${position} (\\d+)`))![1]);

    return fitScaled(train.map((r) => centredInputs.get(r)!), train.map((r) => y.get(r)!), lambda).w;
  });

  INPUT_NAMES.forEach((name, j) => {
    console.log(`  ${name.padEnd(44)}` + weights.map((w) => `${w[j]! >= 0 ? "+" : ""}${w[j]!.toFixed(2)}`.padStart(8)).join(""));
  });
}

/* ---------- 4. does it turn into points? ---------- */

/** the slope of y on x over the rows, with the week as the cluster; nothing to say reads as no correction */
function slopeOver(rows: Row[], x: Map<Row, number>, y: Map<Row, number>): number {
  const slope = clusteredSlope(rows.map((r) => ({ x: x.get(r)!, y: y.get(r)!, cluster: weekKey(r) }))).slope;

  return Number.isFinite(slope) ? slope : 0;
}

/** his points per point of workload, from his earlier games this season and all of last season */
const efficiency = (r: Row, shrink: number): number =>
  shrunkRate(r.scoredBefore, r.workBefore, positionRate.get(`${r.season - 1}|${r.position}`)!, shrink);

interface Way {
  name: string;
  /** the line for every row, each from the fits that held its season out */
  line: Map<Row, number>;
  /** what was fitted, season by season */
  says: Map<number, string>;
  cheat?: boolean;
}

const WAY_NAMES = {
  gap: "a. mix + k x the ridge's workload gap",
  gapTree: "a. the same with the tree's gap",
  rate: "b. projected workload x his efficiency, blended",
  rateOnly: "b0. control: the mix's implied workload x his efficiency, blended",
  direct: "c. a points ridge on the same inputs",
  cheatAtK: "cheat: the TRUE workload gap at a's k",
  cheatOwnK: "cheat: the TRUE workload gap at its own best k",
} as const;

const ways = new Map<string, Way>(Object.values(WAY_NAMES).map((name) =>
  [name, { name, line: new Map(), says: new Map(), cheat: name.startsWith("cheat") }]));

for (const fold of folds) {
  const fitRows = every.filter((r) => r.season !== fold.held);
  const heldRows = every.filter((r) => r.season === fold.held);
  const fitRead = fitRows.filter((r) => r.example !== undefined);
  const heldRead = heldRows.filter((r) => r.example !== undefined);
  const impliedOf: Line = (r) => impliedWork(fold.implied, r);
  /** what the mix missed in points, from its slate's average over the rows the projection reads */
  const pointsMiss = centredOver(fitRead, (r) => r.actual - r.mix);
  const perPosition = <T>(f: (position: string, at: Row[]) => T) =>
    new Map(POSITIONS.map((p) => [p, f(p, fitRead.filter((r) => r.position === p))]));
  const told = (m: Map<string, number>, places = 2) => POSITIONS.map((p) => `${p} ${fixed(m.get(p)!, places)}`).join(", ");
  const set = (name: string, r: Row, value: number) => ways.get(name)!.line.set(r, value);

  // a. the mix plus k times the projected workload gap, k the slope of the points miss on the gap
  for (const [name, projection] of [[WAY_NAMES.gap, fold.ridge], [WAY_NAMES.gapTree, fold.tree]] as const) {
    const k = perPosition((_, at) => slopeOver(at, projection.inner, pointsMiss));

    heldRows.forEach((r) => set(name, r, r.mix + k.get(r.position)! * (projection.held.get(r) ?? 0)));
    ways.get(name)!.says.set(fold.held, `k ${told(k)}`);
  }

  const kOfGap = perPosition((_, at) => slopeOver(at, fold.ridge.inner, pointsMiss));

  // the cheat: the same correction with the true workload gap, on every row that has a workload
  const trueGapFit = centredOver(fitRows.filter((r) => Number.isFinite(r.workload)), (r) => r.workload - impliedOf(r));
  const trueGapHeld = centredOver(heldRows.filter((r) => Number.isFinite(r.workload)), (r) => r.workload - impliedOf(r));
  const pointsMissAll = centredOver(fitRows.filter((r) => Number.isFinite(r.workload)), (r) => r.actual - r.mix);
  const kOfTruth = new Map(POSITIONS.map((p) =>
    [p, slopeOver([...trueGapFit.keys()].filter((r) => r.position === p), trueGapFit, pointsMissAll)]));

  heldRows.forEach((r) => {
    set(WAY_NAMES.cheatAtK, r, r.mix + kOfGap.get(r.position)! * (trueGapHeld.get(r) ?? 0));
    set(WAY_NAMES.cheatOwnK, r, r.mix + kOfTruth.get(r.position)! * (trueGapHeld.get(r) ?? 0));
  });
  ways.get(WAY_NAMES.cheatAtK)!.says.set(fold.held, `k ${told(kOfGap)}`);
  ways.get(WAY_NAMES.cheatOwnK)!.says.set(fold.held, `k ${told(kOfTruth)}`);

  // b. projected workload times his own points per point of workload, blended with the mix.
  // The shrink is the one that best turns a TRUE workload into points on the fitting seasons.
  const shrink = new Map(POSITIONS.map((position) => {
    const at = fitRows.filter((r) => r.position === position && Number.isFinite(r.workload));
    const errors = SHRINKS.map((s) => sum(at.map((r) => (r.actual - r.workload * efficiency(r, s)) ** 2)));

    return [position, SHRINKS[errors.indexOf(Math.min(...errors))]!];
  }));
  const rate: Line = (r) => efficiency(r, shrink.get(r.position)!);

  for (const [name, correction] of [
    [WAY_NAMES.rate, (r: Row, inner: boolean) => (inner ? fold.ridge.inner : fold.ridge.held).get(r) ?? 0],
    [WAY_NAMES.rateOnly, () => 0],
  ] as const) {
    const swing = (rows: Row[], inner: boolean) =>
      centredOver(rows, (r) => (impliedOf(r) + correction(r, inner)) * rate(r) - r.mix);
    const fitSwing = swing(fitRead, true);
    const heldSwing = swing(heldRead, false);
    const share = perPosition((_, at) => slopeOver(at, fitSwing, pointsMiss));

    heldRows.forEach((r) => set(name, r, r.mix + share.get(r.position)! * (heldSwing.get(r) ?? 0)));
    ways.get(name)!.says.set(fold.held,
      `shrink ${POSITIONS.map((p) => `${p} ${shrink.get(p)}`).join(", ")}; share ${told(share)}`);
  }

  // c. the comparison that skips workload: the points miss fitted directly
  heldRows.forEach((r) => set(WAY_NAMES.direct, r, r.mix + (fold.direct.held.get(r) ?? 0)));
  ways.get(WAY_NAMES.direct)!.says.set(fold.held, fold.direct.says);
}

const lineOf = (way: Way): Line => (r) => way.line.get(r)!;
const fromWeekFive = every.filter((r) => r.example !== undefined);

console.log("\n=== 4. does it turn into points? gain in POINTS pairs against the mix, each season scored by fits on the other two ===\n");
console.log(`  The mix orders the points right ${SEASONS.map((s) => `${pct(pairs(every.filter((r) => r.season === s), mix))} in ${s}`).join(", ")}, ` +
  `${pct(pairs(every, mix))} over all ${every.length} rows; the 0.8 line ${pct(pairs(every, shipped))}.`);
console.log("  Every way leaves a row it cannot read (weeks 1 to 4, and a player the weekly model has no inputs for) on the mix,");
console.log("  and adds a correction that averages nothing over a slate, so the mix's level stays.");
console.log("  A cell is the gain in points of pair accuracy, its standard error over the weeks in brackets, and weeks ahead/behind.\n");
console.log(`  ${"way".padEnd(66)}` + SEASONS.map((s) => String(s).padStart(24)).join("") +
  "all three".padStart(24) + "rows it reads".padStart(24) + "against the 0.8 line".padStart(24));

const pointGain = new Map<string, Gain>();

for (const way of ways.values()) {
  const line = lineOf(way);
  const all = gainOver(every, line, mix);

  pointGain.set(way.name, all);
  console.log(`  ${way.name.padEnd(66)}` +
    SEASONS.map((s) => gainText(gainOver(every.filter((r) => r.season === s), line, mix)).padStart(24)).join("") +
    gainText(all).padStart(24) +
    gainText(gainOver(fromWeekFive, line, mix)).padStart(24) +
    gainText(gainOver(every, line, shipped)).padStart(24));
}

console.log(`\n  "rows it reads" is the ${fromWeekFive.length} rows from week 5 on that the projection reads, where the mix orders ${pct(pairs(fromWeekFive, mix))} right.`);
console.log("\n  by position, all three seasons: gain against the mix (standard error over the weeks)");
console.log(`  ${"way".padEnd(66)}` + POSITIONS.map((p) => p.padStart(18)).join(""));

for (const way of ways.values()) {
  console.log(`  ${way.name.padEnd(66)}` + POSITIONS.map((p) => {
    const g = gainOver(every.filter((r) => r.position === p), lineOf(way), mix);

    return `${pts(g.gain)} (${pts(g.se).replace("+", "")})`.padStart(18);
  }).join(""));
}

console.log("\n  average miss in points per player-week (the mix in brackets)");
console.log(`  ${"way".padEnd(66)}` + SEASONS.map((s) => String(s).padStart(18)).join("") + "all three".padStart(18));

for (const way of ways.values()) {
  const miss = (rows: Row[], line: Line) => mean(rows.map((r) => Math.abs(line(r) - r.actual)));
  const cell = (rows: Row[]) => `${fixed(miss(rows, lineOf(way)))} (${fixed(miss(rows, mix))})`.padStart(18);

  console.log(`  ${way.name.padEnd(66)}` + SEASONS.map((s) => cell(every.filter((r) => r.season === s))).join("") + cell(every));
}

console.log(`\n  what each fit chose with ${SEASONS.at(-1)} held out (fitted on ${SEASONS.slice(0, -1).join(" and ")}), per position`);

for (const way of ways.values()) {
  console.log(`    ${way.name}: ${way.says.get(SEASONS.at(-1)!)}`);
}

console.log("    workload per point of the mix: " +
  POSITIONS.map((p) => `${p} ${fixed(foldOf.get(SEASONS.at(-1)!)!.implied.get(p)!.slope)}`).join(", "));

/* ---------- 5. what this says ---------- */

const mixWork = pairs(worked, mix, workload);
const fourWork = pairs(played, (r) => r.workFour, workload);
const mixWorkPlayed = pairs(played, mix, workload);
const ridgeGain = workGain.get("the ridge")!;
const treeGain = workGain.get("the boosted tree")!;
const clear = (g: Gain) => Math.abs(g.gain) > 2 * g.se;
const verdict = (g: Gain) => (clear(g) ? (g.gain > 0 ? "a gain clear of its error" : "a loss clear of its error") : "inside its error");
const real = [...ways.values()].filter((w) => !w.cheat);
const bestWay = real.map((w) => ({ w, g: pointGain.get(w.name)! })).sort((a, b) => b.g.gain - a.g.gain)[0]!;
const allShares = shareOfMiss.get("all")!;
const PART_NAMES = ["the side's volume", "his role", "quality of looks"] as const;
const room = new Map<string, number>([
  [PART_NAMES[0], allShares[0]!], [PART_NAMES[1], allShares[1]!], [PART_NAMES[2], qualityOfMiss.get("all")![1]!],
]);
const biggest = [...room].sort((a, b) => b[1] - a[1])[0]!;
const leastSeen = PART_NAMES.map((name) => ({ name, r: forecastWithPart.get(name)!.r })).sort((a, b) => a.r - b.r)[0]!;

console.log("\n=== 5. what this says ===\n");
console.log(`  Is workload projectable beyond the published lines? The mix already orders the week's workload right ${pct(mixWork)} of the time, ` +
  `against ${pct(pairs(worked, mix))} for the points, so workload is far more predictable than points and the lines already hold most of what can be known. ` +
  `His last four games' workload alone gets ${pct(fourWork)} where the mix gets ${pct(mixWorkPlayed)}.`);
console.log(`  By how much? The ridge on ${INPUT_NAMES.length} inputs moves workload pairs ${pts(ridgeGain.gain)} points over ${bestSingle.name} ` +
  `(standard error ${pts(ridgeGain.se).replace("+", "")}, ahead in ${ridgeGain.ahead} weeks out of ${ridgeGain.weeks}, ${verdict(ridgeGain)}), ` +
  `and the correlation from ${fixed(yardCorr.r, 3)} to ${fixed(ridgeCorr.r, 3)}; the boosted tree ${pts(treeGain.gain)} (${pts(treeGain.se).replace("+", "")}, ${verdict(treeGain)}).`);
console.log(`  Which part has the room? Of the variance of the mix's workload miss, ${PART_NAMES.map((n) => `${n} is ${pct(room.get(n)!)}`).join(", ")} ` +
  `(the first two are one cut of the miss and the third is another, so they are not meant to add up). ` +
  `The biggest is ${biggest[0]}. Before kickoff, a fit that reads no published line sees ` +
  PART_NAMES.map((n) => `${n} at a correlation of ${corrText(forecastWithPart.get(n)!)}`).join(", ") +
  `, so the least predictable is ${leastSeen.name}; and what those forecasts add on the mix's miss is ` +
  PART_NAMES.map((n) => `${corrText(forecastWithMiss.get(n)!)} for ${n}`).join(", ") + ".");
console.log(`  Does anything beat the mix on points? The best of the ways that cheat nothing is "${bestWay.w.name}" at ${pts(bestWay.g.gain)} points of pair accuracy ` +
  `(standard error ${pts(bestWay.g.se).replace("+", "")}, ahead in ${bestWay.g.ahead} weeks and behind in ${bestWay.g.behind} out of ${bestWay.g.weeks}): ${verdict(bestWay.g)}. ` +
  real.filter((w) => w !== bestWay.w).map((w) => `${w.name.split(".")[0]} ${pts(pointGain.get(w.name)!.gain)}`).join(", ") + " for the others. " +
  `A perfect workload projection through the same conversion would be worth ${pts(pointGain.get(WAY_NAMES.cheatAtK)!.gain)} at the fitted k ` +
  `and ${pts(pointGain.get(WAY_NAMES.cheatOwnK)!.gain)} at its own, so the conversion is not what stands in the way: the projection is.`);
