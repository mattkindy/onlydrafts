/**
 * What our weekly line misses that something on disk could have told it.
 *
 * Every bench so far tested one idea against Sleeper and ESPN, whose
 * history is three seasons, which cannot see a gain much under a third of
 * a point of pair accuracy. This looks the other way round: our own line,
 * rebuilt walk forward for 2019 to 2026 (the ridge fitted on the seasons
 * before each one), and what it missed, against every signal the files
 * here can give, most of them unused:
 *
 *   - inputs the weekly model builds and does not use (target share,
 *     backfield share, catches, depth rank, practice, staff);
 *   - from the play by play touches (2021 on): his cut of his side's
 *     red-zone targets and carries and of the carries inside the five,
 *     end-zone targets, average depth of target, deep share, yards after
 *     the catch, catch rate, touchdowns per touch, and his touches last
 *     game against the three before;
 *   - from who was on the field (2022 on): the share of his side's pass
 *     plays he was out for, which is routes as near as the files get,
 *     and its trend;
 *   - last season's scoring share as scoringShare.ts measures it;
 *   - the pace of both sides, rest, the division, wind and cold.
 *
 * 1. Each signal, by position: the correlation with what our line missed
 *    within each slate (one position in one week), its t over the weeks,
 *    and the seasons it keeps its sign in.
 * 2. The strongest, as a correction fitted on earlier seasons only and
 *    added to our line: pair accuracy and squared error on the seasons
 *    after, one at a time and together.
 * 3. A boosted tree on what our line missed, with everything, walk
 *    forward, to find what no straight line would.
 * 4. The same signals against what Sleeper missed, 2024 to 2026, which is
 *    the test that says whether any of it is news.
 *
 * Rows are players whose line is five points or more, half a point a
 * catch, as the slate scorecard counts them.
 *
 * Run: npx tsx scripts/signalScan.ts
 * Needs data/raw, and data/curated/touches.csv, onField.csv, redZone.csv,
 * teamTendencyWeeks.csv and sleeperWeekly.csv.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { addPairs, emptyTally, pairRate } from "../src/backtest/pairs.js";
import { fitGbm, predictGbm } from "../src/backtest/gbm.js";
import { fitRidge, predictRidge } from "../src/backtest/ridge.js";
import { parseCsv } from "../src/data/csv.js";
import { loadGames } from "../src/data/nflverse.js";
import { espnKey, espnPointsUnder, loadEspnWeekly } from "../src/data/espnProjections.js";
import { parseWeekly, projectionKey, sleeperPointsUnder } from "../src/data/sleeperProjections.js";
import { SHIPPED_MIX } from "../src/features/sleeperBlend.js";
import { fitWeeklyByPosition, POSITION_EXTRAS, predictWeeklyByPosition } from "../src/features/fitWeeklyByPosition.js";
import { scoringShare } from "../src/features/scoringShare.js";
import type { WeeklyExample } from "../src/features/weekly.js";
import { weeklyExamplesForSeason } from "../src/features/weeklyModel.js";
import { setScoring } from "../src/scoring/active.js";
import { presets } from "../src/scoring/fantasyPoints.js";

const ROOT = join(import.meta.dirname, "..");
const CURATED = join(ROOT, "data/curated");
const POSITIONS = ["QB", "RB", "WR", "TE"];
const TRAIN_FROM = 2016;
const SCORED = [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];
const RELEVANT = 5;
const RECENT = 4;

setScoring(presets.half);

/* ---------- small sums ---------- */

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const sd = (xs: number[]) => {
  const m = mean(xs);

  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
const fixed = (n: number, places = 3) => (Number.isFinite(n) ? n.toFixed(places) : "–");
const signed = (n: number, places = 3) => (Number.isFinite(n) ? `${n >= 0 ? "+" : ""}${n.toFixed(places)}` : "–");

function corr(a: number[], b: number[]): number {
  const ma = mean(a);
  const mb = mean(b);
  let ab = 0;
  let aa = 0;
  let bb = 0;

  a.forEach((x, i) => {
    ab += (x - ma) * (b[i]! - mb);
    aa += (x - ma) ** 2;
    bb += (b[i]! - mb) ** 2;
  });

  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : NaN;
}

function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();

  for (const row of rows) {
    const k = key(row);
    const list = groups.get(k);

    if (list) {
      list.push(row);
    } else {
      groups.set(k, [row]);
    }
  }

  return groups;
}

/* ---------- our line, walk forward ---------- */

interface Row {
  e: WeeklyExample;
  ours: number;
  actual: number;
  miss: number;
  signals: Record<string, number>;
  sleeper?: number;
  /** ESPN at Sleeper's level for the position, Sleeper's own where ESPN has none */
  espn?: number;
}

const games = await loadGames();
const examplesBy = new Map<number, WeeklyExample[]>();
const lastSeason = Math.max(...SCORED);

for (let season = TRAIN_FROM; season <= lastSeason; season++) {
  examplesBy.set(season, (await weeklyExamplesForSeason(season, games)).filter((e) => POSITIONS.includes(e.position)));
}

const rows: Row[] = [];

for (const season of SCORED) {
  const past: WeeklyExample[] = [];

  for (let s = TRAIN_FROM; s < season; s++) {
    past.push(...examplesBy.get(s)!);
  }

  const ridge = fitWeeklyByPosition(past);

  for (const e of examplesBy.get(season)!) {
    const ours = predictWeeklyByPosition(ridge, e);

    if (ours < RELEVANT || !Number.isFinite(e.target)) {
      continue;
    }

    rows.push({ e, ours, actual: e.target, miss: e.target - ours, signals: {} });
  }
}

console.log(`${rows.length} player-weeks with our line at ${RELEVANT} or more, ${SCORED[0]} to ${lastSeason}`);

/* ---------- the signals ---------- */

const inModel = (position: string, name: string) => (POSITION_EXTRAS[position] ?? []).includes(name);

