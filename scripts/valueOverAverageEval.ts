/**
 * Whether our own version of DVOA adds anything to the weekly line.
 *
 * The ratings are src/features/valueOverAverage.ts: each club's offence and
 * defence, passing and running, in expected points added per play over the
 * league average, adjusted for opponents by a ridge fit and started each
 * season on a cut of last season's final rating. A defence is also rated
 * against the passes thrown at each position group.
 *
 * Five questions, in the order they are printed:
 *   a. is it a better measure of a team than the plain average to date or
 *      last season's number, by how well it calls the next game's EPA per play;
 *   b. does the opponent's rating go with a player's points, with what our
 *      ridge missed and with what the 0.8 line missed, and is anything left
 *      against the five best and the five softest defences;
 *   c. does a correction to the 0.8 line built on the ratings win pairs,
 *      each one fitted on two seasons and scored on the third, as
 *      blendBeatEval.ts does it, with oppIndex put through the same fit;
 *   d. does our own ridge order players better with the ratings in it;
 *   e. part c once more with a rating held less hard, as a check that the
 *      answer does not turn on the setting.
 *
 * No leak. A rating for week W of a season comes from
 * valueOverAverage().before(season, W), which keeps the plays of that
 * season with a week number below W and the final rating of the season
 * before, built the same way. Every team-game, row and training example
 * here asks for its own season and week and no other. A pass is tagged
 * with the position its target is listed at in players.csv, which does not
 * move with the weeks. In parts c and e a correction for one season is
 * fitted on the other two, as blendBeatEval.ts does, and in part d our
 * ridge is fitted on the seasons before the one it scores.
 *
 * No tuning on a scored season. The three rating settings are picked on the
 * 2022 and 2023 team-games, from plays up to 2023 only, and every setting
 * tried is printed. The fantasy benches score 2024 to 2026. The penalties
 * in part c are blendBeatEval's two and the lighter setting in part e is
 * one pair of numbers, all fixed before they were run, and part d keeps the
 * shipped ridge's penalty. Nothing is reported as the best of several.
 *
 * Run: npx tsx scripts/valueOverAverageEval.ts
 * Needs data/raw/play_by_play_2021.csv to 2026, players.csv, games.csv and
 * the stat files, which fetchData downloads. About one minute.
 */

import { createReadStream, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { addPairs, emptyTally, pairRate } from "../src/backtest/pairs.js";
import { fitRidge, predictRidge } from "../src/backtest/ridge.js";
import { parseCsv, splitLine } from "../src/data/csv.js";
import { canonicalTeam, loadGames, RAW_DIR } from "../src/data/nflverse.js";
import { fitWeeklyByPosition, predictWeeklyByPosition } from "../src/features/fitWeeklyByPosition.js";
import { blendPoints } from "../src/features/sleeperBlend.js";
import {
  extremes,
  VALUE_DEFAULTS,
  valueOverAverage,
  type Facet,
  type Measure,
  type PlayKind,
  type TargetGroup,
  type TeamValue,
  type ValueOverAverage,
  type ValuePlay,
  type ValueSettings,
} from "../src/features/valueOverAverage.js";
import type { WeeklyExample } from "../src/features/weekly.js";
import { weeklyExamplesForSeason } from "../src/features/weeklyModel.js";
import {
  BLEND_POSITIONS as POSITIONS,
  BLEND_SEASONS as SEASONS,
  loadBlendRows,
  type BlendRow as Row,
} from "./blendRows.js";

const SHIPPED = 0.8;
const EARLY = 4;
/** the first season with a play file on disk */
const FIRST_PLAYS = 2021;
const LAST_PLAYS = 2026;
/** the seasons the rating settings are picked on, both before the first scored one */
const PICK_ON = [2022, 2023];
const SCORED_AFTER = [2024, 2025, 2026];
const PRIOR_GAMES = [2, 4, 8, 16, 32];
const CARRIES = [0, 0.3, 0.6, 0.9];
const GARBAGE_WEIGHTS = [1, 0.5, 0];
/**
 * A second setting for the last section, fixed before it was run: a rating
 * that leans on this season far more than the picked one does. It is there
 * so a reader can see whether part c turns on how hard the rating is held.
 */
const LIGHTER: ValueSettings = { priorGames: 4, carry: 0.3, garbageWeight: 1 };
/** how many defences count as each tail */
const TAIL = 5;
/** blendBeatEval's two penalties for a ridge on the miss, on standardised columns */
const HEAVY = 2000;
const LIGHT = 100;
/** the shipped weekly ridge's penalty, from fitWeeklyByPosition.ts */
const WEEKLY_LAMBDA = 25;
/**
 * The ratings go into our own ridge in tenths of a point per play. That
 * ridge does not standardise, and a column that only moves by 0.07 would
 * be held near zero by a penalty that barely touches the others.
 */
const TENTHS = 10;

/* ---------- small sums ---------- */

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = (n: number) => (Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "–");
const pts = (n: number) => (Number.isFinite(n) ? `${n >= 0 ? "+" : ""}${(n * 100).toFixed(2)}` : "–");
const fixed = (n: number, places = 2) => (Number.isFinite(n) ? n.toFixed(places) : "–");
const signed = (n: number, places = 2) => (Number.isFinite(n) ? `${n >= 0 ? "+" : ""}${n.toFixed(places)}` : "–");

function standardError(xs: number[]): number {
  const m = mean(xs);

  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)) / Math.max(1, xs.length - 1));
}

function correlation(xs: number[], ys: number[]): number {
  const mx = mean(xs);
  const my = mean(ys);
  let xy = 0;
  let xx = 0;
  let yy = 0;

  for (let i = 0; i < xs.length; i++) {
    xy += (xs[i]! - mx) * (ys[i]! - my);
    xx += (xs[i]! - mx) ** 2;
    yy += (ys[i]! - my) ** 2;
  }

  return xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : NaN;
}

