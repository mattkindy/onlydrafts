/**
 * Whether the board runs low on young receivers.
 *
 * The August 2026 board lost to the draft room at receiver, and its
 * biggest misses were a rookie (Carnell Tate) and a second year receiver
 * (Luther Burden) it had well below where they finished. One season and a
 * couple of names is not a pattern, so this asks the seasons before.
 *
 * For each season from 2019, every fit is trained only on the seasons
 * before it, as the board's are:
 *
 * - Rookies get the board's draft slot model (`rookies.ts`), points a game.
 * - Second year players get the season model, the same blend the board
 *   ranks on, from the one season they have.
 * - Veterans at the same position are the comparison: if the board runs
 *   low on everybody, it is not a young receiver problem.
 *
 * Each is scored against the points a game he went on to average, for
 * players who played three games or more. Bias is the board less what he
 * scored, so a board that runs low reads negative.
 *
 * Then one candidate: the rookie model with its own draft slot slope for
 * receivers. Receivers share the base slope with tight ends today, and
 * backs and quarterbacks have their own.
 *
 * Last, the simulation's line, which is one of the four votes the board
 * orders by (a fifth of a skill player's place). The August walk of each
 * season from 2023 is kept in data/kept/played-<season>.json, and what it
 * handed a player in a game is set beside the draft slot model, the season
 * model and what he scored.
 *
 * Run: npx tsx scripts/youngReceiverEval.ts
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fitRidge, predictRidge } from "../src/backtest/ridge.js";
import { loadGames } from "../src/data/nflverse.js";
import {
  fitRookieModel,
  predictRookie,
  rookiesFor,
} from "../src/features/rookies.js";
import {
  buildSeasonData,
  examplesForTransition,
  fitSeasonModel,
  predictSeasonBlend,
  type SeasonExample,
} from "../src/features/seasonModel.js";
import { scoring } from "../src/scoring/active.js";
import { fantasyPoints, type StatLine } from "../src/scoring/fantasyPoints.js";

const FIRST_DATA = 2015;
const FIRST_TRANSITION = 2017;
const MARKED = [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];
const LIVE = 2026;
/** the rookie fit's own cut: fewer games than this is no read of a rate */
const ENOUGH_GAMES = 3;
const POSITIONS = ["RB", "WR", "TE"];

type Rookie = Awaited<ReturnType<typeof rookiesFor>>[number];

interface Mark {
  season: number;
  name: string;
  position: string;
  stage: "rookie" | "second year" | "veteran";
  /** overall NFL draft pick, 260 undrafted; veterans carry none */
  overall?: number;
  board: number;
  /** the candidate rookie model, for rookies */
  candidate?: number;
  playerId: string;
  actual: number;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const signed = (n: number, places = 1) =>
  Number.isFinite(n) ? `${n >= 0 ? "+" : ""}${n.toFixed(places)}` : "–";

function standardError(xs: number[]): number {
  const m = mean(xs);

  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length - 1) / Math.max(1, xs.length));
}

