/**
 * Adds each defence's parts to slates written before the build shipped
 * them, so the app can pay a past week's defence under a league's own
 * scoring the way it pays this week's. Only `parts` is added: every
 * figure the slate already shows stays as it was.
 *
 *   npx tsx scripts/backfillDefenceParts.ts --season 2026 --weeks 1-13
 *
 * The parts come from building the week's defence rows again. The data
 * behind them has been revised a little since, so a rebuilt line can sit
 * a tenth or two from the one shipped; a defence whose rebuilt line is
 * further than MOST_DRIFT from its shipped one is left without parts,
 * and the app reads it as built.
 */

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { loadGames } from "../src/data/nflverse.js";
import { defenceSlateRows } from "./defenceRows.js";

const MOST_DRIFT = 0.5;

const { values: args } = parseArgs({
  options: {
    season: { type: "string", default: "2026" },
    weeks: { type: "string" },
  },
});

const range = args.weeks?.match(/^(\d+)-(\d+)$/);

if (!range) {
  throw new Error("give --weeks as first-last, e.g. 1-13");
}

const season = Number(args.season);
const games = await loadGames();

interface FileRow {
  position: string;
  team: string;
  ours: number;
  parts?: Record<string, number>;
}

for (let week = Number(range[1]); week <= Number(range[2]); week++) {
  const path = join(import.meta.dirname, "..", "docs", "data",
    `slate-${season}-${week}.json`);
  const slate = JSON.parse(await readFile(path, "utf8")) as { players: FileRow[] };
  const built = new Map((await defenceSlateRows(season, week, games))
    .map((row) => [row.team, row]));
  let added = 0;
  const skipped: string[] = [];

  for (const row of slate.players) {
    if (row.position !== "DEF" || row.parts) {
      continue;
    }

    const again = built.get(row.team);

    if (!again?.parts || Math.abs(again.ours - row.ours) > MOST_DRIFT) {
      skipped.push(`${row.team} ${row.ours} rebuilt ${again?.ours ?? "missing"}`);
      continue;
    }

    row.parts = again.parts;
    added++;
  }

  await writeFile(path, JSON.stringify(slate));
  console.log(`week ${week}: parts on ${added} defences` +
    (skipped.length ? `, left as built: ${skipped.join("; ")}` : ""));
}
