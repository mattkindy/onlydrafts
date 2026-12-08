/**
 * Where a player's middle week should sit when the odds draw him.
 *
 * A slate ships five figures for a week, and the matchup odds read them as
 * the tenth, quarter, half, three quarters and ninetieth of his week, with
 * the line as the half. The line is his average week, and 59% of 2026's
 * weeks landed under it (`weekBandsEval.ts`), so the odds have his middle
 * week too high. This tries two lower middles against the line:
 *
 *   line    the line, as shipped
 *   curve   the middle of a smooth curve through the four other figures,
 *           the one the player card draws
 *   model   the middle the residual model behind the other four figures
 *           gives, rebuilt the way the build fits it (2016 to the season
 *           before), for quarterbacks, backs, receivers and tight ends;
 *           kickers and defences take the curve's
 *
 * and scores each three ways, on every slate of the season so far:
 *
 *   players   every player who took the field with a line of three or
 *             more: how often he lands under the middle, how far the mean
 *             of his draws is from what he scored, and the CRPS of his week
 *   lineups   made-up lineups of a quarterback, two backs, two receivers,
 *             a tight end and a flex from each week's players, each total
 *             drawn from its players and scored the same way
 *   league    a Sleeper league's real games, both sides' starters priced
 *             under the league's own catch rate: the total of each side,
 *             and each game's chance against its result (Brier, log loss)
 *
 * Lower is better for CRPS, Brier and log loss. The players are drawn on
 * their own here; the odds also move the players in one game together,
 * which the middle does not touch, so the comparison between the three
 * holds though the levels are not the page's.
 *
 *   npx tsx scripts/weekMiddleEval.ts [--season 2026] [--weeks 13]
 *     [--league <sleeper id>] [--sleeper <dir of m<week>.json and players.json>]
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { payFor } from "../app/lib/scoring.ts";
import { movedForCatches, readSlate, slateUnder, type SlateRow } from "../app/lib/slate.ts";
import { weekQuantile } from "../app/lib/outlook.ts";
import { streamFor, weekAt } from "../app/lib/spread.ts";
import { loadGames } from "../src/data/nflverse.js";
import { normalizeName } from "../src/data/names.js";
import { weeklyExamplesForSeason } from "../src/features/weeklyModel.js";
import {
  fitWeeklyByPosition, predictWeeklyByPosition,
} from "../src/features/fitWeeklyByPosition.js";
import { buildResidualModel, outcomeQuantile } from "../src/backtest/intervals.js";

const arg = (name: string) => {
  const at = process.argv.indexOf(`--${name}`);

  return at > 0 ? process.argv[at + 1] : undefined;
};
const season = Number(arg("season") ?? 2026);
const lastWeek = Number(arg("weeks") ?? 13);
const sleeperDir = arg("sleeper");
const DRAWS = 2000;
const SKILL = new Set(["QB", "RB", "WR", "TE"]);
type Way = "line" | "curve" | "model";
const WAYS: Way[] = ["line", "curve", "model"];

// the residual model the slate's own figures came off
const games = await loadGames();
const train = [];

for (let s = 2016; s < season; s++) {
  train.push(...(await weeklyExamplesForSeason(s, games)));
}

const weekly = fitWeeklyByPosition(train);
const residuals = buildResidualModel(
  train.map((e) => ({
    position: e.position,
    predicted: predictWeeklyByPosition(weekly, e),
    actual: e.target,
  })),
  5,
);

/** the middle each way gives, in the slate's own scoring */
function middles(row: { position: string; blend: number; floor: number; q1: number; q3: number; ceiling: number }) {
  const band = { pts: row.blend, low: row.floor, q1: row.q1, q3: row.q3, high: row.ceiling };
  const curve = weekQuantile(band, 1, 0.5);

  return {
    line: row.blend,
    curve,
    model: SKILL.has(row.position)
      ? outcomeQuantile(residuals, row.position, row.blend, 0.5)
      : curve,
  };
}

/** a row's five figures with the middle the way names */
const pointsFor = (row: SlateRow, mid: number) => [row.floor, row.q1 ?? row.blend, mid, row.q3 ?? row.blend, row.ceiling];

/** the CRPS of a sorted sample against what happened */
function crps(sorted: Float64Array, got: number): number {
  const n = sorted.length;
  let near = 0;
  let spread = 0;

  for (let i = 0; i < n; i++) {
    near += Math.abs(sorted[i]! - got);
    spread += (2 * (i + 1) - n - 1) * sorted[i]!;
  }

  return near / n - spread / (n * n);
}

const root = "docs/data/";
const board = JSON.parse(readFileSync(`${root}board-${season}.json`, "utf8"));
const players = new Map<string, any>(board.players.map((p: any) => [p.key, p]));
const slates = new Map<number, ReturnType<typeof readSlate>>();

for (let w = 1; w <= lastWeek; w++) {
  slates.set(w, readSlate(JSON.parse(readFileSync(`${root}slate-${season}-${w}.json`, "utf8"))));
}