// from the weekly model's own example
const FROM_EXAMPLE: Record<string, (e: WeeklyExample) => number> = {
  targetShareRecent: (e) => e.targetShareRecent,
  backfieldShareRecent: (e) => (e.position === "RB" ? e.backfieldShareRecent : NaN),
  receptionsRecent: (e) => e.receptionsRecent,
  recYdsRecent: (e) => e.recYdsRecent,
  yardsPerTarget: (e) => (e.targetsRecent > 0 ? e.recYdsRecent / e.targetsRecent : NaN),
  yardsPerCarry: (e) => (e.carriesRecent > 0 ? e.rushYdsRecent / e.carriesRecent : NaN),
  gamesMissedRecent: (e) => e.gamesMissedRecent,
  gamesBehind: (e) => e.gamesBehind,
  depthStarter: (e) => (e.depthKnown ? (e.depthRank === 1 ? 1 : 0) : NaN),
  questionable: (e) => (e.questionable ? 1 : 0),
  limitedPractice: (e) => (e.limitedPractice ? 1 : 0),
  passTendency: (e) => e.passTendency,
  spread: (e) => e.spread,
  absenceShare: (e) => e.absenceShare,
  qbAbsenceShare: (e) => e.qbAbsenceShare,
  last4MinusSeason: (e) => e.last4 - e.seasonPpg,
  seasonMinusPrev: (e) => (e.prevPpg > 0 ? e.seasonPpg - e.prevPpg : NaN),
  newCoordinator: (e) => (e.staff.ocChanged ? 1 : 0),
};

for (const row of rows) {
  for (const [name, f] of Object.entries(FROM_EXAMPLE)) {
    row.signals[name] = f(row.e);
  }
}

// the play by play touches, 2021 on
interface Touch {
  week: number;
  offense: string;
  call: string;
  player: string;
  yardline: number;
  airYards: number;
  caught: boolean;
  touchdown: boolean;
  afterCatch: number;
}

const touchesBySeason = new Map<number, Touch[]>();

for (const r of parseCsv(readFileSync(join(CURATED, "touches.csv"), "utf8"))) {
  const season = Number(r["season"]);
  const list = touchesBySeason.get(season) ?? [];

  list.push({
    week: Number(r["week"]),
    offense: r["offense"] ?? "",
    call: r["playType"] ?? "",
    player: r["player"] ?? "",
    yardline: Number(r["yardline"]),
    airYards: r["airYards"] === "" ? NaN : Number(r["airYards"]),
    caught: r["caught"] === "1",
    touchdown: r["touchdown"] === "1",
    afterCatch: r["afterCatch"] === "" ? NaN : Number(r["afterCatch"]),
  });
  touchesBySeason.set(season, list);
}

type Tally = Record<string, number>;
const COUNTS = ["targets", "carries", "rzTargets", "rzCarries", "glCarries", "ezTargets", "deep", "caught", "tds", "air", "airN", "yac", "yacN"] as const;
const emptyCount = (): Tally => Object.fromEntries(COUNTS.map((c) => [c, 0]));

function addTouch(t: Tally, touch: Touch): void {
  if (touch.call === "pass") {
    t["targets"]! += 1;

    if (touch.yardline <= 20) t["rzTargets"]! += 1;
    if (Number.isFinite(touch.airYards)) {
      t["air"]! += touch.airYards;
      t["airN"]! += 1;
      if (touch.airYards >= 20) t["deep"]! += 1;
      if (touch.airYards >= touch.yardline) t["ezTargets"]! += 1;
    }
    if (touch.caught) {
      t["caught"]! += 1;
      if (Number.isFinite(touch.afterCatch)) {
        t["yac"]! += touch.afterCatch;
        t["yacN"]! += 1;
      }
    }
  } else if (touch.call === "run") {
    t["carries"]! += 1;
    if (touch.yardline <= 20) t["rzCarries"]! += 1;
    if (touch.yardline <= 5) t["glCarries"]! += 1;
  }

  if (touch.touchdown) t["tds"]! += 1;
}

const sumOf = (tallies: Tally[]): Tally => {
  const total = emptyCount();

  for (const t of tallies) {
    for (const c of COUNTS) total[c]! += t[c]!;
  }

  return total;
};
const share = (a: number, b: number) => (b > 0 ? a / b : NaN);

for (const [season, touches] of touchesBySeason) {
  // his tally and his side's, week by week
  const his = new Map<string, Map<number, Tally>>();
  const side = new Map<string, Tally>();
  const sideOf = new Map<string, string>();

  for (const touch of touches) {
    const weeks = his.get(touch.player) ?? new Map<number, Tally>();
    const t = weeks.get(touch.week) ?? emptyCount();

    addTouch(t, touch);
    weeks.set(touch.week, t);
    his.set(touch.player, weeks);
    sideOf.set(`${touch.player}|${touch.week}`, touch.offense);

    const key = `${touch.offense}|${touch.week}`;
    const s = side.get(key) ?? emptyCount();

    addTouch(s, touch);
    side.set(key, s);
  }

  for (const row of rows.filter((r) => r.e.season === season)) {
    const weeks = his.get(row.e.playerId);
    const before = weeks ? [...weeks.keys()].filter((w) => w < row.e.week).sort((a, b) => a - b) : [];

    if (before.length === 0) {
      continue;
    }

    const recent = before.slice(-RECENT);
    const mine = sumOf(recent.map((w) => weeks!.get(w)!));
    const theirs = sumOf(recent.map((w) => side.get(`${sideOf.get(`${row.e.playerId}|${w}`)}|${w}`) ?? emptyCount()));
    const seasonMine = sumOf(before.map((w) => weeks!.get(w)!));
    const seasonTheirs = sumOf(before.map((w) => side.get(`${sideOf.get(`${row.e.playerId}|${w}`)}|${w}`) ?? emptyCount()));
    const touchesOf = (t: Tally) => t["targets"]! + t["carries"]!;

    Object.assign(row.signals, {
      rzTargetShare: share(mine["rzTargets"]!, theirs["rzTargets"]!),
      rzCarryShare: share(mine["rzCarries"]!, theirs["rzCarries"]!),
      glCarryShare: share(mine["glCarries"]!, theirs["glCarries"]!),
      rzTouchShare: share(mine["rzTargets"]! + mine["rzCarries"]!, theirs["rzTargets"]! + theirs["rzCarries"]!),
      rzTouchShareSeason: share(seasonMine["rzTargets"]! + seasonMine["rzCarries"]!,
        seasonTheirs["rzTargets"]! + seasonTheirs["rzCarries"]!),
      rzTouchesPerGame: (mine["rzTargets"]! + mine["rzCarries"]!) / recent.length,
      ezTargetShare: share(mine["ezTargets"]!, theirs["ezTargets"]!),
      aDot: share(mine["air"]!, mine["airN"]!),
      deepShare: share(mine["deep"]!, mine["airN"]!),
      airShare: share(mine["air"]!, theirs["air"]!),
      yacPerCatch: share(mine["yac"]!, mine["yacN"]!),
      catchRate: share(mine["caught"]!, mine["targets"]!),
      tdPerTouchSeason: share(seasonMine["tds"]!, touchesOf(seasonMine)),
      touchTrend: before.length >= 4
        ? touchesOf(weeks!.get(before[before.length - 1]!)!) -
          mean(before.slice(-4, -1).map((w) => touchesOf(weeks!.get(w)!)))
        : NaN,
      sideRzPerGame: (theirs["rzTargets"]! + theirs["rzCarries"]!) / recent.length,
    });
  }
}

