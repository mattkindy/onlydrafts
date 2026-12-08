/**
 * The slate's defence rows: our weekly defence line, Sleeper's beside it,
 * the week drawn off the line's parts for its range, and the parts
 * themselves so a league can pay them its own way. The build writes
 * these into every week's slate; the defence benches and the backfill of
 * past slates read them from here too.
 */

import {
  loadTeamDefenceWeeks, type GameRow,
} from "../src/data/nflverse.js";
import { normalizeName } from "../src/data/names.js";
import {
  loadSleeperDefences, projectionKey, type SleeperDefence,
} from "../src/data/sleeperProjections.js";
import {
  bracketOf,
  DEFENCE_PARTS,
  drawDefenceWeeks,
  drawnQuantile,
  payDefence,
  projectDefenceWeek,
  seedOfName as seedOf,
  STANDARD_DEFENCE_PAYS,
  TRAILING_WEEKS,
  type Parts as DefenceTally,
} from "../src/features/defenceWeek.js";
import { fixturesIn, type SlateRowShape } from "./slateRows.js";

/** what the line expects a side to score where a fixture has no line */
export const IMPLIED_WITHOUT_A_LINE = 22.3;

/** Sleeper ranks the early weeks better than our own line does */
const SLEEPER_THROUGH_WEEK = 4;

const DEFENCE_DRAWS = 2000;

/** one defence's paid week, brackets and all */
const paidDefenceWeek = (parts: DefenceTally, allowed: number) =>
  payDefence(parts, STANDARD_DEFENCE_PAYS) +
  (STANDARD_DEFENCE_PAYS[bracketOf(allowed)] ?? 0);

/**
 * Sleeper's defence week paid under our ladder. Its own total pays a
 * return touchdown that we do not, so its parts are repaid where it
 * published them, and its total is used where it did not.
 */
function sleeperDefencePaid(said: SleeperDefence | undefined) {
  if (!said) {
    return undefined;
  }

  if (said.pointsAllowed <= 0) {
    return said.points;
  }

  return paidDefenceWeek(said.parts, said.pointsAllowed);
}

/** two defences from the slate, so a run can be read at a glance */
export function sayDefenceRows(rows: SlateRowShape[]): void {
  for (const team of ["BUF", "LAC"]) {
    const row = rows.find((r) => r.position === "DEF" && r.team === team);

    if (!row) {
      console.log(`  ${team} has no defence row`);
      continue;
    }

    console.log(
      `  ${row.name} ${row.opponent}: ours ${row.ours}, ` +
      `sleeper ${row.sleeper}, blend ${row.average}, ` +
      `floor ${row.floor}, q1 ${row.q1}, q3 ${row.q3}, ` +
      `ceiling ${row.ceiling}`,
    );
  }
}

/**
 * A defence's row in the slate, the same shape as a skill player's.
 *
 * `ours` is the weekly defence line: the defence's own recent weeks,
 * the sacks the other side gives up and what the line expects that side
 * to score. `sleeper` is Sleeper's parts paid under the same ladder.
 * Through week four Sleeper ranks defences better than our line does,
 * so the blend takes its number there and ours from week five, which is
 * what the defence bench found.
 *
 * The floor and the ceiling come from drawing the week off the parts,
 * the way the start/sit view draws the board's defence, rather than off
 * the skill-position residuals, which know nothing about brackets.
 */