function seasons(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

const roundOf = (overall: number | undefined) =>
  overall === undefined ? "–"
    : overall <= 32 ? "round 1"
    : overall <= 64 ? "round 2"
    : overall <= 105 ? "round 3"
    : overall < 260 ? "round 4-7"
    : "undrafted";

/** the shipped rookie row with a receiver slope on the draft slot added */
function candidateRow(r: Rookie): number[] {
  const logPick = Math.log(r.overall);

  return [
    1,
    r.position === "QB" ? 1 : 0,
    r.position === "RB" ? 1 : 0,
    r.position === "TE" ? 1 : 0,
    logPick,
    r.position === "RB" ? logPick : 0,
    r.position === "QB" ? logPick : 0,
    r.position === "WR" ? logPick : 0,
    r.vacatedPerGame,
    r.age,
    r.teamPointsPg,
  ];
}

const years = seasons(FIRST_DATA, LIVE);
const data = await buildSeasonData(years);
const games = await loadGames();
const transitions = new Map<number, SeasonExample[]>();
const rookieClasses = new Map<number, Rookie[]>();

for (const year of seasons(FIRST_TRANSITION, LIVE)) {
  transitions.set(year, await examplesForTransition(year, data));
  rookieClasses.set(year, await rookiesFor(year, data, games));
}

const marks: Mark[] = [];

for (const season of MARKED) {
  const train: SeasonExample[] = [];
  const rookieTrain: Rookie[] = [];

  for (const year of seasons(FIRST_TRANSITION, season - 1)) {
    train.push(...transitions.get(year)!);
    rookieTrain.push(...rookieClasses.get(year)!);
  }

  const fit = fitSeasonModel(train);
  const weights = fitRookieModel(rookieTrain);
  const usable = rookieTrain.filter((r) => r.actualPpg !== undefined && r.actualGames >= ENOUGH_GAMES);
  const candidateWeights = fitRidge(usable.map(candidateRow), usable.map((r) => r.actualPpg!), 5);

  for (const r of rookieClasses.get(season)!) {
    if (!POSITIONS.includes(r.position) || r.actualPpg === undefined || r.actualGames < ENOUGH_GAMES) {
      continue;
    }

    marks.push({
      season, name: r.name, position: r.position, stage: "rookie", overall: r.overall, playerId: r.playerId,
      board: predictRookie(weights, r),
      candidate: Math.max(0, predictRidge(candidateWeights, candidateRow(r))),
      actual: r.actualPpg,
    });
  }

  const lastClass = new Map((rookieClasses.get(season - 1) ?? []).map((r) => [r.playerId, r.overall]));
  const summaries = data.get(season)!.summaries;

  for (const e of transitions.get(season)!) {
    if (!POSITIONS.includes(e.position) || (summaries.get(e.playerId)?.games ?? 0) < ENOUGH_GAMES) {
      continue;
    }

    const second = lastClass.has(e.playerId);

    marks.push({
      season,
      playerId: e.playerId,
      name: summaries.get(e.playerId)?.playerName ?? e.playerId,
      position: e.position,
      stage: second ? "second year" : "veteran",
      overall: lastClass.get(e.playerId),
      board: predictSeasonBlend(fit, e),
      actual: e.actualPpg,
    });
  }

  console.log(`${season}: ${marks.filter((m) => m.season === season).length} player seasons marked`);
}

/* ---------- 1. bias by stage and position ---------- */

console.log("\n=== 1. the board less what he scored, points a game ===\n");
console.log("  " + "group".padEnd(30) + "n".padStart(5) + "board".padStart(8) + "scored".padStart(8) +
  "bias".padStart(7) + "   se" + "   seasons low / high");

function biasLine(label: string, kept: Mark[], said: (m: Mark) => number = (m) => m.board): void {
  if (kept.length === 0) {
    return;
  }

  const misses = kept.map((m) => said(m) - m.actual);
  const bySeason = MARKED.map((s) => mean(kept.filter((m) => m.season === s).map((m) => said(m) - m.actual)))
    .filter(Number.isFinite);

  console.log("  " + label.padEnd(30) + String(kept.length).padStart(5) +
    mean(kept.map(said)).toFixed(1).padStart(8) + mean(kept.map((m) => m.actual)).toFixed(1).padStart(8) +
    signed(mean(misses)).padStart(7) + standardError(misses).toFixed(1).padStart(5) +
    `   ${String(bySeason.filter((b) => b < 0).length).padStart(9)} / ${bySeason.filter((b) => b > 0).length}`);
}

const past = marks.filter((m) => m.season < LIVE);

for (const position of POSITIONS) {
  for (const stage of ["rookie", "second year", "veteran"] as const) {
    biasLine(`${position} ${stage}`, past.filter((m) => m.position === position && m.stage === stage));
  }
}

/* ---------- 2. young receivers by draft round ---------- */

console.log("\n=== 2. young receivers by where they were drafted, 2019-2025 ===\n");

for (const stage of ["rookie", "second year"] as const) {
  for (const round of ["round 1", "round 2", "round 3", "round 4-7", "undrafted"]) {
    biasLine(`WR ${stage}, ${round}`,
      past.filter((m) => m.position === "WR" && m.stage === stage && roundOf(m.overall) === round));
  }
}

console.log("\n  veterans the board put at each level, for comparison:");

for (const [low, high] of [[6, 9], [9, 12], [12, 30]] as const) {
  biasLine(`WR veteran, board ${low}-${high}`,
    past.filter((m) => m.position === "WR" && m.stage === "veteran" && m.board >= low && m.board < high));
}

/* ---------- 3. a receiver slope on the draft slot ---------- */

console.log("\n=== 3. the rookie model with its own receiver slope on the draft slot ===\n");

const rookies = past.filter((m) => m.stage === "rookie");

for (const [label, kept] of [
  ["WR rookies", rookies.filter((m) => m.position === "WR")],
  ["WR rookies, rounds 1-2", rookies.filter((m) => m.position === "WR" && (m.overall ?? 260) <= 64)],
  ["every rookie back, receiver, tight end", rookies],
] as const) {
  const mae = (said: (m: Mark) => number) => mean(kept.map((m) => Math.abs(said(m) - m.actual)));

  console.log(`  ${label}`);
  biasLine("    shipped", kept);
  biasLine("    receiver slope", kept, (m) => m.candidate!);
  console.log(`    mae shipped ${mae((m) => m.board).toFixed(2)}, receiver slope ${mae((m) => m.candidate!).toFixed(2)}`);
}

/* ---------- 4. 2026 so far ---------- */

console.log(`\n=== 4. ${LIVE} through the weeks played, young receivers the board was furthest under ===\n`);

/** the two receivers the draft review named, wherever they fall */
const NAMED = ["Carnell Tate", "Luther Burden III"];
const young2026 = marks
  .filter((x) => x.season === LIVE && x.position === "WR" && x.stage !== "veteran")
  .sort((a, b) => (a.board - a.actual) - (b.board - b.actual));

for (const m of [...young2026.slice(0, 10), ...young2026.slice(10).filter((x) => NAMED.includes(x.name))]) {
  console.log(`  ${m.name.padEnd(22)} ${m.stage.padEnd(12)} ${roundOf(m.overall).padEnd(10)} ` +
    `board ${m.board.toFixed(1).padStart(5)}  scored ${m.actual.toFixed(1).padStart(5)}` +
    (m.candidate === undefined ? "" : `  receiver slope ${m.candidate.toFixed(1)}`));
}

/* ---------- 5. the simulation's line ---------- */

const WALKED = [2023, 2024, 2025, 2026];

console.log("\n=== 5. what the August walk handed each group in a game, against what they scored ===\n");

/** what the walk handed each player in a game, under the bench's scoring */
function walkLines(season: number): Map<string, number> {
  const file = JSON.parse(readFileSync(join(import.meta.dirname, "..", "data", "kept", `played-${season}.json`), "utf8")) as {
    made: [string, Partial<StatLine>][];
    games: [string, number][];
  };
  const games = new Map(file.games);
  const zero: StatLine = {
    passYds: 0, passTd: 0, interceptions: 0, rushYds: 0, rushTd: 0, receptions: 0,
    recYds: 0, recTd: 0, fumblesLost: 0, twoPointConversions: 0,
  };

  return new Map(file.made
    .filter(([id]) => (games.get(id) ?? 0) > 0)
    .map(([id, made]) => [id, fantasyPoints({ ...zero, ...made }, scoring()) / games.get(id)!]));
}

const walked = marks
  .filter((m) => WALKED.includes(m.season))
  .flatMap((m) => {
    const line = walkLines(m.season).get(m.playerId);

    return line === undefined ? [] : [{ ...m, walk: line }];
  });

console.log("  " + "group".padEnd(26) + "n".padStart(5) + "model".padStart(8) + "walk".padStart(7) +
  "scored".padStart(8) + "   walk less scored, by season " + WALKED.join("  "));

for (const position of POSITIONS) {
  for (const stage of ["rookie", "second year", "veteran"] as const) {
    const kept = walked.filter((m) => m.position === position && m.stage === stage);

    if (kept.length === 0) {
      continue;
    }

    const bySeason = WALKED.map((s) => {
      const at = kept.filter((m) => m.season === s);

      return at.length ? signed(mean(at.map((m) => m.walk - m.actual))).padStart(5) : "    –";
    }).join("  ");

    console.log("  " + `${position} ${stage}`.padEnd(26) + String(kept.length).padStart(5) +
      mean(kept.map((m) => m.board)).toFixed(1).padStart(8) + mean(kept.map((m) => m.walk)).toFixed(1).padStart(7) +
      mean(kept.map((m) => m.actual)).toFixed(1).padStart(8) + "                                " + bySeason);
  }
}

console.log("\n  rookie receivers by round, every walked season:");

for (const round of ["round 1", "round 2", "round 3", "round 4-7", "undrafted"]) {
  const kept = walked.filter((m) => m.position === "WR" && m.stage === "rookie" && roundOf(m.overall) === round);

  if (kept.length) {
    console.log("  " + `WR rookie, ${round}`.padEnd(26) + String(kept.length).padStart(5) +
      mean(kept.map((m) => m.board)).toFixed(1).padStart(8) + mean(kept.map((m) => m.walk)).toFixed(1).padStart(7) +
      mean(kept.map((m) => m.actual)).toFixed(1).padStart(8));
  }
}