// who was on the field for his side's passes, 2022 on
const routesBySeason = new Map<number, { his: Map<string, Map<number, number>>; side: Map<string, number>; sideOf: Map<string, string> }>();

for (const r of parseCsv(readFileSync(join(CURATED, "onField.csv"), "utf8"))) {
  if (r["playType"] !== "pass") {
    continue;
  }

  const season = Number(r["season"]);
  const week = Number(r["week"]);
  const offense = r["offense"] ?? "";
  const cell = routesBySeason.get(season) ?? { his: new Map(), side: new Map(), sideOf: new Map() };

  cell.side.set(`${offense}|${week}`, (cell.side.get(`${offense}|${week}`) ?? 0) + 1);

  for (const playerId of (r["offenceOn"] ?? "").split(";")) {
    const weeks = cell.his.get(playerId) ?? new Map<number, number>();

    weeks.set(week, (weeks.get(week) ?? 0) + 1);
    cell.his.set(playerId, weeks);
    cell.sideOf.set(`${playerId}|${week}`, offense);
  }

  routesBySeason.set(season, cell);
}

for (const row of rows) {
  const cell = routesBySeason.get(row.e.season);
  const weeks = cell?.his.get(row.e.playerId);

  if (!cell || !weeks || row.e.position === "QB") {
    continue;
  }

  const before = [...weeks.keys()].filter((w) => w < row.e.week).sort((a, b) => a - b);
  const shareIn = (w: number) => share(weeks.get(w)!, cell.side.get(`${cell.sideOf.get(`${row.e.playerId}|${w}`)}|${w}`) ?? 0);

  if (before.length === 0) {
    continue;
  }

  const recent = before.slice(-RECENT);

  row.signals["routeShare"] = mean(recent.map(shareIn));
  row.signals["routeMinusSnap"] = row.signals["routeShare"]! - row.e.snapRecent;
  row.signals["routeTrend"] = before.length >= 4
    ? shareIn(before[before.length - 1]!) - mean(before.slice(-4, -1).map(shareIn))
    : NaN;
  row.signals["targetsPerRoute"] = row.e.targetsRecent > 0 && row.signals["routeShare"]! > 0
    ? row.e.targetsRecent / row.signals["routeShare"]!
    : NaN;
}

// last season's scoring share, as scoringShare.ts measures it
const redZone = new Map<string, Record<string, string>>();

for (const r of parseCsv(readFileSync(join(CURATED, "redZone.csv"), "utf8"))) {
  redZone.set(`${r["season"]}|${r["player"]}`, r);
}

for (const row of rows) {
  const r = redZone.get(`${row.e.season - 1}|${row.e.playerId}`);

  if (!r || row.e.position === "QB") {
    continue;
  }

  const n = (k: string) => Number(r[k] ?? 0);

  row.signals["scoringSharePrev"] = scoringShare(row.e.position, {
    redTargets: n("redTargets"), redCarries: n("redCarries"), goalCarries: n("goalCarries"), scores: n("scores"),
    teamRedTargets: n("teamRedTargets"), teamRedCarries: n("teamRedCarries"), teamGoalCarries: n("teamGoalCarries"),
    teamScores: n("teamScores"),
  });
}

// pace, rest, division and weather, from the fixture
const tendencies = new Map<string, { plays: number; passes: number }>();

for (const r of parseCsv(readFileSync(join(CURATED, "teamTendencyWeeks.csv"), "utf8"))) {
  tendencies.set(`${r["team"]}|${r["season"]}|${r["week"]}`, { plays: Number(r["plays"]), passes: Number(r["passes"]) });
}

const recentPlays = (team: string, season: number, week: number) => {
  const plays: number[] = [];

  for (let w = week - 1; w >= 1 && plays.length < RECENT; w--) {
    const t = tendencies.get(`${team}|${season}|${w}`);

    if (t) plays.push(t.plays);
  }

  return plays.length ? mean(plays) : NaN;
};
const fixture = new Map<string, { g: (typeof games)[number]; home: boolean }>(games.flatMap((g) => [
  [`${g.season}|${g.week}|${g.homeTeamId}`, { g, home: true }],
  [`${g.season}|${g.week}|${g.awayTeamId}`, { g, home: false }],
]));

for (const row of rows) {
  const { season, week, teamId, opponent } = row.e;
  const f = fixture.get(`${season}|${week}|${teamId}`);

  row.signals["pace"] = recentPlays(teamId, season, week);
  row.signals["oppPace"] = recentPlays(opponent, season, week);
  row.signals["bothPace"] = row.signals["pace"]! + row.signals["oppPace"]!;

  if (f) {
    const mine = f.home ? f.g.homeRest : f.g.awayRest;
    const theirs = f.home ? f.g.awayRest : f.g.homeRest;

    row.signals["restEdge"] = mine !== undefined && theirs !== undefined ? mine - theirs : NaN;
    row.signals["divisional"] = f.g.divisional ? 1 : 0;
    row.signals["wind"] = f.g.indoors ? 0 : f.g.wind ?? NaN;
    row.signals["cold"] = f.g.indoors ? 0 : f.g.temp !== undefined ? Math.max(0, 40 - f.g.temp) : NaN;
    row.signals["gameTotal"] = f.g.totalLine ?? NaN;
  }
}

