/**
 * Works out each club's team rating at the end of every finished season
 * with a play file on disk, and keeps them in
 * data/curated/teamValueFinals.csv.
 *
 * A season's ratings start from the final ratings of the season before
 * (src/features/valueOverAverage.ts). The weekly refresh downloads the
 * play file for the season being played and no other, so the site's team
 * ratings (scripts/buildTeamRatings.ts) read last season's finals from
 * this file. It wants running once a year, after the regular season ends,
 * and again if the settings of the ratings change.
 *
 * Run: npx tsx scripts/aggregateTeamValue.ts
 * Needs data/raw/play_by_play_2021.csv onward, which fetchData downloads
 * when it is not given --no-plays.
 */

import { existsSync } from "node:fs";

import { loadGames } from "../src/data/nflverse.js";
import {
  finalsToCsv, TEAM_VALUE_FINALS_PATH, type TeamValueFinals,
} from "../src/data/teamValueFinals.js";
import { playFileOf, playsIn, targetGroups } from "../src/data/valuePlays.js";
import { valueOverAverage, type ValuePlay } from "../src/features/valueOverAverage.js";
import { writeAtomically } from "../src/data/writeAtomically.js";

/** the first season the ratings are fitted from, which starts with no season behind it */
const FIRST_PLAYS = 2021;

const games = await loadGames();
const groups = targetGroups();
const plays: ValuePlay[] = [];
const finished: number[] = [];

for (let season = FIRST_PLAYS; existsSync(playFileOf(season)); season++) {
  const mine = games.filter((g) => g.season === season);

  // a season still being played has no final rating yet
  if (mine.length === 0 || mine.some((g) => g.homeScore === undefined)) {
    break;
  }

  const found = await playsIn(season, groups);

  for (const play of found) {
    plays.push(play);
  }

  finished.push(season);
  console.log(`${season}: ${found.length} plays`);
}

if (finished.length === 0) {
  throw new Error(`no finished season with a play file from ${FIRST_PLAYS} on`);
}

const value = valueOverAverage(plays);
const finals: TeamValueFinals = new Map(
  finished.map((season) => [season, value.final(season)]));

await writeAtomically(TEAM_VALUE_FINALS_PATH, finalsToCsv(finals));
console.log(`wrote the finals of ${finished[0]} to ${finished[finished.length - 1]} ` +
  `to ${TEAM_VALUE_FINALS_PATH}`);