export async function defenceSlateRows(
  season: number, week: number, games: GameRow[],
): Promise<SlateRowShape[]> {
  const sleeperDefences = await loadSleeperDefences();
  const played = (await loadTeamDefenceWeeks(season))
    .filter((w) => w.week < week);
  const lastSeason = await loadTeamDefenceWeeks(season - 1);
  const allowed = new Map<string, number>();
  const implied = new Map<string, number>();
  const fixtures = [...fixturesIn(games, season, week)]
    .map(([team, { against, home }]) => ({ team, against, home }));

  for (const g of games) {
    const at = (team: string) => `${g.season}|${g.week}|${team}`;

    if (g.homeScore !== undefined && g.awayScore !== undefined) {
      allowed.set(at(g.homeTeamId), g.awayScore);
      allowed.set(at(g.awayTeamId), g.homeScore);
    }

    if (g.totalLine !== undefined && g.spreadLine !== undefined) {
      implied.set(at(g.homeTeamId), g.totalLine / 2 - g.spreadLine / 2);
      implied.set(at(g.awayTeamId), g.totalLine / 2 + g.spreadLine / 2);
    }
  }

  /** what each side has given up in sacks a game, this season or last */
  const sacksAllowed = new Map<string, number>();
  const tally = new Map<string, { sacks: number; games: number }>();

  for (const w of played.length ? played : lastSeason) {
    const so = tally.get(w.opponentId) ?? { sacks: 0, games: 0 };
    so.sacks += w.parts["sack"] ?? 0;
    so.games++;
    tally.set(w.opponentId, so);
  }

  for (const [team, so] of tally) {
    sacksAllowed.set(team, so.sacks / so.games);
  }

  /** each defence's own weeks, oldest first, and last season's average */
  const ownWeeks = new Map<string, { paid: number; parts: DefenceTally }[]>();

  for (const w of [...played].sort((a, b) => a.week - b.week)) {
    const gave = allowed.get(`${season}|${w.week}|${w.teamId}`);

    if (gave === undefined) {
      continue;
    }

    ownWeeks.set(w.teamId, [
      ...(ownWeeks.get(w.teamId) ?? []),
      { paid: paidDefenceWeek(w.parts, gave), parts: w.parts },
    ]);
  }

  const lastYear = new Map<string, number>();
  const lastYearGames = new Map<string, { paid: number; games: number }>();

  for (const w of lastSeason) {
    const gave = allowed.get(`${season - 1}|${w.week}|${w.teamId}`);

    if (gave === undefined) {
      continue;
    }

    const so = lastYearGames.get(w.teamId) ?? { paid: 0, games: 0 };
    so.paid += paidDefenceWeek(w.parts, gave);
    so.games++;
    lastYearGames.set(w.teamId, so);
  }

  for (const [team, so] of lastYearGames) {
    lastYear.set(team, so.paid / so.games);
  }

  return fixtures.map(({ team, against, home }) => {
    const own = (ownWeeks.get(team) ?? []).slice(-TRAILING_WEEKS);
    const line = projectDefenceWeek({
      ownPaid: (ownWeeks.get(team) ?? []).map((w) => w.paid),
      lastYearPaid: lastYear.get(team) ?? 7,
      ownParts: Object.fromEntries(DEFENCE_PARTS.map((part) => [
        part,
        own.reduce((sum, w) => sum + (w.parts[part] ?? 0), 0) /
          Math.max(1, own.length),
      ])),
      ownGames: own.length,
      oppSacksAllowed: sacksAllowed.get(against) ?? 2.37,
      impliedAgainst: implied.get(`${season}|${week}|${team}`) ??
        IMPLIED_WITHOUT_A_LINE,
    });
    const sleeper = sleeperDefencePaid(
      sleeperDefences.get(projectionKey(season, week, team)),
    );
    const average = week <= SLEEPER_THROUGH_WEEK && sleeper !== undefined
      ? sleeper
      : line.paid;
    // the spread comes off our parts either way, centred on the blend
    const shift = average - line.paid;
    const weeks = drawDefenceWeeks(
      line.parts, STANDARD_DEFENCE_PAYS, seedOf(team), DEFENCE_DRAWS,
    ).map((n) => n + shift);
    const at = (q: number) => Number(drawnQuantile(weeks, q).toFixed(1));

    return {
      name: team,
      key: normalizeName(team),
      position: "DEF",
      team,
      opponent: (home ? "v " : "@ ") + against,
      ours: Number(line.paid.toFixed(1)),
      sleeper: sleeper === undefined ? null : Number(sleeper.toFixed(1)),
      average: Number(average.toFixed(1)),
      floor: at(0.1),
      ceiling: at(0.9),
      q1: at(0.25),
      q3: at(0.75),
      catches: 0,
      snaps: 100,
      questionable: false,
      ruledOut: false,
      status: "",
      gamesMissed: 0,
      absenceShare: 0,
      // what the figures above were paid from, so the app can pay a
      // defence under a league's own scoring
      parts: Object.fromEntries(Object.entries(line.parts)
        .filter(([, n]) => n > 0)
        .map(([part, n]) => [part, Number(n.toFixed(4))])),
    };
  });
}