// Sleeper's line, for the last part
const sleeperLines = parseWeekly(readFileSync(join(CURATED, "sleeperWeekly.csv"), "utf8"));

for (const row of rows) {
  const s = sleeperLines.get(projectionKey(row.e.season, row.e.week, row.e.playerId));

  if (s) {
    row.sleeper = sleeperPointsUnder(s, 0.5);
  }
}

const espnLines = await loadEspnWeekly();
const espnRaw = new Map<Row, number>();

for (const row of rows.filter((r) => r.sleeper !== undefined)) {
  const p = espnLines.get(espnKey(row.e.season, row.e.week, row.e.playerId));

  if (p) espnRaw.set(row, espnPointsUnder(p, presets.half));
}

for (const position of POSITIONS) {
  const both = [...espnRaw].filter(([r]) => r.e.position === position);
  const shift = mean(both.map(([r, e]) => r.sleeper! - e));

  for (const row of rows.filter((r) => r.e.position === position && r.sleeper !== undefined)) {
    const e = espnRaw.get(row);

    row.espn = e !== undefined ? e + shift : row.sleeper;
  }
}

const SIGNALS = [...new Set(rows.flatMap((r) => Object.keys(r.signals)))];

/* ---------- 1. each signal against what our line missed ---------- */

const slateKey = (r: Row) => `${r.e.season}|${r.e.week}|${r.e.position}`;

interface Scan {
  signal: string;
  position: string;
  rows: number;
  r: number;
  t: number;
  seasons: number;
  agree: number;
  bySeason: Map<number, number>;
}

/** the correlation within each slate of a signal with a miss, weighted by slate size, and its t over slates */
function scan(these: Row[], signal: string, miss: (r: Row) => number): Omit<Scan, "signal" | "position"> {
  const perSlate: { season: number; n: number; c: number }[] = [];

  for (const slate of groupBy(these, slateKey).values()) {
    const usable = slate.filter((r) => Number.isFinite(r.signals[signal]) && Number.isFinite(miss(r)));

    if (usable.length < 6) {
      continue;
    }

    const c = corr(usable.map((r) => r.signals[signal]!), usable.map(miss));

    if (Number.isFinite(c)) {
      perSlate.push({ season: usable[0]!.e.season, n: usable.length, c });
    }
  }

  const weight = perSlate.reduce((t, s) => t + s.n, 0);
  const r = perSlate.reduce((t, s) => t + s.c * s.n, 0) / weight;
  const cs = perSlate.map((s) => s.c);
  const t = mean(cs) / (sd(cs) / Math.sqrt(cs.length));
  const bySeason = new Map<number, number>();

  for (const [season, slates] of groupBy(perSlate, (s) => String(s.season))) {
    bySeason.set(Number(season), slates.reduce((a, s) => a + s.c * s.n, 0) / slates.reduce((a, s) => a + s.n, 0));
  }

  const agree = [...bySeason.values()].filter((c) => Math.sign(c) === Math.sign(r)).length;

  return { rows: weight, r, t, seasons: bySeason.size, agree, bySeason };
}

const results: Scan[] = [];

for (const position of POSITIONS) {
  const these = rows.filter((r) => r.e.position === position);

  for (const signal of SIGNALS) {
    const s = scan(these, signal, (r) => r.miss);

    if (s.seasons >= 2) {
      results.push({ signal, position, ...s });
    }
  }
}

console.log(`\n=== 1. ${SIGNALS.length} signals against what our line missed, within slates, by position ===\n`);
console.log("  each row: the weighted correlation, its t over the weeks, and the seasons that agree in sign");
console.log(`  ${results.length} signal-position pairs are tested, so a t of 3 or more in most seasons is the bar, not 2\n`);
console.log("  signal                 pos   rows      r       t   seasons   in model   by season");

for (const s of [...results].sort((a, b) => Math.abs(b.t) - Math.abs(a.t))) {
  if (Math.abs(s.t) < 2) {
    continue;
  }

  console.log(`  ${s.signal.padEnd(22)} ${s.position.padEnd(4)} ${String(s.rows).padStart(5)}  ${signed(s.r).padStart(6)}  ${signed(s.t, 1).padStart(6)}   ` +
    `${`${s.agree}/${s.seasons}`.padStart(5)}   ${(inModel(s.position, s.signal) ? "yes" : "").padStart(8)}   ` +
    [...s.bySeason].sort((a, b) => a[0] - b[0]).map(([season, c]) => `${String(season).slice(2)}:${signed(c, 2)}`).join(" "));
}

/* ---------- 2. the strongest as a correction fitted on earlier seasons ---------- */

const survivors = results.filter((s) => Math.abs(s.t) >= 3 && s.agree >= Math.max(2, s.seasons - 1));

console.log(`\n=== 2. the ${survivors.length} that pass, each as a correction to our line fitted on earlier seasons only ===\n`);

/** pair accuracy within slates, pooled */
function pairs(these: Row[], line: (r: Row) => number): number {
  const tally = emptyTally();

  for (const slate of groupBy(these, slateKey).values()) {
    addPairs(tally, slate.map((r) => ({ predicted: line(r), actual: r.actual })));
  }

  return pairRate(tally, "all");
}

/**
 * Walk forward: for each season, a ridge on the signals' values within
 * each slate (each less its slate's mean, missing as the mean) fitted to
 * what our line missed in the seasons before, and added to our line.
 */
function corrected(these: Row[], signals: string[], lambda = 50): Map<Row, number> {
  const centred = new Map<Row, number[]>();

  for (const slate of groupBy(these, slateKey).values()) {
    const means = signals.map((s) => mean(slate.map((r) => r.signals[s]).filter((v): v is number => Number.isFinite(v))));

    for (const r of slate) {
      centred.set(r, signals.map((s, i) => {
        const v = r.signals[s];

        return Number.isFinite(v) && Number.isFinite(means[i]) ? v! - means[i]! : 0;
      }));
    }
  }

  const out = new Map<Row, number>();
  const seasons = [...new Set(these.map((r) => r.e.season))].sort();

  for (const season of seasons) {
    const train = these.filter((r) => r.e.season < season && signals.some((s) => Number.isFinite(r.signals[s])));

    if (train.length < 300) {
      continue;
    }

    const w = fitRidge(train.map((r) => [1, ...centred.get(r)!]), train.map((r) => r.miss), lambda);

    for (const r of these.filter((x) => x.e.season === season)) {
      out.set(r, r.ours + predictRidge(w, [0, ...centred.get(r)!]));
    }
  }

  return out;
}

