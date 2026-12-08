/**
 * Plays the rest of real fourth quarters out with the live engine and
 * sets what it expected against what happened, by how lopsided the game
 * was.
 *
 * The live pages hand a game in progress to the engine at whatever snap
 * the scoreboard last showed. Where a game was decided, a side two or
 * three scores down does not play like one a field goal down: it runs
 * more, lets the clock go and gives its starters a rest, and a side in
 * front kneels. An engine that misses that keeps handing the trailing
 * side's receivers a chance at a late touchdown they did not have, which
 * is what a manager sees as his odds jumping when the side gets the ball
 * back.
 *
 * For every game in a season this takes a snap at each cut, by default
 * the first with ten minutes left and the first with five, builds the state the scoreboard
 * would have given, plays the rest out from it, and scores every skill
 * player in PPR both ways: the engine's mean and his actual points from
 * the play by play. Results are grouped by the margin at the snap and by
 * whether the player's side was in front or behind.
 *
 * Each snap also gets a win chance for the side at home, the engine's
 * against nflfastR's `vegas_home_wp`, the play by play's own model with
 * the closing spread in it, and both are scored on who won.
 *
 * The tables are the season's own, so the cast is that season's; the
 * fit has seen these games, which flatters the level a little but not
 * the comparison between two layouts of the same fit.
 *
 * Run: npx tsx scripts/blowoutProbe.ts [season] [--tables path] [--draws n]
 *   [--cuts 600,300]
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { splitLine } from "../src/data/csv.js";
import {
  leagueOf, remainderFor, type RemainderState,
} from "../app/lib/remainder.ts";
import type { SimTables } from "../app/lib/simTables.ts";

const SEASON = Number(process.argv[2] ?? 2026);

const argAfter = (flag: string) => {
  const at = process.argv.indexOf(flag);

  return at < 0 ? undefined : process.argv[at + 1];
};

const TABLES = argAfter("--tables") ??
  join(import.meta.dirname, "..", "docs", "data", `sim-${SEASON}.json`);
const DRAWS = Number(argAfter("--draws") ?? 400);

const PPR = {
  pass_yd: 0.04, pass_td: 4, pass_int: -2, rush_yd: 0.1, rush_td: 6,
  rec: 1, rec_yd: 0.1, rec_td: 6, fum_lost: -2,
};

/** the snaps a game is cut at, in seconds left, all in the second half */
const CUTS = (argAfter("--cuts") ?? "600,300").split(",").map(Number)
  .filter((cut) => cut > 0 && cut <= 1800);

const BANDS = [
  { name: "within 8", low: 0, high: 8 },
  { name: "9 to 15", low: 9, high: 15 },
  { name: "16 or more", low: 16, high: 99 },
];

const bandFor = (margin: number) =>
  BANDS.findIndex((band) => Math.abs(margin) >= band.low &&
    Math.abs(margin) <= band.high);

/** a touchdown and change, the tail a late spike in the odds comes from */
const BIG = 6;

interface Row {
  [column: string]: string;
}

const number = (text: string | undefined) => {
  const n = Number(text);

  return Number.isFinite(n) ? n : 0;
};

function readPlays(): Map<string, Row[]> {
  const text = readFileSync(
    join(import.meta.dirname, "..", "data", "raw", `play_by_play_${SEASON}.csv`),
    "utf8");
  const lines = text.split("\n");
  const header = splitLine(lines[0]!);
  const games = new Map<string, Row[]>();

  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) {
      continue;
    }

    const cells = splitLine(lines[i]!);
    const row: Row = {};

    header.forEach((name, at) => {
      row[name] = cells[at] ?? "";
    });

    if (row["season_type"] !== "REG") {
      continue;
    }

    const already = games.get(row["game_id"]!) ?? [];
    already.push(row);
    games.set(row["game_id"]!, already);
  }

  return games;
}

/** each player's PPR points over some plays, by his gsis id */
function pointsOver(plays: Row[]): Map<string, number> {
  const points = new Map<string, number>();
  const add = (id: string | undefined, value: number) => {
    if (id && id !== "NA") {
      points.set(id, (points.get(id) ?? 0) + value);
    }
  };

  for (const play of plays) {
    if (play["two_point_conv_result"] && play["two_point_conv_result"] !== "NA") {
      continue;
    }

    add(play["passer_player_id"], number(play["passing_yards"]) * PPR.pass_yd +
      number(play["pass_touchdown"]) * PPR.pass_td +
      number(play["interception"]) * PPR.pass_int);
    add(play["receiver_player_id"],
      number(play["complete_pass"]) * PPR.rec +
      number(play["receiving_yards"]) * PPR.rec_yd +
      number(play["pass_touchdown"]) * PPR.rec_td);
    add(play["rusher_player_id"], number(play["rushing_yards"]) * PPR.rush_yd +
      number(play["rush_touchdown"]) * PPR.rush_td);

    if (number(play["fumble_lost"])) {
      add(play["fumbled_1_player_id"], PPR.fum_lost);
    }
  }

  return points;
}