/**
 * A mean with a standard error that lets the rows of one cluster move
 * together. Teammates share an opponent, so their misses are not separate
 * draws, and a plain standard error over the rows would come out too small.
 */
function clusteredMean(values: number[], clusters: string[]): { mean: number; se: number; n: number } {
  const n = values.length;

  if (n === 0) {
    return { mean: NaN, se: NaN, n: 0 };
  }

  const m = mean(values);
  const sums = new Map<string, number>();

  values.forEach((v, i) => sums.set(clusters[i]!, (sums.get(clusters[i]!) ?? 0) + v - m));

  const groups = sums.size;
  const spread = [...sums.values()].reduce((total, s) => total + s * s, 0);

  return { mean: m, se: groups > 1 ? Math.sqrt((spread * groups) / (groups - 1)) / n : NaN, n };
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

/* ---------- the plays ---------- */

/**
 * An empty cell and NA both read as absent. Without this an empty win
 * probability would come through Number as zero, which is a certain loss
 * and would be weighed as garbage time.
 */
function numberIn(cell: string | undefined): number | undefined {
  if (cell === undefined || cell === "" || cell === "NA") {
    return undefined;
  }

  const value = Number(cell);

  return Number.isFinite(value) ? value : undefined;
}

/** which group a pass catcher is listed in, by his player id */
function targetGroups(): Map<string, TargetGroup> {
  const groups = new Map<string, TargetGroup>();
  const listed: Record<string, TargetGroup> = { WR: "WR", TE: "TE", RB: "RB", FB: "RB" };

  for (const row of parseCsv(readFileSync(join(RAW_DIR, "players.csv"), "utf8"))) {
    const group = listed[row["position"] ?? ""];

    if (group && row["gsis_id"]) {
      groups.set(row["gsis_id"], group);
    }
  }

  return groups;
}

const PLAY_FIELDS = [
  "season_type", "week", "posteam", "defteam", "play_type", "pass", "qb_kneel", "qb_spike",
  "two_point_attempt", "epa", "success", "wp", "receiver_player_id",
] as const;

/**
 * One regular season's real pass and run plays, streamed a line at a time
 * as aggregateLeverage.ts reads them. A kneel, a spike, a two point try and
 * a play wiped out by a penalty are left out. A scramble and a sack count
 * as passes, since a pass was called.
 */
async function playsIn(season: number, groups: Map<string, TargetGroup>): Promise<ValuePlay[]> {
  const path = join(RAW_DIR, `play_by_play_${season}.csv`);

  if (!existsSync(path)) {
    throw new Error(`no play file for ${season} at ${path}`);
  }

  const reader = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
  const at = {} as Record<(typeof PLAY_FIELDS)[number], number>;
  const plays: ValuePlay[] = [];
  let expected = 0;

  for await (const line of reader) {
    const cells = splitLine(line);

    if (expected === 0) {
      for (const field of PLAY_FIELDS) {
        at[field] = cells.indexOf(field);

        if (at[field] < 0) {
          throw new Error(`${path} has no ${field} column`);
        }
      }

      expected = cells.length;
      continue;
    }

    // a quoted cell that ran over a line break loses the row
    if (cells.length !== expected || cells[at.season_type] !== "REG") {
      continue;
    }

    const type = cells[at.play_type];
    const offence = cells[at.posteam] ?? "";
    const defence = cells[at.defteam] ?? "";

    if ((type !== "pass" && type !== "run") || !offence || offence === "NA" || !defence || defence === "NA") {
      continue;
    }

    if (cells[at.qb_kneel] === "1" || cells[at.qb_spike] === "1" || cells[at.two_point_attempt] === "1") {
      continue;
    }

    const epa = numberIn(cells[at.epa]);
    const success = numberIn(cells[at.success]);

    if (epa === undefined || success === undefined) {
      continue;
    }

    const kind: PlayKind = cells[at.pass] === "1" ? "pass" : "run";

    plays.push({
      season,
      week: Number(cells[at.week]),
      offence: canonicalTeam(offence),
      defence: canonicalTeam(defence),
      kind,
      epa,
      success,
      target: kind === "pass" ? groups.get(cells[at.receiver_player_id] ?? "") : undefined,
      winProbability: numberIn(cells[at.wp]),
    });
  }

  return plays;
}

/** what one offence did against one defence in one game, per play */
interface TeamGame {
  season: number;
  week: number;
  offence: string;
  defence: string;
  epa: Record<PlayKind, number>;
}

function teamGamesOf(plays: ValuePlay[]): TeamGame[] {
  const sums = new Map<string, { game: TeamGame; count: Record<PlayKind, number> }>();

  for (const play of plays) {
    const key = `${play.season}|${play.week}|${play.offence}|${play.defence}`;
    let cell = sums.get(key);

    if (!cell) {
      cell = {
        game: { season: play.season, week: play.week, offence: play.offence, defence: play.defence, epa: { pass: 0, run: 0 } },
        count: { pass: 0, run: 0 },
      };
      sums.set(key, cell);
    }

    cell.game.epa[play.kind] += play.epa;
    cell.count[play.kind]++;
  }

  return [...sums.values()].map(({ game, count }) => ({
    ...game,
    epa: { pass: game.epa.pass / count.pass, run: game.epa.run / count.run },
  }));
}

/* ---------- part a: the rating as a measure of a team ---------- */

/** the ratings a game is called from, all of them known before it */
type Known = (game: TeamGame) => Map<string, TeamValue>;
type Side = "offence" | "defence" | "both";

/** how well one number known before the game goes with what the game was */
function called(games: TeamGame[], known: Known, side: Side, kind: PlayKind, measure: keyof Measure): number {
  const xs: number[] = [];
  const ys: number[] = [];

  for (const game of games) {
    if (!Number.isFinite(game.epa[kind])) {
      continue;
    }

    const ratings = known(game);
    const attack = ratings.get(game.offence)?.offence[kind][measure] ?? 0;
    const guard = ratings.get(game.defence)?.defence[kind][measure] ?? 0;

    xs.push(side === "offence" ? attack : side === "defence" ? guard : attack + guard);
    ys.push(game.epa[kind]);
  }

  return correlation(xs, ys);
}

const FOUR: { side: Side; kind: PlayKind }[] = [
  { side: "offence", kind: "pass" },
  { side: "offence", kind: "run" },
  { side: "defence", kind: "pass" },
  { side: "defence", kind: "run" },
];

/** the four correlations averaged, which is what a setting is picked by */
function pickScore(value: ValueOverAverage, games: TeamGame[]): number {
  return mean(FOUR.map(({ side, kind }) => called(games, (g) => value.before(g.season, g.week), side, kind, "epa")));
}

const groups = targetGroups();
const plays: ValuePlay[] = [];

for (let season = FIRST_PLAYS; season <= LAST_PLAYS; season++) {
  const found = await playsIn(season, groups);
  const weeks = found.map((p) => p.week);
  const thrownAt = found.filter((p) => p.target).length;
  const passes = found.filter((p) => p.kind === "pass").length;

  plays.push(...found);
  console.log(`${season}: ${found.length} plays, ${passes} passes of which ${thrownAt} at a receiver, back or tight end, ` +
    `weeks ${Math.min(...weeks)}-${Math.max(...weeks)}`);
}

const teamGames = teamGamesOf(plays);

console.log("\n=== the rating settings, picked on 2022 and 2023 ===\n");
console.log("  The score is the average of four correlations over the 2022 and 2023 team-games: the offence's");
console.log("  and the defence's rating before the game, passing and running, each against the game's EPA per play.");
console.log("  Only plays up to 2023 are read. No fantasy number is.\n");

const pickPlays = plays.filter((p) => p.season <= Math.max(...PICK_ON));
const pickGames = teamGames.filter((g) => PICK_ON.includes(g.season));
let picked: ValueSettings = { priorGames: PRIOR_GAMES[0]!, carry: CARRIES[0]!, garbageWeight: 1 };
let best = -Infinity;

console.log(`  ${"prior, in games".padEnd(18)}` + CARRIES.map((c) => `carry ${c}`.padStart(11)).join(""));

for (const priorGames of PRIOR_GAMES) {
  const cells: string[] = [];

  for (const carry of CARRIES) {
    const settings = { priorGames, carry, garbageWeight: 1 };
    const score = pickScore(valueOverAverage(pickPlays, settings), pickGames);

    cells.push(fixed(score, 4).padStart(11));

    if (score > best) {
      best = score;
      picked = settings;
    }
  }

  console.log(`  ${String(priorGames).padEnd(18)}${cells.join("")}`);
}

console.log(`\n  garbage time weight, at prior ${picked.priorGames} games and carry ${picked.carry}:`);

for (const garbageWeight of GARBAGE_WEIGHTS) {
  const settings = { ...picked, garbageWeight };
  const score = pickScore(valueOverAverage(pickPlays, settings), pickGames);

  console.log(`    weight ${String(garbageWeight).padEnd(4)} ${fixed(score, 4)}`);

  if (score > best) {
    best = score;
    picked = settings;
  }
}

console.log(`\n  picked: prior ${picked.priorGames} games, carry ${picked.carry}, garbage time weight ${picked.garbageWeight}` +
  ` (score ${fixed(best, 4)}). Everything below uses these.`);

if (picked.priorGames !== VALUE_DEFAULTS.priorGames || picked.carry !== VALUE_DEFAULTS.carry ||
  picked.garbageWeight !== VALUE_DEFAULTS.garbageWeight) {
  console.log("  NOTE: these are not VALUE_DEFAULTS in valueOverAverage.ts, which should be brought into line.");
}

/** the ratings in use: the picked ones until the last section, which swaps in the lighter ones */
let value = valueOverAverage(plays, picked);

console.log("\n=== a. is it a better measure of a team? ===\n");
console.log("  Correlation of a number known before the game with the game's EPA per play, one row per");
console.log("  team-game. 'ours' is the adjusted rating by EPA, 'ours, success' the same rating built on success");
console.log("  rate, 'plain to date' the season's unadjusted average before the game (the league average in");
console.log("  week 1), 'last season' last season's unadjusted final average. 'Both sides' adds the offence's");
console.log("  number to the opposing defence's. A correlation over n games has a standard error near 1/sqrt(n).\n");

const KNOWN: { name: string; known: Known; measure: keyof Measure }[] = [
  { name: "ours", known: (g) => value.before(g.season, g.week), measure: "epa" },
  { name: "ours, success", known: (g) => value.before(g.season, g.week), measure: "success" },
  { name: "plain to date", known: (g) => value.rawBefore(g.season, g.week), measure: "epa" },
  { name: "last season", known: (g) => value.rawBefore(g.season - 1, Infinity), measure: "epa" },
];

const SIX: { side: Side; kind: PlayKind }[] = [...FOUR, { side: "both", kind: "pass" }, { side: "both", kind: "run" }];

for (const [label, seasons] of [
  [`${PICK_ON.join(" and ")}, the seasons the settings were picked on`, PICK_ON],
  [`${SCORED_AFTER[0]} to ${SCORED_AFTER.at(-1)}, which the settings never saw`, SCORED_AFTER],
] as const) {
  for (const [stretch, inStretch] of [
    [`weeks 1-${EARLY}`, (week: number) => week <= EARLY],
    [`weeks ${EARLY + 1} on`, (week: number) => week > EARLY],
  ] as const) {
    const games = teamGames.filter((g) => seasons.includes(g.season) && inStretch(g.week));

    console.log(`  ${label}, ${stretch} (${games.length} team-games, se ${fixed(1 / Math.sqrt(games.length), 3)})`);
    console.log(`    ${"".padEnd(18)}` + KNOWN.map((k) => k.name.padStart(15)).join(""));

    for (const { side, kind } of SIX) {
      console.log(`    ${`${side === "both" ? "both sides" : side}, ${kind}`.padEnd(18)}` +
        KNOWN.map((k) => signed(called(games, k.known, side, kind, k.measure), 3).padStart(15)).join(""));
    }

    console.log("");
  }
}

console.log("  The four single-side correlations averaged, by season, over every week:");
console.log(`    ${"season".padEnd(18)}` + KNOWN.map((k) => k.name.padStart(15)).join(""));

for (let season = FIRST_PLAYS + 1; season <= LAST_PLAYS; season++) {
  const games = teamGames.filter((g) => g.season === season);

  console.log(`    ${`${season}${PICK_ON.includes(season) ? ", picked on" : ""}`.padEnd(18)}` +
    KNOWN.map((k) => signed(mean(FOUR.map(({ side, kind }) => called(games, k.known, side, kind, k.measure))), 3).padStart(15)).join(""));
}

console.log("");

/* ---------- the fantasy rows ---------- */

const { rows: every, notes } = await loadBlendRows();

for (const note of notes) {
  console.log(note);
}

/** what every side is rated when a club has no rating, which is only week 1 of the first play file */
const BLANK: TeamValue = (() => {
  const zero = (): Record<Facet, Measure> => ({
    pass: { epa: 0, success: 0 }, run: { epa: 0, success: 0 },
    WR: { epa: 0, success: 0 }, TE: { epa: 0, success: 0 }, RB: { epa: 0, success: 0 },
  });
  const none = { pass: 0, run: 0, WR: 0, TE: 0, RB: 0 };

  return { offence: zero(), defence: zero(), offencePlays: { ...none }, defencePlays: { ...none } };
})();

let unrated = 0;

/** both clubs' ratings going into a player-week, from the weeks before it only */
function sidesOf(e: WeeklyExample): { opp: TeamValue; own: TeamValue } {
  const ratings = value.before(e.season, e.week);

  return { opp: ratings.get(e.opponent) ?? BLANK, own: ratings.get(e.teamId) ?? BLANK };
}

const tails = new Map<string, { lowest: Set<string>; highest: Set<string> }>();

/** -1 against one of the five best defences by a rating, 1 against one of the five softest, else 0 */
function tailOf(e: WeeklyExample, facet: Facet): number {
  const key = `${e.season}|${e.week}|${facet}`;

  if (!tails.has(key)) {
    tails.set(key, extremes(value.before(e.season, e.week), (rating) => rating.defence[facet].epa, TAIL));
  }

  const ends = tails.get(key)!;

  return ends.lowest.has(e.opponent) ? -1 : ends.highest.has(e.opponent) ? 1 : 0;
}

/** the rows the ratings can speak to: on the ridge, so the opponent is known */
const rated = every.filter((r) => r.example !== undefined);

for (const r of rated) {
  const ratings = value.before(r.season, r.week);

  if (!ratings.has(r.example!.opponent) || !ratings.has(r.example!.teamId)) {
    unrated++;
  }
}

console.log(`\n${rated.length} of ${every.length} rows are on the ridge and have an opponent; ` +
  `${unrated} of them found no rating for one of the two clubs`);

const slateKey = (r: Row) => `${r.season}|${r.week}|${r.position}`;
const weekKey = (r: Row) => `${r.season}|${r.week}`;
const shipped = (r: Row) => blendPoints(r.ours, r.sleeper, SHIPPED);

/** a value for every row, less its slate's average over the rows given */
function within(rows: Row[], of: (r: Row) => number): number[] {
  const means = new Map(groupBy(rows, slateKey).map((slate) => [slateKey(slate[0]!), mean(slate.map(of))]));

  return rows.map((r) => of(r) - means.get(slateKey(r))!);
}

/* ---------- part b: the ratings against points and misses ---------- */

interface Reading {
  name: string;
  of: (r: Row) => number;
}

const opp = (facet: Facet, measure: keyof Measure) => (r: Row) => sidesOf(r.example!).opp.defence[facet][measure];
const own = (facet: Facet, measure: keyof Measure) => (r: Row) => sidesOf(r.example!).own.offence[facet][measure];

const EXISTING: Reading[] = [
  { name: "oppIndex, the measure we have", of: (r) => r.example!.oppIndex },
  { name: "implied team total", of: (r) => r.example!.impliedTotal },
];

const READINGS: Record<string, Reading[]> = {
  QB: [
    { name: "opp pass defence, EPA", of: opp("pass", "epa") },
    { name: "opp pass defence, success", of: opp("pass", "success") },
    { name: "own pass offence, EPA", of: own("pass", "epa") },
    { name: "own pass offence, success", of: own("pass", "success") },
    ...EXISTING,
  ],
  RB: [
    { name: "opp run defence, EPA", of: opp("run", "epa") },
    { name: "opp run defence, success", of: opp("run", "success") },
    { name: "opp defence v passes to RB, EPA", of: opp("RB", "epa") },
    { name: "own run offence, EPA", of: own("run", "epa") },
    { name: "own run offence, success", of: own("run", "success") },
    { name: "own pass offence, EPA", of: own("pass", "epa") },
    ...EXISTING,
  ],
  WR: [
    { name: "opp pass defence, EPA", of: opp("pass", "epa") },
    { name: "opp pass defence, success", of: opp("pass", "success") },
    { name: "opp defence v passes to WR, EPA", of: opp("WR", "epa") },
    { name: "own pass offence, EPA", of: own("pass", "epa") },
    { name: "own pass offence, success", of: own("pass", "success") },
    ...EXISTING,
  ],
  TE: [
    { name: "opp pass defence, EPA", of: opp("pass", "epa") },
    { name: "opp pass defence, success", of: opp("pass", "success") },
    { name: "opp defence v passes to TE, EPA", of: opp("TE", "epa") },
    { name: "own pass offence, EPA", of: own("pass", "epa") },
    { name: "own pass offence, success", of: own("pass", "success") },
    ...EXISTING,
  ],
};

console.log("\n=== b. does it go with fantasy points and with our miss? ===\n");
console.log("  Correlations by position over the rows on the ridge, every number taken from its slate's average");
console.log("  first (a slate is one position in one week). A defence rating above zero is the softer defence,");
console.log("  so a rating that means anything correlates above zero with points. 'our miss' is actual less our");
console.log("  ridge, 'line miss' is actual less the 0.8 line. Teammates share an opponent, so the honest");
console.log("  standard error is near 1/sqrt(team-games) and not 1/sqrt(rows).\n");

for (const position of POSITIONS) {
  const rows = rated.filter((r) => r.position === position);
  const teamGamesIn = new Set(rows.map((r) => `${weekKey(r)}|${r.example!.teamId}`)).size;
  const actual = within(rows, (r) => r.actual);
  const ourMiss = within(rows, (r) => r.actual - r.ours);
  const lineMiss = within(rows, (r) => r.actual - shipped(r));
  const oppIndex = within(rows, (r) => r.example!.oppIndex);
  const implied = within(rows, (r) => r.example!.impliedTotal);

  console.log(`  ${position}: ${rows.length} rows, ${teamGamesIn} team-games, se near ${fixed(1 / Math.sqrt(teamGamesIn), 3)}`);
  console.log(`    ${"".padEnd(34)}${"points".padStart(8)}${"our miss".padStart(10)}${"line miss".padStart(11)}` +
    `   line miss by season: ${SEASONS.join("    ")}   with oppIndex  with implied`);

  for (const reading of READINGS[position]!) {
    const x = within(rows, reading.of);
    const bySeason = SEASONS.map((season) => {
      const at = rows.map((r, i) => (r.season === season ? i : -1)).filter((i) => i >= 0);

      return signed(correlation(at.map((i) => x[i]!), at.map((i) => lineMiss[i]!)), 3);
    });

    console.log(`    ${reading.name.padEnd(34)}${signed(correlation(x, actual), 3).padStart(8)}` +
      `${signed(correlation(x, ourMiss), 3).padStart(10)}${signed(correlation(x, lineMiss), 3).padStart(11)}` +
      `${"".padEnd(24)}${bySeason.join("  ")}` +
      `${signed(correlation(x, oppIndex), 3).padStart(16)}${signed(correlation(x, implied), 3).padStart(14)}`);
  }

  console.log("");
}

/** the defence rating each position's tails are cut on, the first being the main one */
const TAIL_FACETS: Record<string, { facet: Facet; name: string }[]> = {
  QB: [{ facet: "pass", name: "pass defence" }],
  RB: [{ facet: "run", name: "run defence" }, { facet: "RB", name: "defence against passes to backs" }],
  WR: [{ facet: "WR", name: "defence against passes to receivers" }, { facet: "pass", name: "pass defence" }],
  TE: [{ facet: "TE", name: "defence against passes to tight ends" }, { facet: "pass", name: "pass defence" }],
};

console.log(`  What the 0.8 line missed against the ${TAIL} best, the middle and the ${TAIL} softest defences by each rating.`);
console.log("  The miss is actual less the line, less the slate's average miss, in points. In brackets is the");
console.log("  standard error with a defence's players in one game taken as one cluster, then the count of rows.");
console.log("  Above zero against the softest and below zero against the best is the line missing the matchup.\n");

for (const position of POSITIONS) {
  const rows = rated.filter((r) => r.position === position);
  const miss = within(rows, (r) => r.actual - shipped(r));
  const cluster = rows.map((r) => `${weekKey(r)}|${r.example!.opponent}`);

  for (const { facet, name } of TAIL_FACETS[position]!) {
    console.log(`  ${position}, by the opponent's ${name}`);
    console.log(`    ${"season".padEnd(8)}${`${TAIL} best`.padStart(24)}${"middle".padStart(24)}${`${TAIL} softest`.padStart(24)}` +
      `${"softest less best".padStart(22)}`);

    for (const season of [...SEASONS, 0]) {
      const cells = [-1, 0, 1].map((tail) => {
        const at = rows.map((r, i) => ((season === 0 || r.season === season) && tailOf(r.example!, facet) === tail ? i : -1))
          .filter((i) => i >= 0);

        return clusteredMean(at.map((i) => miss[i]!), at.map((i) => cluster[i]!));
      });
      const gap = cells[2]!.mean - cells[0]!.mean;
      const gapSe = Math.sqrt(cells[2]!.se ** 2 + cells[0]!.se ** 2);

      console.log(`    ${(season === 0 ? "all" : String(season)).padEnd(8)}` +
        cells.map((c) => `${signed(c.mean)} (${fixed(c.se)}) ${c.n}`.padStart(24)).join("") +
        `${signed(gap)} (${fixed(gapSe)})`.padStart(22));
    }

    console.log("");
  }
}

/* ---------- part c: corrections to the 0.8 line ---------- */

/** a prediction for every row */
type Line = (r: Row) => number;

function pairs(rows: Row[], line: Line): number {
  const tally = emptyTally();

  for (const slate of groupBy(rows, slateKey)) {
    addPairs(tally, slate.map((r) => ({ predicted: line(r), actual: r.actual })));
  }

  return pairRate(tally, "all");
}

/**
 * Columns and target for a fit, each taken from its slate's average first:
 * only the order inside a slate is scored, so a week's or a position's
 * level is not the fit's to learn. blendBeatEval.ts does the same.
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
 * The same centring when a fit is used: a row's columns less the average of
 * the rated rows in its slate. Those are other players' numbers from the
 * same week, all known before kickoff. Centring when fitting and not when
 * predicting is the bug this avoids.
 */
function centring(columns: (r: Row) => number[]) {
  const means = new Map<string, number[]>();

  for (const slate of groupBy(rated, slateKey)) {
    const cols = slate.map(columns);

    means.set(slateKey(slate[0]!), cols[0]!.map((_, j) => mean(cols.map((c) => c[j]!))));
  }

  return (r: Row): number[] => {
    const m = means.get(slateKey(r))!;

    return columns(r).map((v, j) => v - m[j]!);
  };
}

/** one named column a correction reads */
interface Column {
  name: string;
  of: (r: Row) => number;
}

const OPPONENT: Record<string, Column[]> = {
  QB: [
    { name: "pass def EPA", of: opp("pass", "epa") },
    { name: "pass def success", of: opp("pass", "success") },
  ],
  RB: [
    { name: "run def EPA", of: opp("run", "epa") },
    { name: "run def success", of: opp("run", "success") },
    { name: "def v RB targets", of: opp("RB", "epa") },
  ],
  WR: [
    { name: "pass def EPA", of: opp("pass", "epa") },
    { name: "pass def success", of: opp("pass", "success") },
    { name: "def v WR targets", of: opp("WR", "epa") },
  ],
  TE: [
    { name: "pass def EPA", of: opp("pass", "epa") },
    { name: "pass def success", of: opp("pass", "success") },
    { name: "def v TE targets", of: opp("TE", "epa") },
  ],
};

const passOffence: Column[] = [
  { name: "own pass off EPA", of: own("pass", "epa") },
  { name: "own pass off success", of: own("pass", "success") },
];

const OWN: Record<string, Column[]> = {
  QB: passOffence,
  RB: [
    { name: "own run off EPA", of: own("run", "epa") },
    { name: "own run off success", of: own("run", "success") },
    { name: "own pass off EPA", of: own("pass", "epa") },
  ],
  WR: passOffence,
  TE: passOffence,
};

const forEachPosition = (columns: (position: string) => Column[]): Record<string, Column[]> =>
  Object.fromEntries(POSITIONS.map((position) => [position, columns(position)]));

/** two flags per rating: against one of the five best, against one of the five softest */
const TAILS = forEachPosition((position) =>
  TAIL_FACETS[position]!.flatMap(({ facet, name }): Column[] => [
    { name: `${TAIL} best by ${name}`, of: (r) => (tailOf(r.example!, facet) === -1 ? 1 : 0) },
    { name: `${TAIL} softest by ${name}`, of: (r) => (tailOf(r.example!, facet) === 1 ? 1 : 0) },
  ]));

type Fitted = Line & { describe: () => string };

/**
 * A ridge per position on what the 0.8 line missed, for the rows on the
 * ridge, with every column standardised so one penalty means the same for
 * all. A row off the ridge keeps the 0.8 line.
 */
function correction(columnsBy: Record<string, Column[]>, lambda: number) {
  return (train: Row[]): Fitted => {
    const fits = new Map<string, { w: number[]; scale: number[] }>();
    const read = (r: Row) => columnsBy[r.position]!.map((c) => c.of(r));

    for (const position of POSITIONS) {
      const rows = train.filter((r) => r.position === position && r.example);
      const { X, y } = demeaned(rows, read, (r) => r.actual - shipped(r));
      const scale = X[0]!.map((_, j) => Math.sqrt(mean(X.map((x) => x[j]! ** 2))) || 1);
      const w = fitRidge(X.map((x) => x.map((v, j) => v / scale[j]!)), y, lambda);

      fits.set(position, { w, scale });
    }

    const centred = centring(read);
    const line: Line = (r) => {
      const fit = fits.get(r.position);

      if (!r.example || !fit) {
        return shipped(r);
      }

      return shipped(r) + centred(r).reduce((sum, v, j) => sum + (v / fit.scale[j]!) * fit.w[j]!, 0);
    };

    return Object.assign(line, {
      describe: () => POSITIONS.map((position) =>
        `${position}: ` + columnsBy[position]!.map((c, j) => `${c.name} ${signed(fits.get(position)!.w[j]!, 3)}`).join(", "))
        .join("; "),
    });
  };
}

interface Way {
  name: string;
  columns: Record<string, Column[]>;
}

const WAYS: Way[] = [
  { name: "1. opponent ratings", columns: OPPONENT },
  { name: "2. opponent and own offence", columns: forEachPosition((p) => [...OPPONENT[p]!, ...OWN[p]!]) },
  {
    name: "3. opponent ratings x line",
    columns: forEachPosition((p) => OPPONENT[p]!.map((c) => ({ name: `${c.name} x line`, of: (r: Row) => c.of(r) * shipped(r) }))),
  },
  { name: `4. tails only, ${TAIL} best and softest`, columns: TAILS },
  { name: "5. oppIndex alone", columns: forEachPosition(() => [{ name: "oppIndex", of: (r) => r.example!.oppIndex }]) },
];

interface Score {
  season: number;
  gain: number;
  se: number;
  ahead: number;
  behind: number;
  line: Fitted;
}

function scoreWay(way: Way, lambda: number): Score[] {
  return SEASONS.map((held) => {
    const line = correction(way.columns, lambda)(every.filter((r) => r.season !== held));
    const test = every.filter((r) => r.season === held);
    const gaps = groupBy(test, weekKey).map((w) => pairs(w, line) - pairs(w, shipped)).filter(Number.isFinite);

    return {
      season: held,
      gain: pairs(test, line) - pairs(test, shipped),
      se: standardError(gaps),
      ahead: gaps.filter((g) => g > 0).length,
      behind: gaps.filter((g) => g < 0).length,
      line,
    };
  });
}

/** the standard error of the average of the seasons' gains, the seasons taken as separate */
const meanSe = (ses: number[]) => Math.sqrt(ses.reduce((sum, se) => sum + se * se, 0)) / ses.length;

console.log("=== c. does it add pairs? ===\n");
console.log("  A ridge per position on what the 0.8 line missed, fitted on two seasons and scored on the third.");
console.log("  Gains are in points of pair accuracy against the 0.8 line on the same rows, with the standard");
console.log("  error over the weeks in brackets and then the weeks won and lost.");
console.log(`  0.8 line, pairs by season: ${SEASONS.map((s) => `${s} ${pct(pairs(every.filter((r) => r.season === s), shipped))}`).join(", ")}\n`);

/** every way fitted and scored at one penalty, printed as one table */
function gainsTable(label: string, lambda: number): Map<string, Score[]> {
  const results = new Map(WAYS.map((way) => [way.name, scoreWay(way, lambda)]));

  console.log(`  ${label} penalty (${lambda})`);
  console.log(`  ${"way".padEnd(36)}` + SEASONS.map((s) => `${s} gain (se) weeks +/-`.padStart(28)).join("") + "   mean gain (se)");

  for (const way of WAYS) {
    const scores = results.get(way.name)!;
    const cells = scores.map((s) =>
      `${pts(s.gain)} (${pts(s.se).replace("+", "")}) ${s.ahead}/${s.behind}`.padStart(28)).join("");

    console.log(`  ${way.name.padEnd(36)}${cells}   ${pts(mean(scores.map((s) => s.gain))).padStart(6)} ` +
      `(${pts(meanSe(scores.map((s) => s.se))).replace("+", "")})`);
  }

  console.log("");

  return results;
}

const scored = new Map<number, Map<string, Score[]>>();

for (const [label, lambda] of [["heavy", HEAVY], ["light", LIGHT]] as const) {
  scored.set(lambda, gainsTable(label, lambda));
}

console.log("  By position, heavy penalty: the gain averaged over the three held-out seasons, the standard");
console.log("  error over all their weeks, and the weeks won and lost.");
console.log(`  ${"way".padEnd(36)}` + POSITIONS.map((p) => p.padStart(24)).join(""));

for (const way of WAYS) {
  const scores = scored.get(HEAVY)!.get(way.name)!;
  const cells = POSITIONS.map((position) => {
    const gains: number[] = [];
    const gaps: number[] = [];

    for (const score of scores) {
      const test = every.filter((r) => r.season === score.season && r.position === position);

      gains.push(pairs(test, score.line) - pairs(test, shipped));
      gaps.push(...groupBy(test, weekKey).map((w) => pairs(w, score.line) - pairs(w, shipped)).filter(Number.isFinite));
    }

    return `${pts(mean(gains))} (${pts(standardError(gaps)).replace("+", "")}) ` +
      `${gaps.filter((g) => g > 0).length}/${gaps.filter((g) => g < 0).length}`;
  });

  console.log(`  ${way.name.padEnd(36)}` + cells.map((c) => c.padStart(24)).join(""));
}

console.log("\n  What each heavy fit chose for 2026 (fitted on 2024 and 2025), in points per standard deviation of the column:");

for (const way of WAYS) {
  console.log(`    ${way.name}: ${scored.get(HEAVY)!.get(way.name)!.find((s) => s.season === SEASONS.at(-1))!.line.describe()}`);
}

/* ---------- part d: the ratings inside our own ridge ---------- */

/** the shipped ridge's shared columns, copied from fitWeeklyByPosition.ts */
function baseRow(e: WeeklyExample, withOppIndex = true): number[] {
  return [
    1,
    e.last4,
    e.seasonPpg,
    e.prevPpg,
    e.snapRecent,
    ...(withOppIndex ? [e.oppIndex] : []),
    e.home ? 1 : 0,
    e.impliedTotal,
    e.targetsRecent,
    e.carriesRecent,
    e.airYardsRecent,
  ];
}

/** and each position's own, in POSITION_EXTRAS' order */
const EXTRAS: Record<string, (e: WeeklyExample) => number[]> = {
  QB: (e) => [e.spread, e.snapRecent * e.spread],
  RB: (e) => [e.spread, e.rushYdsRecent, e.absenceShare, e.carriesExpected, e.targetsExpected],
  WR: (e) => [e.absenceShare, e.targetsExpected, e.qbAbsenceShare],
  TE: (e) => [e.spread, e.passTendency - 0.57, e.absenceShare, e.qbAbsenceShare],
};

/** the opponent's ratings a position reads, by EPA only to keep the columns few */
const OPPONENT_FACETS: Record<string, Facet[]> = {
  QB: ["pass"],
  RB: ["run", "RB"],
  WR: ["pass", "WR"],
  TE: ["pass", "TE"],
};

const OWN_FACETS: Record<string, PlayKind[]> = { QB: ["pass"], RB: ["run", "pass"], WR: ["pass"], TE: ["pass"] };

const oppRatings = (e: WeeklyExample) => OPPONENT_FACETS[e.position]!.map((f) => TENTHS * sidesOf(e).opp.defence[f].epa);
const ownRatings = (e: WeeklyExample) => OWN_FACETS[e.position]!.map((f) => TENTHS * sidesOf(e).own.offence[f].epa);

interface Variant {
  name: string;
  row: (e: WeeklyExample) => number[];
  /** the names of the rating columns at the end of a position's row, for printing their weights */
  added: (position: string) => string[];
}

const oppNames = (p: string) => OPPONENT_FACETS[p]!.map((f) => `opp ${f}`);
const ownNames = (p: string) => OWN_FACETS[p]!.map((f) => `own ${f}`);

const VARIANTS: Variant[] = [
  { name: "as shipped", row: (e) => [...baseRow(e), ...EXTRAS[e.position]!(e)], added: () => [] },
  {
    name: "opponent ratings added",
    row: (e) => [...baseRow(e), ...EXTRAS[e.position]!(e), ...oppRatings(e)],
    added: oppNames,
  },
  {
    name: "opponent and own offence added",
    row: (e) => [...baseRow(e), ...EXTRAS[e.position]!(e), ...oppRatings(e), ...ownRatings(e)],
    added: (p) => [...oppNames(p), ...ownNames(p)],
  },
  {
    name: "opponent ratings for oppIndex",
    row: (e) => [...baseRow(e, false), ...EXTRAS[e.position]!(e), ...oppRatings(e)],
    added: oppNames,
  },
];

console.log("\n=== d. does it improve our own ridge? ===\n");
console.log(`  Our ridge per position refitted on ${FIRST_PLAYS} to the season before the one scored, with the shipped`);
console.log("  columns and penalty, as it is and with the ratings in it. That is fewer seasons than the shipped");
console.log("  ridge is fitted on, so compare these rows with each other and not with the shipped numbers.");
console.log("  A row off the ridge keeps the line it has. Gains are against 'as shipped' on the same rows.\n");

const games = await loadGames();
const examplesBy = new Map<number, WeeklyExample[]>();

for (let season = FIRST_PLAYS; season < Math.max(...SEASONS); season++) {
  examplesBy.set(season, (await weeklyExamplesForSeason(season, games)).filter((e) => POSITIONS.includes(e.position)));
}

/** each variant's line for each scored season */
const refitted = new Map<string, Map<number, Line>>();
const weightsFor = new Map<string, Map<string, number[]>>();
let copyGap = 0;

for (const season of SEASONS) {
  const past: WeeklyExample[] = [];

  for (let s = FIRST_PLAYS; s < season; s++) {
    past.push(...examplesBy.get(s)!);
  }

  // the columns above are a copy, so check them against the shipped fit on the same examples
  const reference = fitWeeklyByPosition(past);

  for (const variant of VARIANTS) {
    const weights = new Map(POSITIONS.map((position) => {
      const rows = past.filter((e) => e.position === position);

      return [position, fitRidge(rows.map(variant.row), rows.map((e) => e.target), WEEKLY_LAMBDA)];
    }));
    const line: Line = (r) => (r.example ? predictRidge(weights.get(r.position)!, variant.row(r.example)) : r.ours);

    if (!refitted.has(variant.name)) {
      refitted.set(variant.name, new Map());
    }

    refitted.get(variant.name)!.set(season, line);

    if (season === SEASONS.at(-1)) {
      weightsFor.set(variant.name, weights);
    }

    if (variant.name === "as shipped") {
      for (const r of rated.filter((x) => x.season === season)) {
        copyGap = Math.max(copyGap, Math.abs(line(r) - predictWeeklyByPosition(reference, r.example!)));
      }
    }
  }
}

console.log(`  check: 'as shipped' and fitWeeklyByPosition on the same examples differ by at most ${copyGap.toExponential(1)} points\n`);

for (const [label, blend] of [
  ["our line alone", (line: Line): Line => line],
  [`${SHIPPED} Sleeper + ${fixed(1 - SHIPPED, 1)} our line`, (line: Line): Line => (r) => blendPoints(line(r), r.sleeper, SHIPPED)],
] as const) {
  console.log(`  ${label}`);
  console.log(`  ${"variant".padEnd(34)}` + SEASONS.map((s) => `${s} pairs, gain (se) weeks +/-`.padStart(36)).join("") + "   mean gain (se)");

  for (const variant of VARIANTS) {
    const cells: string[] = [];
    const gains: number[] = [];
    const ses: number[] = [];

    for (const season of SEASONS) {
      const test = every.filter((r) => r.season === season);
      const line = blend(refitted.get(variant.name)!.get(season)!);
      const base = blend(refitted.get("as shipped")!.get(season)!);
      const gaps = groupBy(test, weekKey).map((w) => pairs(w, line) - pairs(w, base)).filter(Number.isFinite);
      const gain = pairs(test, line) - pairs(test, base);

      gains.push(gain);
      ses.push(standardError(gaps));
      cells.push(variant.name === "as shipped"
        ? pct(pairs(test, line)).padStart(36)
        : (`${pct(pairs(test, line))}, ${pts(gain)} (${pts(standardError(gaps)).replace("+", "")}) ` +
          `${gaps.filter((g) => g > 0).length}/${gaps.filter((g) => g < 0).length}`).padStart(36));
    }

    console.log(`  ${variant.name.padEnd(34)}${cells.join("")}` +
      (variant.name === "as shipped" ? "" : `   ${pts(mean(gains)).padStart(6)} (${pts(meanSe(ses)).replace("+", "")})`));
  }

  console.log("");
}

console.log(`  For reference, the shipped lines on the same rows (ridge fitted from 2016, so not comparable): our line ` +
  SEASONS.map((s) => `${s} ${pct(pairs(every.filter((r) => r.season === s), (r) => r.ours))}`).join(", ") +
  `; 0.8 line ` + SEASONS.map((s) => `${s} ${pct(pairs(every.filter((r) => r.season === s), shipped))}`).join(", "));

console.log(`\n  The weights the ${SEASONS.at(-1)} fit put on the ratings, in fantasy points per tenth of a point of EPA per play:`);

for (const variant of VARIANTS.filter((v) => v.name !== "as shipped")) {
  console.log(`    ${variant.name}: ` + POSITIONS.map((position) => {
    const names = variant.added(position);
    const w = weightsFor.get(variant.name)!.get(position)!;

    return `${position}: ` + names.map((name, j) => `${name} ${signed(w[w.length - names.length + j]!, 3)}`).join(", ");
  }).join("; "));
}

/* ---------- a check on the setting ---------- */

console.log("\n=== e. does part c turn on how hard the rating is held? ===\n");
console.log(`  Part c again with a lighter rating, set before it was run and not picked on anything: prior`);
console.log(`  ${LIGHTER.priorGames} games, carry ${LIGHTER.carry}, garbage time weight ${LIGHTER.garbageWeight}. Way 5 reads no rating, so it cannot move.\n`);

value = valueOverAverage(plays, LIGHTER);
tails.clear();
gainsTable("heavy", HEAVY);