function compare(label: string, these: Row[], signals: string[]): void {
  const fixedLine = corrected(these, signals);
  const scored = these.filter((r) => fixedLine.has(r));

  if (scored.length === 0) {
    return;
  }

  const bySeason = [...groupBy(scored, (r) => String(r.e.season))].sort().map(([season, rs]) =>
    `${season.slice(2)}:${signed((pairs(rs, (r) => fixedLine.get(r)!) - pairs(rs, (r) => r.ours)) * 100, 2)}`);
  const sq = (line: (r: Row) => number) => mean(scored.map((r) => (r.actual - line(r)) ** 2));

  console.log(`  ${label.padEnd(40)} ${String(scored.length).padStart(5)}   pairs ${signed((pairs(scored, (r) => fixedLine.get(r)!) - pairs(scored, (r) => r.ours)) * 100, 2).padStart(6)}   ` +
    `squared error ${signed(sq((r) => fixedLine.get(r)!) - sq((r) => r.ours), 2).padStart(6)}   ${bySeason.join(" ")}`);
}

console.log("  signal (position)                         rows   gain in pair accuracy, points   by season");

for (const s of survivors) {
  compare(`${s.signal} (${s.position})`, rows.filter((r) => r.e.position === s.position), [s.signal]);
}

for (const position of POSITIONS) {
  const mine = survivors.filter((s) => s.position === position).map((s) => s.signal);

  if (mine.length > 1) {
    compare(`all ${mine.length} together (${position})`, rows.filter((r) => r.e.position === position), mine);
  }
}

/* ---------- 3. a boosted tree on what our line missed ---------- */

console.log("\n=== 3. a boosted tree on what our line missed, every signal and our line itself, walk forward ===\n");

const TREE_INPUTS = ["ours", ...SIGNALS];
const treeRow = (r: Row) => TREE_INPUTS.map((s) => (s === "ours" ? r.ours : r.signals[s] ?? NaN)).map((v) => (Number.isFinite(v) ? v : -999));

for (const position of POSITIONS) {
  const these = rows.filter((r) => r.e.position === position);
  const out: string[] = [];
  let gainSum = 0;
  let count = 0;

  for (const season of SCORED.filter((s) => s >= 2022)) {
    const train = these.filter((r) => r.e.season < season && r.e.season >= 2021);
    const test = these.filter((r) => r.e.season === season);

    if (train.length < 300 || test.length === 0) {
      continue;
    }

    const model = fitGbm(train.map(treeRow), train.map((r) => r.miss), { trees: 150, depth: 3, rate: 0.05, minLeaf: 40 });
    const line = new Map(test.map((r) => [r, r.ours + predictGbm(model, treeRow(r))]));
    const gain = (pairs(test, (r) => line.get(r)!) - pairs(test, (r) => r.ours)) * 100;

    gainSum += gain * test.length;
    count += test.length;
    out.push(`${String(season).slice(2)}:${signed(gain, 2)}`);
  }

  console.log(`  ${position}   gain in pair accuracy ${signed(gainSum / count, 2)} points over ${count} rows   ${out.join(" ")}`);
}

/* ---------- 4. the same signals against what Sleeper missed ---------- */

console.log("\n=== 4. the signals that passed, against what Sleeper missed (2024 to 2026), within slates ===\n");
console.log("  signal                 pos   rows   r with our miss   r with Sleeper's miss     t   by season");

for (const s of survivors) {
  const these = rows.filter((r) => r.e.position === s.position && r.sleeper !== undefined);
  const onSleeper = scan(these, s.signal, (r) => r.actual - r.sleeper!);

  console.log(`  ${s.signal.padEnd(22)} ${s.position.padEnd(4)} ${String(onSleeper.rows).padStart(5)}   ${signed(s.r).padStart(15)}   ${signed(onSleeper.r).padStart(21)}  ${signed(onSleeper.t, 1).padStart(5)}   ` +
    [...onSleeper.bySeason].sort((a, b) => a[0] - b[0]).map(([season, c]) => `${String(season).slice(2)}:${signed(c, 2)}`).join(" "));
}

// and anything that clears 2.5 against Sleeper on its own, survivors or not
console.log("\n  every signal against what Sleeper missed, |t| of 2.5 or more:\n");

for (const position of POSITIONS) {
  const these = rows.filter((r) => r.e.position === position && r.sleeper !== undefined);

  for (const signal of SIGNALS) {
    const s = scan(these, signal, (r) => r.actual - r.sleeper!);

    if (s.seasons >= 2 && Math.abs(s.t) >= 2.5) {
      console.log(`  ${signal.padEnd(22)} ${position.padEnd(4)} ${String(s.rows).padStart(5)}  r ${signed(s.r)}  t ${signed(s.t, 1)}  ${s.agree}/${s.seasons} seasons   ` +
        [...s.bySeason].sort((a, b) => a[0] - b[0]).map(([season, c]) => `${String(season).slice(2)}:${signed(c, 2)}`).join(" "));
    }
  }
}

/* ---------- 5. the weighting, and a correction for what the published lines miss ---------- */

/**
 * The shipped line is 0.1 ours, 0.45 Sleeper's and 0.45 ESPN's. Two ways to
 * do better, each fitted on two of 2024 to 2026 and scored on the third:
 * the three weights picked again by position, and the shipped line plus a
 * ridge on a few signals our model has, fitted to what the shipped line
 * missed. The set is fixed beforehand: who is out on his side and at
 * quarterback, the spread and the total, wind, and the injury report,
 * which are the things the scans above and surpriseEval.ts said the
 * published lines underweight; and a wider set adding route trend, target
 * share, catch rate and pace from section 1.
 */
console.log("\n=== 5. the weighting, and a correction for what the published lines miss (fitted on two seasons, scored on the third) ===\n");

