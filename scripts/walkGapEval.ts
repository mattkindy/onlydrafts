/**
 * What the walk is missing, measured on the weeks it has already played.
 *
 * The walk's weekly file keeps, for every player and week, the points it
 * expects, the touches and touchdowns behind them, and the forty games it
 * dealt him. Each of those games is one played fixture, the same one for
 * every man in it, so the file says not only what the walk expects of a
 * man but how it thinks he moves with the men around him.
 *
 * Scored here against what happened, beside ESPN's projected stat line,
 * Sleeper's points and the man's own average so far:
 *
 * 1. which part of a week it orders worst: the points, the touches, the
 *    touchdowns, or the points that are not touchdowns;
 * 2. whether its level is off, and whether it pulls men apart too far or
 *    not far enough, by position and part;
 * 3. whether its forty games hold the week as often as they say;
 * 4. whether men move together as they do on the field: a quarterback
 *    and his receivers, two receivers, a back and a receiver, and the
 *    men on the other side;
 * 5. whether a whole side has good and bad days as football has them.
 *
 * Rows are the weeks the file covers (2024 and 2025, odd weeks 3 to 17),
 * for men who recorded a stat line, have a Sleeper and an ESPN line, and
 * whose ESPN line is five points or more. Everything is in full PPR, which
 * is how the walk's file is scored.
 *
 * Run: npx tsx scripts/walkGapEval.ts
 * Needs data/raw, data/curated/walkWeekly.csv, sleeperWeekly.csv and espnWeekly.csv.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { espnKey, loadEspnWeekly } from "../src/data/espnProjections.js";
import { loadGames, loadPlayerStats, type PlayerWeekStats } from "../src/data/nflverse.js";
import { parseWeekly, projectionKey, sleeperPointsUnder } from "../src/data/sleeperProjections.js";
import { parseWalkRows, WALK_WEEKLY_PATH } from "../src/features/walkWeeklyCache.js";
import { fantasyPoints, presets } from "../src/scoring/fantasyPoints.js";

const ROOT = join(import.meta.dirname, "..");
const RULES = presets.ppr;
const RELEVANT = 5;
const POSITIONS = ["QB", "RB", "WR", "TE"];
const SKILL = ["RB", "WR", "TE"];

interface Row {
  season: number;
  week: number;
  playerId: string;
  position: string;
  team: string;
  /** what happened */
  points: number;
  touches: number;
  tds: number;
  /** the walk */
  walk: number;
  walkTouches: number;
  walkTds: number;
  dealt: number[];
  /** the others */
  espn: number;
  espnTouches: number;
  espnTds: number;
  sleeper: number;
  sleeperTouches: number;
  /** his average so far this season, NaN before his first game */
  sofar: number;
  sofarTouches: number;
  sofarTds: number;
}