/** the state the scoreboard would hand the engine at this snap */
function stateAt(snap: Row, week: number): RemainderState | null {
  const home = snap["home_team"]!;
  const away = snap["away_team"]!;
  const withBall = snap["posteam"]!;
  const down = number(snap["down"]);

  if (!withBall || withBall === "NA" || down < 1) {
    return null;
  }

  const ours = number(snap["posteam_score"]);
  const theirs = number(snap["defteam_score"]);
  const secondsLeft = number(snap["game_seconds_remaining"]);

  return {
    home, away,
    points: withBall === home
      ? { [home]: ours, [away]: theirs }
      : { [home]: theirs, [away]: ours },
    secondsLeft,
    withBall,
    yardline: number(snap["yardline_100"]),
    down,
    toGo: number(snap["ydstogo"]),
    timeouts: {
      [home]: number(snap["home_timeouts_remaining"]),
      [away]: number(snap["away_timeouts_remaining"]),
    },
    warningLeft: secondsLeft > 120,
    secondHalf: true,
    week,
  };
}

interface Tally {
  players: number;
  predicted: number;
  actual: number;
  /** how often the engine gave him a touchdown's worth or more */
  bigPredicted: number;
  bigActual: number;
}

/** Brier and log loss of a home win chance, the engine's and the market's */
interface Called {
  snaps: number;
  engine: number;
  market: number;
  engineLog: number;
  marketLog: number;
}

const called = (): Called => ({
  snaps: 0, engine: 0, market: 0, engineLog: 0, marketLog: 0,
});

const logLoss = (chance: number, won: number) => {
  const clipped = Math.min(0.999, Math.max(0.001, chance));

  return -(won * Math.log(clipped) + (1 - won) * Math.log(1 - clipped));
};

const blank = (): Tally => ({
  players: 0, predicted: 0, actual: 0, bigPredicted: 0, bigActual: 0,
});