const published = rows.filter((r) => r.sleeper !== undefined && r.espn !== undefined);
const shipped = (r: Row) => SHIPPED_MIX.ours * r.ours + SHIPPED_MIX.sleeper * r.sleeper! + SHIPPED_MIX.espn * r.espn!;
const blendSeasons = [...new Set(published.map((r) => r.e.season))].sort();

/** the gain of a line over the shipped one, on the same rows, with its standard error over weeks */
function gainOver(these: Row[], line: Map<Row, number>): { gain: number; se: number; bySeason: string } {
  const scored = these.filter((r) => line.has(r));
  const weekly: number[] = [];

  for (const week of groupBy(scored, (r) => `${r.e.season}|${r.e.week}`).values()) {
    const a = pairs(week, (r) => line.get(r)!);
    const b = pairs(week, shipped);

    if (Number.isFinite(a) && Number.isFinite(b)) weekly.push(a - b);
  }

  const bySeason = [...groupBy(scored, (r) => String(r.e.season))].sort().map(([season, rs]) =>
    `${season.slice(2)}:${signed((pairs(rs, (r) => line.get(r)!) - pairs(rs, shipped)) * 100, 2)}`).join(" ");

  return {
    gain: (pairs(scored, (r) => line.get(r)!) - pairs(scored, shipped)) * 100,
    se: (sd(weekly) / Math.sqrt(weekly.length)) * 100,
    bySeason,
  };
}

console.log(`  ${published.length} player-weeks with all three lines; the shipped line orders ${fixed(pairs(published, shipped) * 100, 2)}% of pairs\n`);
console.log("  way                                          gain over shipped        by season");

// a. the weights again, by position
const weightsAgain = new Map<Row, number>();
const picked: string[] = [];

for (const position of POSITIONS) {
  const these = published.filter((r) => r.e.position === position);

  for (const season of blendSeasons) {
    const train = these.filter((r) => r.e.season !== season);
    let best = { score: -1, ours: 0, sleeper: 0 };

    for (let ours = 0; ours <= 0.5001; ours += 0.05) {
      for (let sleeperCut = 0.2; sleeperCut <= 0.8001; sleeperCut += 0.1) {
        const sleeper = (1 - ours) * sleeperCut;
        const score = pairs(train, (r) => ours * r.ours + sleeper * r.sleeper! + (1 - ours - sleeper) * r.espn!);

        if (score > best.score) best = { score, ours, sleeper };
      }
    }

    picked.push(`${position} ${String(season).slice(2)}: ours ${best.ours.toFixed(2)} Sleeper ${best.sleeper.toFixed(2)}`);

    for (const r of these.filter((x) => x.e.season === season)) {
      weightsAgain.set(r, best.ours * r.ours + best.sleeper * r.sleeper! + (1 - best.ours - best.sleeper) * r.espn!);
    }
  }
}

{
  const g = gainOver(published, weightsAgain);

  console.log(`  ${"the weights picked again by position".padEnd(44)} ${signed(g.gain, 2).padStart(6)} ± ${fixed(g.se, 2)}   ${g.bySeason}`);
}

// b. the shipped line plus a ridge on a few signals
const NARROW = ["qbAbsenceShare", "absenceShare", "spread", "gameTotal", "wind", "questionable", "limitedPractice"];
const WIDE = [...NARROW, "routeTrend", "targetShareRecent", "catchRate", "pace"];

function correctedShipped(signals: string[], lambda: number): Map<Row, number> {
  const out = new Map<Row, number>();

  for (const position of POSITIONS) {
    const these = published.filter((r) => r.e.position === position);
    const scale = signals.map((s) => sd(these.map((r) => r.signals[s]).filter((v): v is number => Number.isFinite(v))) || 1);
    const centred = new Map<Row, number[]>();

    for (const slate of groupBy(these, slateKey).values()) {
      const means = signals.map((s) => mean(slate.map((r) => r.signals[s]).filter((v): v is number => Number.isFinite(v))));

      for (const r of slate) {
        centred.set(r, signals.map((s, i) => {
          const v = r.signals[s];

          return Number.isFinite(v) && Number.isFinite(means[i]) ? (v! - means[i]!) / scale[i]! : 0;
        }));
      }
    }

    for (const season of blendSeasons) {
      const train = these.filter((r) => r.e.season !== season);
      const w = fitRidge(train.map((r) => [1, ...centred.get(r)!]), train.map((r) => r.actual - shipped(r)), lambda);

      for (const r of these.filter((x) => x.e.season === season)) {
        out.set(r, shipped(r) + predictRidge(w, [0, ...centred.get(r)!]));
      }
    }
  }

  return out;
}

for (const [label, signals] of [["the narrow set", NARROW], ["the wide set", WIDE]] as const) {
  for (const lambda of [100, 1000]) {
    const g = gainOver(published, correctedShipped([...signals], lambda));

    console.log(`  ${`shipped + ${label}, penalty ${lambda}`.padEnd(44)} ${signed(g.gain, 2).padStart(6)} ± ${fixed(g.se, 2)}   ${g.bySeason}`);
  }
}

for (const signal of NARROW) {
  const g = gainOver(published, correctedShipped([signal], 100));

  console.log(`  ${`shipped + ${signal} alone`.padEnd(44)} ${signed(g.gain, 2).padStart(6)} ± ${fixed(g.se, 2)}   ${g.bySeason}`);
}

console.log(`\n  weights picked: ${picked.join("; ")}`);

// where each lands, by position, and what it is worth in points, fitted on all three seasons
console.log("\n  by position: the gain over shipped when only that position is corrected, and the points a standard deviation moves the line (fitted on all three seasons)\n");
console.log("  signal              " + POSITIONS.map((p) => p.padStart(20)).join(""));

const HELD = ["spread", "limitedPractice", "questionable", "wind"];

