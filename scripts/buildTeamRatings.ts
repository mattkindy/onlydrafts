/**
 * Writes docs/data/teams-<season>.json: how each club's offence and
 * defence have played going into the coming week, for the page to show
 * beside a player's matchup.
 *
 * The ratings are the ones scripts/valueOverAverageEval.ts benches:
 * expected points added per play over the league average, with each
 * opponent taken into account, starting the season from last season's
 * final ratings in data/curated/teamValueFinals.csv. They read the plays
 * of the weeks before the coming one and nothing later.
 *
 * No projection reads this file. The bench found the ratings a better
 * measure of a club than its plain average, and found that adding them
 * to the weekly line made it no better.
 *
 * The weekly refresh runs it after the build (scripts/week.ts). A failure
 * here is a warning, since the rest of the refresh is worth publishing
 * without it.
 *
 * Run: npx tsx scripts/buildTeamRatings.ts [--season 2026]
 * Needs data/raw/play_by_play_<season>.csv, players.csv and games.csv.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";

import type { ClubRating, TeamRatingsFile } from "../app/lib/teamRatings.ts";
import { comingWeek, currentSeason, loadGames } from "../src/data/nflverse.js";
import { loadFinals } from "../src/data/teamValueFinals.js";
import { playFileOf, playsIn, targetGroups } from "../src/data/valuePlays.js";
import { valueOverAverage, type TeamValue } from "../src/features/valueOverAverage.js";
import { writeAtomically } from "../src/data/writeAtomically.js";

const DOCS = join(import.meta.dirname, "..", "docs");

/** a thousandth of a point per play is finer than the page ever shows */
const kept = (n: number) => Number(n.toFixed(3));

function clubOf(value: TeamValue): ClubRating {
  return {
    off: { pass: kept(value.offence.pass.epa), run: kept(value.offence.run.epa) },
    def: {
      pass: kept(value.defence.pass.epa),
      run: kept(value.defence.run.epa),
      WR: kept(value.defence.WR.epa),
      TE: kept(value.defence.TE.epa),
      RB: kept(value.defence.RB.epa),
    },
  };
}

async function main(): Promise<void> {
  const flag = process.argv.indexOf("--season");
  const season = flag === -1 ? currentSeason() : Number(process.argv[flag + 1]);

  if (!existsSync(playFileOf(season))) {
    console.warn(`no play file for ${season}, so the team ratings are left as they were`);

    return;
  }

  const games = await loadGames();
  const mine = games.filter((g) => g.season === season);
  const over = mine.length > 0 && mine.every((g) => g.homeScore !== undefined);
  const coming = comingWeek(games, season);
  const finals = await loadFinals();

  if (!finals.has(season - 1)) {
    console.warn(`no final ratings kept for ${season - 1}, so ${season} starts every club at the average`);
  }

  const value = valueOverAverage(
    await playsIn(season, targetGroups()), undefined, (s) => finals.get(s));
  // a finished season has no coming week, and its last week counts too
  const ratings = over ? value.final(season) : value.before(season, coming);
  const file: TeamRatingsFile = {
    season,
    week: over ? coming + 1 : coming,
    teams: Object.fromEntries(
      [...ratings].sort(([a], [b]) => a.localeCompare(b)).map(([team, v]) => [team, clubOf(v)])),
  };
  const path = join(DOCS, "data", `teams-${season}.json`);

  await writeAtomically(path, JSON.stringify(file) + "\n");
  console.log(`team ratings for ${Object.keys(file.teams).length} clubs going into ` +
    `week ${file.week} written to ${path}`);
}

main().catch((error) => {
  console.warn("the team ratings were not written:", error);
});