// the rebuilt model should give back the figures the slates shipped
{
  let checked = 0;
  let off = 0;

  for (const row of slates.get(lastWeek)!.rows) {
    if (!SKILL.has(row.position) || row.blend < 3 || row.lineFrom === "board") {
      continue;
    }

    checked++;
    off += Math.abs(outcomeQuantile(residuals, row.position, row.blend, 0.1) - row.floor);
  }

  console.log(`rebuilt model against week ${lastWeek}'s floors: ${(off / checked).toFixed(2)} points apart on average over ${checked} rows\n`);
}

// players: each week he played, his draws against what he scored
interface Seen { row: SlateRow; got: number; week: number }

const seen: Seen[] = [];

for (const [w, slate] of slates) {
  for (const row of slate.rows) {
    const week = players.get(row.playerId)?.weeks?.find((x: any) => x.w === w);

    if (!week?.played || row.ruledOut || row.blend < 3 || ["K", "DEF"].includes(row.position)) {
      continue;
    }

    seen.push({ row, got: payFor(week.played, { rec: slate.perCatch }), week: w });
  }
}

const grid = Array.from({ length: DRAWS }, (_, i) => (i + 0.5) / DRAWS);
const drawn = (points: number[]) => {
  const out = Float64Array.from(grid, (u) => weekAt(points, u));

  return out.sort();
};

console.log(`players: ${seen.length} player-weeks, ${season} weeks 1-${lastWeek}`);
console.log("way     under middle   draws' mean - scored   CRPS");
for (const way of WAYS) {
  let under = 0;
  let bias = 0;
  let score = 0;

  for (const { row, got } of seen) {
    const mid = middles({ ...row, q1: row.q1 ?? row.blend, q3: row.q3 ?? row.blend })[way];
    const draws = drawn(pointsFor(row, mid));

    if (got < mid) under++;
    bias += draws.reduce((a, b) => a + b, 0) / draws.length - got;
    score += crps(draws, got);
  }

  console.log(`${way.padEnd(8)}${((100 * under) / seen.length).toFixed(1).padStart(8)}%` +
    `${(bias / seen.length).toFixed(2).padStart(18)}${(score / seen.length).toFixed(3).padStart(14)}`);
}

// lineups: seven of a week's players at a time, the total drawn and scored
{
  const LINEUPS = 300;
  const slotsOf = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"];
  const results: Record<Way, { crps: number; out80: number; under: number; n: number }> = {
    line: { crps: 0, out80: 0, under: 0, n: 0 },
    curve: { crps: 0, out80: 0, under: 0, n: 0 },
    model: { crps: 0, out80: 0, under: 0, n: 0 },
  };

  for (let w = 1; w <= lastWeek; w++) {
    const pool = seen.filter((s) => s.week === w && s.row.blend >= 6);
    const us = streamFor(`lineups|${w}`, LINEUPS * slotsOf.length);

    for (let l = 0; l < LINEUPS; l++) {
      const taken = new Set<string>();
      const side = slotsOf.map((slot, i) => {
        const fits = pool.filter((s) => !taken.has(s.row.playerId) &&
          (slot === "FLEX" ? ["RB", "WR", "TE"].includes(s.row.position) : s.row.position === slot));
        const pick = fits[Math.floor(us[l * slotsOf.length + i]! * fits.length)]!;

        taken.add(pick.row.playerId);

        return pick;
      });
      const got = side.reduce((sum, s) => sum + s.got, 0);
      const draws = streamFor(`lineup|${w}|${l}`, DRAWS * side.length);

      for (const way of WAYS) {
        const totals = new Float64Array(DRAWS);

        side.forEach((s, i) => {
          const mid = middles({ ...s.row, q1: s.row.q1 ?? s.row.blend, q3: s.row.q3 ?? s.row.blend })[way];
          const points = pointsFor(s.row, mid);

          for (let d = 0; d < DRAWS; d++) {
            totals[d] = totals[d]! + weekAt(points, draws[i * DRAWS + d]!);
          }
        });
        totals.sort();
        const r = results[way];

        r.n++;
        r.crps += crps(totals, got);
        if (got < totals[Math.floor(0.1 * DRAWS)]! || got > totals[Math.floor(0.9 * DRAWS)]!) r.out80++;
        if (got < totals[Math.floor(0.5 * DRAWS)]!) r.under++;
      }
    }
  }

  console.log(`\nlineups: ${results.line.n} made-up lineups of seven`);
  console.log("way     under middle   outside 80%   CRPS");
  for (const way of WAYS) {
    const r = results[way];

    console.log(`${way.padEnd(8)}${((100 * r.under) / r.n).toFixed(1).padStart(8)}%` +
      `${((100 * r.out80) / r.n).toFixed(1).padStart(13)}%${(r.crps / r.n).toFixed(3).padStart(10)}`);
  }
}