for (const signal of [...HELD, "held four together"]) {
  const signals = signal === "held four together" ? HELD : [signal];
  const line = correctedShipped(signals, 100);
  const cells = POSITIONS.map((position) => {
    const these = published.filter((r) => r.e.position === position);
    const g = gainOver(these, line);
    const fitRows = these.map((r) => r);
    const scale = signals.map((s) => sd(fitRows.map((r) => r.signals[s]).filter((v): v is number => Number.isFinite(v))) || 1);
    const means = new Map<string, number[]>();

    for (const [key, slate] of groupBy(fitRows, slateKey)) {
      means.set(key, signals.map((s) => mean(slate.map((r) => r.signals[s]).filter((v): v is number => Number.isFinite(v)))));
    }

    const X = fitRows.map((r) => [1, ...signals.map((s, i) => {
      const v = r.signals[s];
      const m = means.get(slateKey(r))![i]!;

      return Number.isFinite(v) && Number.isFinite(m) ? (v! - m) / scale[i]! : 0;
    })]);
    const w = fitRidge(X, fitRows.map((r) => r.actual - shipped(r)), 100);
    const worth = signals.length === 1 ? ` ${signed(w[1]!, 2)}` : "";

    return `${signed(g.gain, 2)}${worth}`.padStart(20);
  });

  console.log(`  ${signal.padEnd(19)} ${cells.join("")}`);
}

{
  const g = gainOver(published, correctedShipped(HELD, 100));

  console.log(`\n  the four that gained in every season, together: ${signed(g.gain, 2)} ± ${fixed(g.se, 2)}   ${g.bySeason}`);
  console.log("  (picked by looking at the seasons it is scored on, so this one is the most hopeful reading, not a test)");
}

/* ---------- 6. the correction as it ships, and what it does downstream ---------- */

/**
 * The shipped correction: the spread at every position, wind at
 * quarterback and receiver, and the practice report and questionable at
 * receiver, where they gained (wind costs at tight end, the report does
 * nothing for backs, and a quarterback on it is 18 rows in three seasons).
 * A flag counts from zero, so only a flagged player moves, and the spread
 * and wind count from their mean over the rows fitted on, so a calm game
 * is a little up and a windy one down, whatever else is on the slate.
 * Fitted to what the shipped line missed, with the level left alone.
 */
const SHIP_SIGNALS: Record<string, string[]> = {
  // a quarterback on the report is 18 rows in three seasons, too few to fit
  QB: ["spread", "wind"],
  RB: ["spread"],
  WR: ["spread", "limitedPractice", "questionable", "wind"],
  TE: ["spread"],
};
const FLAGS = new Set(["limitedPractice", "questionable"]);

interface Fitted { signal: string; from: number; perUnit: number }

function fitCorrection(train: Row[], signals: string[], lambda = 100): Fitted[] {
  const from = signals.map((s) => (FLAGS.has(s) ? 0 : mean(train.map((r) => r.signals[s]).filter((v): v is number => Number.isFinite(v)))));
  const scale = signals.map((s) => sd(train.map((r) => r.signals[s]).filter((v): v is number => Number.isFinite(v))) || 1);
  const x = (r: Row) => signals.map((s, i) => {
    const v = r.signals[s];

    return Number.isFinite(v) ? (v! - from[i]!) / scale[i]! : 0;
  });
  const w = fitRidge(train.map((r) => [1, ...x(r)]), train.map((r) => r.actual - shipped(r)), lambda);

  return signals.map((signal, i) => ({ signal, from: from[i]!, perUnit: w[i + 1]! / scale[i]! }));
}

const correctionOf = (fitted: Fitted[], r: Row) =>
  fitted.reduce((t, f) => t + (Number.isFinite(r.signals[f.signal]) ? f.perUnit * (r.signals[f.signal]! - f.from) : 0), 0);

const shippedFix = new Map<Row, number>();

for (const position of POSITIONS) {
  const these = published.filter((r) => r.e.position === position);

  for (const season of blendSeasons) {
    const fitted = fitCorrection(these.filter((r) => r.e.season !== season), SHIP_SIGNALS[position]!);

    for (const r of these.filter((x) => x.e.season === season)) {
      shippedFix.set(r, shipped(r) + correctionOf(fitted, r));
    }
  }
}

const fixedLine = (r: Row) => shippedFix.get(r)!;

console.log("\n=== 6. the correction as it ships, fitted on two seasons and scored on the third ===\n");

{
  const g = gainOver(published, shippedFix);

  console.log(`  pair accuracy over shipped: ${signed(g.gain, 2)} ± ${fixed(g.se, 2)}   ${g.bySeason}`);
}

console.log("\n  the coefficients fitted on all three seasons, which is what the site reads:\n");

for (const position of POSITIONS) {
  const fitted = fitCorrection(published.filter((r) => r.e.position === position), SHIP_SIGNALS[position]!);

  console.log(`  ${position}: ` + fitted.map((f) => `${f.signal} ${signed(f.perUnit, 4)} a unit from ${fixed(f.from, 3)}`).join(", "));
}

// players
console.log("\n  players, by position: pair accuracy (all, and calls under two points apart), squared and absolute error, shipped then corrected\n");
console.log("  pos     rows    pairs            close calls      squared error      absolute error");

const closePairs = (these: Row[], line: (r: Row) => number) => {
  const tally = emptyTally();

  for (const slate of groupBy(these, slateKey).values()) {
    addPairs(tally, slate.map((r) => ({ predicted: line(r), actual: r.actual })));
  }

  return pairRate(tally, "0-2");
};

for (const position of [...POSITIONS, "all"]) {
  const these = published.filter((r) => position === "all" || r.e.position === position);
  const sq = (line: (r: Row) => number) => mean(these.map((r) => (r.actual - line(r)) ** 2));
  const ab = (line: (r: Row) => number) => mean(these.map((r) => Math.abs(r.actual - line(r))));
  const pairsBoth = [pairs(these, shipped), pairs(these, fixedLine)];

  console.log(`  ${position.padEnd(5)} ${String(these.length).padStart(6)}   ${fixed(pairsBoth[0]! * 100, 2)} ${fixed(pairsBoth[1]! * 100, 2)}    ` +
    `${fixed(closePairs(these, shipped) * 100, 2)} ${fixed(closePairs(these, fixedLine) * 100, 2)}    ` +
    `${fixed(sq(shipped), 2)} ${fixed(sq(fixedLine), 2)}    ${fixed(ab(shipped), 3)} ${fixed(ab(fixedLine), 3)}`);
}

// NFL sides and games
console.log("\n  NFL sides and games: the players' lines added up against what they scored, within each week\n");