/* ---------- small sums ---------- */

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const sd = (xs: number[]) => {
  const m = mean(xs);

  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
const fixed = (n: number, places = 3) => (Number.isFinite(n) ? n.toFixed(places) : "–");
const pct = (n: number) => (Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "–");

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

function groupBy<T>(rows: T[], key: (r: T) => string): T[][] {
  const groups = new Map<string, T[]>();

  for (const row of rows) {
    const k = key(row);

    groups.set(k, [...(groups.get(k) ?? []), row]);
  }

  return [...groups.values()];
}

/**
 * How well a line orders the men of a slate, one position in one week:
 * the correlation within each slate, weighted by its size, so a line is
 * never credited for knowing that quarterbacks outscore tight ends.
 */
function ordering(rows: Row[], said: (r: Row) => number, got: (r: Row) => number): number {
  let total = 0;
  let weight = 0;

  for (const slate of groupBy(rows, (r) => `${r.season}|${r.week}|${r.position}`)) {
    const usable = slate.filter((r) => Number.isFinite(said(r)) && Number.isFinite(got(r)));

    if (usable.length < 8) {
      continue;
    }

    const c = corr(usable.map(said), usable.map(got));

    if (Number.isFinite(c)) {
      total += c * usable.length;
      weight += usable.length;
    }
  }

  return total / weight;
}

/** the slope of what happened on what was said, within slates: above 1 is a line that does not pull men apart far enough */
function separation(rows: Row[], said: (r: Row) => number, got: (r: Row) => number): number {
  let sxy = 0;
  let sxx = 0;

  for (const slate of groupBy(rows, (r) => `${r.season}|${r.week}|${r.position}`)) {
    const usable = slate.filter((r) => Number.isFinite(said(r)) && Number.isFinite(got(r)));
    const mx = mean(usable.map(said));
    const my = mean(usable.map(got));

    for (const r of usable) {
      sxy += (said(r) - mx) * (got(r) - my);
      sxx += (said(r) - mx) ** 2;
    }
  }

  return sxy / sxx;
}

/* ---------- the rows ---------- */

const walkRows = [...parseWalkRows(readFileSync(WALK_WEEKLY_PATH, "utf8")).values()];
const espnLines = await loadEspnWeekly();
const sleeperLines = parseWeekly(readFileSync(join(ROOT, "data/curated/sleeperWeekly.csv"), "utf8"));
const seasons = [...new Set(walkRows.map((r) => r.season))].sort();
const stats = new Map<number, PlayerWeekStats[]>();

for (const season of seasons) {
  stats.set(season, await loadPlayerStats(season));
}

const tdsOf = (s: PlayerWeekStats) => s.statLine.rushTd + s.statLine.recTd;
const touchesOf = (s: PlayerWeekStats) => s.carries + s.targets;

const rows: Row[] = [];

for (const w of walkRows) {
  if (!POSITIONS.includes(w.position)) {
    continue;
  }

  const his = (stats.get(w.season) ?? []).filter((s) => s.playerId === w.playerId);
  const now = his.find((s) => s.week === w.week);
  const espn = espnLines.get(espnKey(w.season, w.week, w.playerId));
  const sleeper = sleeperLines.get(projectionKey(w.season, w.week, w.playerId));

  if (!now || !espn || !sleeper || w.dealt.length === 0) {
    continue;
  }

  const espnPoints = fantasyPoints(espn.line, RULES);

  if (espnPoints < RELEVANT) {
    continue;
  }

  const before = his.filter((s) => s.week < w.week);

  rows.push({
    season: w.season,
    week: w.week,
    playerId: w.playerId,
    position: w.position,
    team: now.teamId,
    points: fantasyPoints(now.statLine, RULES),
    touches: touchesOf(now),
    tds: tdsOf(now),
    walk: w.points,
    walkTouches: w.touches,
    walkTds: w.tds,
    dealt: w.dealt,
    espn: espnPoints,
    espnTouches: espn.targets + espn.carries,
    espnTds: espn.line.rushTd + espn.line.recTd,
    sleeper: sleeperPointsUnder(sleeper, 1),
    sleeperTouches: sleeper.targets + sleeper.carries,
    sofar: before.length ? mean(before.map((s) => fantasyPoints(s.statLine, RULES))) : NaN,
    sofarTouches: before.length ? mean(before.map(touchesOf)) : NaN,
    sofarTds: before.length ? mean(before.map(tdsOf)) : NaN,
  });
}

console.log(`${rows.length} player-weeks, ${seasons.join(" and ")}, weeks ` +
  `${[...new Set(rows.map((r) => r.week))].sort((a, b) => a - b).join(" ")}`);

/* ---------- 1. which part of a week the walk orders worst ---------- */

console.log("\n=== 1. ordering the men of a slate, by part of the week (correlation within each position and week) ===\n");
console.log("  part          position   rows     walk     ESPN   Sleeper   his average so far");

const PARTS: { name: string; positions: string[]; got: (r: Row) => number; lines: ((r: Row) => number)[] }[] = [
  { name: "points", positions: POSITIONS, got: (r) => r.points,
    lines: [(r) => r.walk, (r) => r.espn, (r) => r.sleeper, (r) => r.sofar] },
  { name: "touches", positions: SKILL, got: (r) => r.touches,
    lines: [(r) => r.walkTouches, (r) => r.espnTouches, (r) => r.sleeperTouches, (r) => r.sofarTouches] },
  { name: "touchdowns", positions: SKILL, got: (r) => r.tds,
    lines: [(r) => r.walkTds, (r) => r.espnTds, () => NaN, (r) => r.sofarTds] },
  { name: "not scores", positions: SKILL, got: (r) => r.points - 6 * r.tds,
    lines: [(r) => r.walk - 6 * r.walkTds, (r) => r.espn - 6 * r.espnTds, () => NaN, () => NaN] },
];

for (const part of PARTS) {
  for (const position of [...part.positions, "all"]) {
    const these = rows.filter((r) => (position === "all" ? part.positions.includes(r.position) : r.position === position));

    console.log(`  ${part.name.padEnd(13)} ${position.padEnd(10)} ${String(these.length).padStart(4)}   ` +
      part.lines.map((line) => fixed(ordering(these, line, part.got)).padStart(7)).join("  "));
  }
}

console.log("\n  \"not scores\" is the points less six a touchdown: the yards and the catches.");

/* ---------- 2. level and separation ---------- */

console.log("\n=== 2. level and separation: the mean miss, and the slope of what happened on what was said ===\n");
console.log("  above 1 is a line that does not pull men apart far enough, below 1 one that pulls them too far\n");
console.log("  part          position     walk: miss  slope     ESPN: miss  slope");

for (const part of PARTS.slice(0, 3)) {
  for (const position of part.positions) {
    const these = rows.filter((r) => r.position === position);
    const [walkLine, espnLine] = part.lines;
    const miss = (line: (r: Row) => number) => mean(these.map((r) => line(r) - part.got(r)));

    console.log(`  ${part.name.padEnd(13)} ${position.padEnd(10)}   ${fixed(miss(walkLine!), 2).padStart(9)}  ` +
      `${fixed(separation(these, walkLine!, part.got), 2).padStart(5)}   ${fixed(miss(espnLine!), 2).padStart(10)}  ` +
      `${fixed(separation(these, espnLine!, part.got), 2).padStart(5)}`);
  }
}

console.log("\n  A miss is the line less what happened, so positive is a line that runs high.");

/* ---------- 3. whether the forty games hold the week ---------- */

/** where what happened falls among his dealt games, ties split evenly */
const placeOf = (r: Row) => {
  const below = r.dealt.filter((d) => d < r.points).length;
  const level = r.dealt.filter((d) => d === r.points).length;

  return (below + level / 2) / r.dealt.length;
};

console.log("\n=== 3. where the week landed among the forty games the walk dealt him ===\n");
console.log("  a band that is right puts 10% under its tenth game and 10% over its ninetieth\n");
console.log("  position   rows   under the 10th   over the 90th   in the middle half   real spread / dealt spread");

for (const position of [...POSITIONS, "all"]) {
  const these = rows.filter((r) => position === "all" || r.position === position);
  const places = these.map(placeOf);
  const spreadRatio = sd(these.map((r) => r.points - r.walk)) / mean(these.map((r) => sd(r.dealt)));

  console.log(`  ${position.padEnd(10)} ${String(these.length).padStart(4)}   ${pct(mean(places.map((p) => (p < 0.1 ? 1 : 0)))).padStart(14)}   ` +
    `${pct(mean(places.map((p) => (p > 0.9 ? 1 : 0)))).padStart(13)}   ${pct(mean(places.map((p) => (p >= 0.25 && p <= 0.75 ? 1 : 0)))).padStart(18)}   ` +
    `${fixed(spreadRatio, 2).padStart(26)}`);
}

console.log("\n  The spread ratio is how far weeks really strayed from the walk's mean over how far its own games stray: above 1 is a walk too sure of itself.");

const big = rows.filter((r) => r.points >= 2 * r.walk);
const quiet = rows.filter((r) => r.points <= 0.5 * r.walk);
const dealtBig = mean(rows.map((r) => mean(r.dealt.map((d) => (d >= 2 * r.walk ? 1 : 0)))));
const dealtQuiet = mean(rows.map((r) => mean(r.dealt.map((d) => (d <= 0.5 * r.walk ? 1 : 0)))));

console.log(`  Weeks of twice his mean or more: ${pct(big.length / rows.length)} really, ${pct(dealtBig)} of the walk's games. ` +
  `Half or less: ${pct(quiet.length / rows.length)} really, ${pct(dealtQuiet)} of the walk's games.`);

/* ---------- 4. whether men move together as they do ---------- */

/**
 * How two men's weeks move together beyond what was expected of each:
 * the correlation of what each scored over his mean, measured on the
 * field, and the same in the walk's dealt games, where game k of one man
 * is game k of the other.
 */
function together(pairs: [Row, Row][]): { real: number; realOnEspn: number; walk: number; n: number } {
  const z = (r: Row, x: number) => (x - r.walk) / (sd(r.dealt) || 1);
  const zEspn = (r: Row, x: number) => (x - r.espn) / (sd(r.dealt) || 1);
  const real = corr(pairs.map(([a]) => z(a, a.points)), pairs.map(([, b]) => z(b, b.points)));
  const realOnEspn = corr(pairs.map(([a]) => zEspn(a, a.points)), pairs.map(([, b]) => zEspn(b, b.points)));
  const walk = mean(pairs.map(([a, b]) => corr(a.dealt, b.dealt)).filter(Number.isFinite));

  return { real, realOnEspn, walk, n: pairs.length };
}

const fixtureKey = (r: Row) => `${r.season}|${r.week}`;
const sameSide: Map<string, [Row, Row][]> = new Map();

for (const week of groupBy(rows, fixtureKey)) {
  for (const side of groupBy(week, (r) => r.team)) {
    for (let i = 0; i < side.length; i++) {
      for (let j = i + 1; j < side.length; j++) {
        const [a, b] = [side[i]!, side[j]!].sort((x, y) => POSITIONS.indexOf(x.position) - POSITIONS.indexOf(y.position));
        const kind = `${a!.position}-${b!.position}`;

        sameSide.set(kind, [...(sameSide.get(kind) ?? []), [a!, b!]]);
      }
    }
  }
}

// the other side of each fixture, from the schedule
const opposed: Map<string, [Row, Row][]> = new Map();
const statsOpp = new Map<string, string>();

for (const g of await loadGames()) {
  statsOpp.set(`${g.season}|${g.week}|${g.homeTeamId}`, g.awayTeamId);
  statsOpp.set(`${g.season}|${g.week}|${g.awayTeamId}`, g.homeTeamId);
}

for (const week of groupBy(rows, fixtureKey)) {
  const qbs = week.filter((r) => r.position === "QB");

  for (const qb of qbs) {
    const opp = statsOpp.get(`${qb.season}|${qb.week}|${qb.team}`);

    if (!opp) {
      continue;
    }

    for (const other of week.filter((r) => r.team === opp && POSITIONS.indexOf(r.position) >= POSITIONS.indexOf("QB"))) {
      const kind = `QB-${other.position} opposed`;

      if (other.position === "QB" && other.playerId < qb.playerId) {
        continue;
      }

      opposed.set(kind, [...(opposed.get(kind) ?? []), [qb, other]]);
    }
  }
}

console.log("\n=== 4. how two men's weeks move together beyond their means: on the field, and in the walk's games ===\n");
console.log("  on the field is measured over the walk's mean for each man, and again over ESPN's line, so a team the walk misjudges as a whole does not pass for men moving together\n");
console.log("  pair                 pairs    on the field   over ESPN   in the walk");

for (const [kind, pairs] of [...sameSide, ...opposed].sort((a, b) => a[0].localeCompare(b[0]))) {
  if (pairs.length < 40) {
    continue;
  }

  const t = together(pairs);

  console.log(`  ${kind.padEnd(20)} ${String(t.n).padStart(5)}   ${fixed(t.real, 3).padStart(12)}   ${fixed(t.realOnEspn, 3).padStart(9)}   ${fixed(t.walk, 3).padStart(11)}`);
}

/* ---------- 5. whether a whole side has its days ---------- */

console.log("\n=== 5. a whole side's day: the skill players' points added up, against the walk's ===\n");
console.log("  how far a side's total strays from the walk's mean for it, really and in the walk's own games\n");

const sides = groupBy(rows, (r) => `${r.season}|${r.week}|${r.team}`).filter((s) => s.length >= 3);
const realMiss = sides.map((s) => s.reduce((t, r) => t + r.points - r.walk, 0));
const realMissEspn = sides.map((s) => s.reduce((t, r) => t + r.points - r.espn, 0));
const realOwn = sides.map((s) => Math.sqrt(s.reduce((t, r) => t + (r.points - r.espn) ** 2, 0)));
const walkSpread = sides.map((s) => {
  const games = s[0]!.dealt.map((_, k) => s.reduce((t, r) => t + (r.dealt[k] ?? 0), 0));

  return sd(games);
});
const ownSpread = sides.map((s) => Math.sqrt(s.reduce((t, r) => t + sd(r.dealt) ** 2, 0)));

console.log(`  ${sides.length} side-weeks with three men or more in the rows`);
console.log(`  a side's total strays ${fixed(sd(realMiss), 2)} points really, ${fixed(mean(walkSpread), 2)} in the walk's games, ` +
  `and ${fixed(mean(ownSpread), 2)} if its men moved on their own`);
console.log(`  over ESPN's lines a side strays ${fixed(sd(realMissEspn), 2)}; its men's own misses, squared and added, come to ${fixed(Math.sqrt(mean(realOwn.map((x) => x * x))), 2)}, ` +
  `so real men on one side move together ${fixed(sd(realMissEspn) / Math.sqrt(mean(realOwn.map((x) => x * x))), 2)} times as much as independent men would`);
console.log(`  so the walk's sides move together ${fixed(mean(walkSpread) / mean(ownSpread), 2)} times as much as independent men would, ` +
  `and real ones ${fixed(sd(realMiss) / mean(ownSpread), 2)} times`);

/* ---------- 6. the shape of its games, apart from its level ---------- */

/**
 * The walk runs low, so a week can land over its ninetieth game only
 * because the whole band sits too low. Here each man's forty games are
 * scaled so their mean is ESPN's line for him, which keeps their shape and
 * moves their level, and the week is placed again.
 */
console.log("\n=== 6. the walk's games scaled to ESPN's level: is the thin top the level or the shape? ===\n");
console.log("  position   rows   under the 10th   over the 90th   in the middle half   real spread / dealt spread   big weeks real / dealt");

for (const position of [...POSITIONS, "all"]) {
  const these = rows.filter((r) => position === "all" || r.position === position);
  const scaled = these.map((r) => {
    const m = mean(r.dealt);
    const k = m > 0 ? r.espn / m : 1;

    return { ...r, walk: r.espn, dealt: r.dealt.map((d) => d * k) };
  });
  const places = scaled.map(placeOf);
  const spreadRatio = sd(scaled.map((r) => r.points - r.espn)) / mean(scaled.map((r) => sd(r.dealt)));
  const bigReal = mean(scaled.map((r) => (r.points >= 2 * r.espn ? 1 : 0)));
  const bigDealt = mean(scaled.map((r) => mean(r.dealt.map((d) => (d >= 2 * r.espn ? 1 : 0)))));

  console.log(`  ${position.padEnd(10)} ${String(these.length).padStart(4)}   ${pct(mean(places.map((p) => (p < 0.1 ? 1 : 0)))).padStart(14)}   ` +
    `${pct(mean(places.map((p) => (p > 0.9 ? 1 : 0)))).padStart(13)}   ${pct(mean(places.map((p) => (p >= 0.25 && p <= 0.75 ? 1 : 0)))).padStart(18)}   ` +
    `${fixed(spreadRatio, 2).padStart(26)}   ${`${pct(bigReal)} / ${pct(bigDealt)}`.padStart(22)}`);
}

console.log("\n  The same games, shape kept: the spread of each man's forty as a share of his mean, beside how far weeks really stray as a share of ESPN's line.\n");
console.log("  position   dealt spread / dealt mean   real |miss| spread / ESPN line   dealt skew   real skew of week / line");

const skew = (xs: number[]) => {
  const m = mean(xs);
  const s = sd(xs);

  return s > 0 ? mean(xs.map((x) => ((x - m) / s) ** 3)) : NaN;
};

for (const position of POSITIONS) {
  const these = rows.filter((r) => r.position === position);
  const cv = mean(these.map((r) => sd(r.dealt) / (mean(r.dealt) || 1)));
  const realCv = sd(these.map((r) => r.points / r.espn));
  const dealtSkew = mean(these.map((r) => skew(r.dealt)).filter(Number.isFinite));
  const realSkew = skew(these.map((r) => r.points / r.espn));

  console.log(`  ${position.padEnd(10)} ${fixed(cv, 2).padStart(25)}   ${fixed(realCv, 2).padStart(30)}   ${fixed(dealtSkew, 2).padStart(10)}   ${fixed(realSkew, 2).padStart(24)}`);
}

/* ---------- 7. where the volume goes wrong ---------- */

/** the slope of y on x across all rows of a position, within slates */
function slopeWithin(these: Row[], x: (r: Row) => number, y: (r: Row) => number): number {
  return separation(these, x, y);
}

console.log("\n=== 7. who gets the ball: what the walk's touches and touchdowns know beyond the man's own average ===\n");
console.log("  echo: how closely the walk's line follows his average so far (correlation within slates)");
console.log("  comes true: where ESPN and the walk disagree, the share of ESPN's difference that happened (slope of real − walk on ESPN − walk)\n");
console.log("  part          position   echo of his average   ESPN's echo   comes true   of the walk over his average");

for (const part of PARTS.slice(1, 3)) {
  for (const position of part.positions) {
    const these = rows.filter((r) => r.position === position && Number.isFinite(r.sofar));
    const [walkLine, espnLine, , sofarLine] = part.lines;
    const echo = ordering(these, walkLine!, sofarLine!);
    const espnEcho = ordering(these, espnLine!, sofarLine!);
    const comesTrue = slopeWithin(these, (r) => espnLine!(r) - walkLine!(r), (r) => part.got(r) - walkLine!(r));
    const walkOver = slopeWithin(these, (r) => walkLine!(r) - sofarLine!(r), (r) => part.got(r) - sofarLine!(r));

    console.log(`  ${part.name.padEnd(13)} ${position.padEnd(10)} ${fixed(echo, 3).padStart(19)}   ${fixed(espnEcho, 3).padStart(11)}   ` +
      `${fixed(comesTrue, 2).padStart(10)}   ${fixed(walkOver, 2).padStart(30)}`);
  }
}

console.log("\n  \"Of the walk over his average\" is the share of the walk's departure from his average that came true: 1 is a walk whose every change is right, 0 one whose changes are noise.");

// where the touches are missed most: by week of the season, and where ESPN departs from his average
console.log("\n  touches ordering by when in the season (skill players), and by season:\n");
console.log("  season  weeks      rows     walk     ESPN   his average so far   walk less average");

for (const season of ["both", ...seasons.map(String)]) {
  for (const [label, lo, hi] of [["3 to 5", 3, 5], ["7 to 11", 7, 11], ["13 to 17", 13, 17]] as const) {
    const these = rows.filter((r) => SKILL.includes(r.position) && r.week >= lo && r.week <= hi &&
      (season === "both" || String(r.season) === season));
    const walk = ordering(these, (r) => r.walkTouches, (r) => r.touches);
    const avg = ordering(these, (r) => r.sofarTouches, (r) => r.touches);

    console.log(`  ${season.padEnd(6)}  ${label.padEnd(9)} ${String(these.length).padStart(5)}   ${fixed(walk).padStart(6)}   ` +
      `${fixed(ordering(these, (r) => r.espnTouches, (r) => r.touches)).padStart(6)}   ${fixed(avg).padStart(18)}   ${fixed(walk - avg).padStart(17)}`);
  }
}

// the touchdown rate: does the walk tell a goal-line man from a between-the-twenties one?
console.log("\n  touchdowns per touch: how far apart each line puts men, and how far apart they really were (skill players, sd across men)\n");
console.log("  position   real sd of season tds/touch   walk sd   ESPN sd");

for (const position of SKILL) {
  const men = groupBy(rows.filter((r) => r.position === position), (r) => `${r.season}|${r.playerId}`).filter((m) => m.length >= 4);
  const rate = (m: Row[], tds: (r: Row) => number, touches: (r: Row) => number) => {
    const t = m.reduce((s, r) => s + touches(r), 0);

    return t > 0 ? m.reduce((s, r) => s + tds(r), 0) / t : NaN;
  };
  const real = men.map((m) => rate(m, (r) => r.tds, (r) => r.touches)).filter(Number.isFinite);
  const walk = men.map((m) => rate(m, (r) => r.walkTds, (r) => r.walkTouches)).filter(Number.isFinite);
  const espn = men.map((m) => rate(m, (r) => r.espnTds, (r) => r.espnTouches)).filter(Number.isFinite);
  const both = men.map((m) => [rate(m, (r) => r.tds, (r) => r.touches), rate(m, (r) => r.walkTds, (r) => r.walkTouches),
    rate(m, (r) => r.espnTds, (r) => r.espnTouches)]).filter((v) => v.every(Number.isFinite));

  console.log(`  ${position.padEnd(10)} ${fixed(sd(real), 4).padStart(27)}   ${fixed(sd(walk), 4).padStart(7)}   ${fixed(sd(espn), 4).padStart(7)}` +
    `   (men ${men.length}; real rate's correlation with walk ${fixed(corr(both.map((v) => v[0]!), both.map((v) => v[1]!)), 2)}, ` +
    `with ESPN ${fixed(corr(both.map((v) => v[0]!), both.map((v) => v[2]!)), 2)})`);
}

/* ---------- 8. what the walk adds to another line ---------- */

/**
 * Ordering is the same whatever a line's scale, so a blend is read by its
 * weight alone: the line, plus w of the walk, each first put on the same
 * footing by dividing by its spread within the slate.
 */
function blended(these: Row[], base: (r: Row) => number, extra: (r: Row) => number, w: number, got: (r: Row) => number): number {
  const scaled = new Map<Row, number>();

  for (const slate of groupBy(these, (r) => `${r.season}|${r.week}|${r.position}`)) {
    const usable = slate.filter((r) => Number.isFinite(base(r)) && Number.isFinite(extra(r)));
    const sb = sd(usable.map(base)) || 1;
    const se = sd(usable.map(extra)) || 1;

    for (const r of usable) {
      scaled.set(r, (1 - w) * base(r) / sb + w * extra(r) / se);
    }
  }

  return ordering([...scaled.keys()], (r) => scaled.get(r)!, got);
}

console.log("\n=== 8. what the walk adds: ordering of another line with a share of the walk mixed in ===\n");
console.log("  part        base line            walk share:   0      .1     .2     .3     .5");

for (const part of PARTS.slice(0, 3)) {
  const these = rows.filter((r) => part.positions.includes(r.position) && Number.isFinite(r.sofar));
  const [walkLine, espnLine, , sofarLine] = part.lines;

  for (const [label, base] of [["ESPN", espnLine!], ["his average so far", sofarLine!]] as const) {
    console.log(`  ${part.name.padEnd(11)} ${label.padEnd(20)}              ` +
      [0, 0.1, 0.2, 0.3, 0.5].map((w) => fixed(blended(these, base, walkLine!, w, part.got)).padStart(6)).join(" "));
  }
}