// a real league's games, priced the way its own scoring pays a catch
if (sleeperDir && existsSync(join(sleeperDir, "players.json"))) {
  const league = JSON.parse(readFileSync(join(sleeperDir, "league.json"), "utf8"));
  const perCatch = league.scoring_settings?.rec ?? 0;
  const ids = JSON.parse(readFileSync(join(sleeperDir, "players.json"), "utf8"));
  const keyOf = (id: string) => {
    const p = ids[id];

    if (!p) {
      return id.toLowerCase();
    }

    return p.position === "DEF" ? id.toLowerCase() : normalizeName(p.full_name ?? `${p.first_name} ${p.last_name}`);
  };
  const fresh = () => ({ crps: 0, brier: 0, log: 0, under: 0 });
  // every starter, against the real result; and the backs, receivers, ends
  // and quarterbacks with a line only, against what those starters scored,
  // since a kicker or defence line is in the build's scoring and not the league's
  const tallies = {
    all: { line: fresh(), curve: fresh(), model: fresh() } as Record<Way, ReturnType<typeof fresh>>,
    skill: { line: fresh(), curve: fresh(), model: fresh() } as Record<Way, ReturnType<typeof fresh>>,
  };
  let games = 0;
  let sides = 0;
  let missing = 0;
  let starters = 0;

  for (let w = 1; w <= lastWeek; w++) {
    const file = join(sleeperDir, `m${w}.json`);

    if (!existsSync(file)) {
      continue;
    }

    const shifted = slateUnder(slates.get(w)!, perCatch);
    const shift = perCatch - slates.get(w)!.perCatch;
    const rows = new Map(shifted.rows.map((r) => [r.playerId, r]));
    const original = new Map(slates.get(w)!.rows.map((r) => [r.playerId, r]));
    const matchups = JSON.parse(readFileSync(file, "utf8")) as any[];
    const byGame = new Map<number, any[]>();

    for (const m of matchups) {
      if (m.matchup_id != null) {
        byGame.set(m.matchup_id, [...(byGame.get(m.matchup_id) ?? []), m]);
      }
    }

    for (const pair of byGame.values()) {
      if (pair.length !== 2) {
        continue;
      }

      for (const kind of ["all", "skill"] as const) {
        const tally = tallies[kind];
        const totals = {} as Record<Way, Float64Array[]>;
        const scored: number[] = [];

        for (const way of WAYS) {
          totals[way] = [];
        }

        for (const [at, side] of pair.entries()) {
          const draws = streamFor(`league|${w}|${side.roster_id}`, DRAWS * side.starters.length);
          const sums = WAYS.map(() => new Float64Array(DRAWS));
          let got = kind === "all" ? (side.points as number) : 0;

          side.starters.forEach((id: string, i: number) => {
            const row = rows.get(keyOf(id));
            const was = original.get(keyOf(id));
            const priced = row && was && row.blend !== 0;

            if (kind === "all") {
              starters++;
              missing += priced ? 0 : 1;
            }

            if (!priced || (kind === "skill" && !SKILL.has(was.position))) {
              return;
            }

            if (kind === "skill") {
              got += Number(side.starters_points?.[i] ?? 0);
            }

            const mids = middles({ ...was, q1: was.q1 ?? was.blend, q3: was.q3 ?? was.blend });

            WAYS.forEach((way, k) => {
              const mid = movedForCatches(mids[way], was.blend, was.catches, shift);
              const points = pointsFor(row, mid);

              for (let d = 0; d < DRAWS; d++) {
                sums[k]![d] = sums[k]![d]! + weekAt(points, draws[i * DRAWS + d]!);
              }
            });
          });
          WAYS.forEach((way, k) => totals[way][at] = sums[k]!);
          scored.push(got);

          if (kind === "all") {
            sides++;
          }

          for (const way of WAYS) {
            const sorted = Float64Array.from(totals[way][at]!).sort();

            tally[way].crps += crps(sorted, got);
            if (got < sorted[Math.floor(0.5 * DRAWS)]!) tally[way].under++;
          }
        }

        const won = scored[0]! > scored[1]! ? 1 : scored[0]! < scored[1]! ? 0 : 0.5;

        for (const way of WAYS) {
          const [a, b] = totals[way];
          let wins = 0;

          for (let d = 0; d < DRAWS; d++) {
            wins += a![d]! > b![d]! ? 1 : 0;
          }

          const p = Math.min(0.999, Math.max(0.001, wins / DRAWS));

          tally[way].brier += (p - won) ** 2;
          tally[way].log += -(won * Math.log(p) + (1 - won) * Math.log(1 - p));
        }
      }

      games++;
    }
  }

  console.log(`\nleague ${league.name}: ${games} games, ${sides} sides, ${missing} of ${starters} starters with no line`);
  for (const kind of ["all", "skill"] as const) {
    console.log(kind === "all"
      ? "every starter, against the real result"
      : "quarterbacks, backs, receivers and tight ends with a line, against what they scored");
    console.log("way     side under middle   side CRPS   game Brier   game log loss");
    for (const way of WAYS) {
      const t = tallies[kind][way];

      console.log(`${way.padEnd(8)}${((100 * t.under) / sides).toFixed(1).padStart(12)}%` +
        `${(t.crps / sides).toFixed(3).padStart(12)}${(t.brier / games).toFixed(4).padStart(13)}` +
        `${(t.log / games).toFixed(4).padStart(15)}`);
    }
  }
}