for (const [label, keyOf] of [
  ["a side (one team in one game)", (r: Row) => `${r.e.season}|${r.e.week}|${r.e.teamId}`],
  ["a game (both sides)", (r: Row) => `${r.e.season}|${r.e.week}|${[r.e.teamId, r.e.opponent].sort().join("-")}`],
] as const) {
  const groups = [...groupBy(published, keyOf).values()];
  const total = (g: Row[], line: (r: Row) => number) => g.reduce((t, r) => t + line(r), 0);
  const byWeek = groupBy(groups, (g) => `${g[0]!.e.season}|${g[0]!.e.week}`);
  const within = (line: (r: Row) => number) => {
    let sum = 0;
    let n = 0;

    for (const week of byWeek.values()) {
      if (week.length < 4) continue;

      const c = corr(week.map((g) => total(g, line)), week.map((g) => total(g, (r) => r.actual)));

      if (Number.isFinite(c)) {
        sum += c * week.length;
        n += week.length;
      }
    }

    return sum / n;
  };
  const err = (line: (r: Row) => number) => Math.sqrt(mean(groups.map((g) => (total(g, (r) => r.actual) - total(g, line)) ** 2)));

  console.log(`  ${label.padEnd(30)} ${String(groups.length).padStart(5)}   ordering within the week ${fixed(within(shipped))} → ${fixed(within(fixedLine))}   ` +
    `error ${fixed(err(shipped), 2)} → ${fixed(err(fixedLine), 2)} points`);
}

// fantasy lineups and seasons
/**
 * Twelve-team leagues drawn from each season's players, two quarterbacks,
 * five backs, six receivers and two tight ends a roster, drawn from the
 * players a league that size keeps (the top 24, 60, 72 and 24 by their
 * mean shipped line). Each week every team starts a quarterback, two
 * backs, two receivers, a tight end and a flex from whoever has a line,
 * once by the shipped line and once by the corrected one, and plays a
 * drawn opponent who sets his by the shipped line. A season is the weeks
 * the rows cover, up to fourteen.
 */
console.log("\n  fantasy: twelve-team leagues drawn from each season's players, lineups set by each line\n");

const LEAGUES = 400;
const ROSTER: Record<string, number> = { QB: 2, RB: 5, WR: 6, TE: 2 };
const KEPT: Record<string, number> = { QB: 24, RB: 60, WR: 72, TE: 24 };
const lcg = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

function lineup(players: Row[], line: (r: Row) => number): number {
  const by = (p: string) => players.filter((r) => r.e.position === p).sort((a, b) => line(b) - line(a));
  const qb = by("QB").slice(0, 1);
  const rb = by("RB");
  const wr = by("WR");
  const te = by("TE");
  const starters = [...qb, ...rb.slice(0, 2), ...wr.slice(0, 2), ...te.slice(0, 1)];
  const flex = [...rb.slice(2), ...wr.slice(2), ...te.slice(1)].sort((a, b) => line(b) - line(a)).slice(0, 1);

  return [...starters, ...flex].reduce((t, r) => t + r.actual, 0);
}

for (const season of blendSeasons) {
  const these = published.filter((r) => r.e.season === season);
  const weeks = [...new Set(these.map((r) => r.e.week))].sort((a, b) => a - b).slice(0, 14);
  const rowOf = new Map(these.map((r) => [`${r.e.week}|${r.e.playerId}`, r]));
  const pool: Record<string, string[]> = {};

  for (const position of POSITIONS) {
    const means = [...groupBy(these.filter((r) => r.e.position === position), (r) => r.e.playerId)]
      .map(([id, rs]) => ({ id, m: mean(rs.map(shipped)) }))
      .sort((a, b) => b.m - a.m);

    pool[position] = means.slice(0, KEPT[position]).map((x) => x.id);
  }

  const rand = lcg(season);
  let weeksPlayed = 0;
  let changed = 0;
  let pointGain = 0;
  let winGain = 0;
  const seasonPoints: number[] = [];
  const seasonWins: number[] = [];

  for (let league = 0; league < LEAGUES; league++) {
    const left: Record<string, string[]> = Object.fromEntries(POSITIONS.map((p) => [p, [...pool[p]!].sort(() => rand() - 0.5)]));
    const teams = Array.from({ length: 12 }, () => POSITIONS.flatMap((p) => left[p]!.splice(0, ROSTER[p]!)));
    const points = new Array(12).fill(0);
    const wins = new Array(12).fill(0);

    for (const week of weeks) {
      const available = teams.map((t) => t.map((id) => rowOf.get(`${week}|${id}`)).filter((r): r is Row => r !== undefined));
      const asShipped = available.map((a) => lineup(a, shipped));
      const asFixed = available.map((a) => lineup(a, fixedLine));
      const order = Array.from({ length: 12 }, (_, i) => i).sort(() => rand() - 0.5);

      for (let k = 0; k < 12; k += 2) {
        for (const [me, them] of [[order[k]!, order[k + 1]!], [order[k + 1]!, order[k]!]] as [number, number][]) {
          const won = (mine: number) => (mine > asShipped[them]! ? 1 : mine === asShipped[them]! ? 0.5 : 0);

          winGain += won(asFixed[me]!) - won(asShipped[me]!);
          wins[me] += won(asFixed[me]!) - won(asShipped[me]!);
        }
      }

      for (let i = 0; i < 12; i++) {
        weeksPlayed++;
        if (asFixed[i] !== asShipped[i]) changed++;
        pointGain += asFixed[i]! - asShipped[i]!;
        points[i] += asFixed[i]! - asShipped[i]!;
      }
    }

    seasonPoints.push(...points);
    seasonWins.push(...wins);
  }

  console.log(`  ${season}: ${weeks.length} weeks, ${LEAGUES} leagues. The lineup changes in ${(100 * changed / weeksPlayed).toFixed(1)}% of team-weeks; ` +
    `${signed(pointGain / weeksPlayed, 3)} points a team-week, ${signed(mean(seasonPoints), 2)} a season (sd ${fixed(sd(seasonPoints), 1)}); ` +
    `${signed(winGain / weeksPlayed * 100, 2)} points of win rate a week, ${signed(mean(seasonWins), 3)} wins a season`);
}