function main(): void {
  const tables = JSON.parse(readFileSync(TABLES, "utf8")) as SimTables;
  const league = leagueOf(tables);
  const games = readPlays();
  // band, then behind or in front, then position group
  const tallies = new Map<string, Tally>();
  const teamTallies = new Map<string, Tally>();
  const tally = (into: Map<string, Tally>, key: string) => {
    const one = into.get(key) ?? blank();
    into.set(key, one);

    return one;
  };
  const calls = new Map<string, Called>();
  let states = 0;

  for (const [gameId, plays] of games) {
    const week = number(plays[0]!["week"]);
    const last = plays[plays.length - 1]!;
    const finalScore: Record<string, number> = {
      [last["home_team"]!]: number(last["total_home_score"]),
      [last["away_team"]!]: number(last["total_away_score"]),
    };

    for (const cut of CUTS) {
      const at = plays.findIndex((play) =>
        number(play["qtr"]) <= 4 &&
        number(play["game_seconds_remaining"]) <= cut &&
        number(play["down"]) >= 1 && play["posteam"] !== "NA");

      if (at < 0) {
        continue;
      }

      const state = stateAt(plays[at]!, week);

      if (!state || !tables.teams[state.home] || !tables.teams[state.away]) {
        continue;
      }

      const drawn = remainderFor(
        tables, league, state, DRAWS, PPR, number(gameId.replace(/\D/g, "")) + cut);

      if (!drawn) {
        continue;
      }

      states++;
      const actual = pointsOver(plays.slice(at));
      const homeMargin = state.points[state.home]! - state.points[state.away]!;
      const band = bandFor(homeMargin);
      const market = Number(plays[at]!["vegas_home_wp"]);

      if (Number.isFinite(market) && plays[at]!["vegas_home_wp"] !== "NA") {
        let wins = 0;

        for (let draw = 0; draw < DRAWS; draw++) {
          const ahead = homeMargin + drawn.teamPoints[state.home]![draw]! -
            drawn.teamPoints[state.away]![draw]!;
          wins += ahead > 0 ? 1 : ahead === 0 ? 0.5 : 0;
        }

        const engine = wins / DRAWS;
        const finalMargin = finalScore[state.home]! - finalScore[state.away]!;
        const won = finalMargin > 0 ? 1 : finalMargin === 0 ? 0.5 : 0;

        for (const key of [`cut ${cut}`, `band ${band}`, "all"]) {
          const one = calls.get(key) ?? called();
          calls.set(key, one);
          one.snaps++;
          one.engine += (engine - won) ** 2;
          one.market += (market - won) ** 2;
          one.engineLog += logLoss(engine, won);
          one.marketLog += logLoss(market, won);
        }
      }

      for (const team of [state.home, state.away]) {
        const margin = team === state.home ? homeMargin : -homeMargin;
        const side = margin > 0 ? "ahead" : margin < 0 ? "behind" : "level";
        const expected =
          drawn.teamPoints[team]!.reduce((a, b) => a + b, 0) / DRAWS;
        const came = finalScore[team]! - state.points[team]!;

        for (const key of [`${band}|${side}`, `cut ${cut}`]) {
          const own = tally(teamTallies, key);
          own.players++;
          own.predicted += expected;
          own.actual += came;
        }

        // the side's top receiver is the one the engine expects most of
        let top: { key: string; id: string; mean: number } | null = null;

        for (const man of tables.teams[team]!.men) {
          const draws = drawn.players.get(man.key);

          if (!draws) {
            continue;
          }

          let sum = 0;
          let big = 0;

          for (const value of draws) {
            sum += value;
            big += value >= BIG ? 1 : 0;
          }

          const mean = sum / DRAWS;
          const scored = actual.get(man.id) ?? 0;
          const group = man.position === "TE" ? "WR" : man.position;

          if (!["QB", "RB", "WR"].includes(group)) {
            continue;
          }

          const one = tally(tallies, `${band}|${side}|${group}`);
          one.players++;
          one.predicted += mean;
          one.actual += scored;
          one.bigPredicted += big / DRAWS;
          one.bigActual += scored >= BIG ? 1 : 0;

          if (group === "WR" && (!top || mean > top.mean)) {
            top = { key: man.key, id: man.id, mean };
          }
        }

        if (top) {
          const draws = drawn.players.get(top.key)!;
          const scored = actual.get(top.id) ?? 0;
          const one = tally(tallies, `${band}|${side}|top receiver`);
          one.players++;
          one.predicted += top.mean;
          one.actual += scored;
          one.bigPredicted +=
            draws.reduce((n, value) => n + (value >= BIG ? 1 : 0), 0) / DRAWS;
          one.bigActual += scored >= BIG ? 1 : 0;
        }
      }
    }
  }

  const say = (value: number) => value.toFixed(2).padStart(6);
  const pct = (value: number) => `${(value * 100).toFixed(1)}%`.padStart(7);

  console.log(`${states} snaps from ${games.size} games, ${DRAWS} draws each, ` +
    `tables ${TABLES}`);
  console.log("\nteam points still to come: engine, actual");

  for (let band = 0; band < BANDS.length; band++) {
    for (const side of ["behind", "ahead"]) {
      const one = teamTallies.get(`${band}|${side}`);

      if (one?.players) {
        console.log(`  ${BANDS[band]!.name.padEnd(11)} ${side.padEnd(7)}` +
          ` n=${String(one.players).padStart(4)}` +
          ` ${say(one.predicted / one.players)} ${say(one.actual / one.players)}`);
      }
    }
  }

  console.log("\nboth sides, by the seconds left at the snap");

  for (const cut of CUTS) {
    const one = teamTallies.get(`cut ${cut}`);

    if (one?.players) {
      console.log(`  ${String(cut).padStart(5)}s  n=${String(one.players).padStart(4)}` +
        ` ${say(one.predicted / one.players)} ${say(one.actual / one.players)}`);
    }
  }

  console.log("\nwho wins: Brier and log loss, engine against vegas_home_wp");

  const callKeys = [
    "all", ...CUTS.map((cut) => `cut ${cut}`),
    ...BANDS.map((_, band) => `band ${band}`),
  ];

  for (const key of callKeys) {
    const one = calls.get(key);

    if (!one?.snaps) {
      continue;
    }

    const name = key.startsWith("band ")
      ? BANDS[Number(key.slice(5))]!.name
      : key;
    console.log(`  ${name.padEnd(11)} n=${String(one.snaps).padStart(4)}` +
      `  brier ${(one.engine / one.snaps).toFixed(4)}` +
      ` ${(one.market / one.snaps).toFixed(4)}` +
      `  log ${(one.engineLog / one.snaps).toFixed(4)}` +
      ` ${(one.marketLog / one.snaps).toFixed(4)}`);
  }

  console.log(`\nplayer PPR points still to come, and how often ${BIG}+:` +
    " engine, actual");

  for (let band = 0; band < BANDS.length; band++) {
    for (const side of ["behind", "ahead"]) {
      for (const group of ["QB", "RB", "WR", "top receiver"]) {
        const one = tallies.get(`${band}|${side}|${group}`);

        if (!one?.players) {
          continue;
        }

        console.log(`  ${BANDS[band]!.name.padEnd(11)} ${side.padEnd(7)}` +
          ` ${group.padEnd(13)} n=${String(one.players).padStart(4)}` +
          ` ${say(one.predicted / one.players)} ${say(one.actual / one.players)}` +
          ` ${pct(one.bigPredicted / one.players)} ${pct(one.bigActual / one.players)}`);
      }
    }
  }
}

main();
