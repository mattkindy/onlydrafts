/**
 * Rebuilds docs/data/finish-<season>.json, each player's projected finish
 * at his position week by week, from git history: for each week, the
 * board as it stood at the last commit before that week's first kickoff,
 * with the injury report from that week's slate. The page only rebuilds
 * the coming week each run (scripts/buildSite.ts), so this is for the
 * weeks that went by before that, and for starting over.
 *
 *   npx tsx scripts/backfillFinish.ts [--season 2026] [--opener 2026-09-11T00:15:00Z]
 *
 * Needs the repository's full history (`git fetch --unshallow`).
 *
 * With --coming it reads no history: it works out the coming week, the
 * newest the site has a slate for, from the board and slate on disk, and
 * puts that column in the file as it stands. The weekly refresh runs it
 * that way after the build (scripts/week.ts). Either way, every column's
 * range of finishes is worked out again from the newest board. A failure there is a
 * warning, since the rest of the refresh is worth publishing without it.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  emptyFinish, withRanges, withWeek, type FinishFile,
} from "../app/lib/finishOverTime.ts";
import type { Player } from "../app/lib/scoring.ts";

const args = process.argv.slice(2);
const option = (name: string) => {
  const at = args.indexOf(`--${name}`);

  return at >= 0 ? args[at + 1] : undefined;
};

const season = Number(option("season") ?? 2026);
/**
 * The first kickoff of week 1, in UTC. The 2026 opener is a Thursday night
 * game on 10 September, 8:20 pm Eastern. Every week starts seven days on.
 */
const opener = Date.parse(option("opener") ?? "2026-09-11T00:15:00Z");
const DAY = 24 * 3600 * 1000;
const root = join(import.meta.dirname, "..");
const boardPath = `docs/data/board-${season}.json`;

const git = (...a: string[]) =>
  execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

interface Board { players: Player[] }
interface Slate { players: { key?: string; name: string; status?: string }[] }

/** what the injury report said of each player in a week's slate */
function statusesIn(slate: Slate | null): Record<string, string> {
  const statuses: Record<string, string> = {};

  for (const row of slate?.players ?? []) {
    if (row.key && row.status) {
      statuses[row.key] = row.status;
    }
  }

  return statuses;
}

const out = join(root, "docs", "data", `finish-${season}.json`);

if (args.includes("--coming")) {
  try {
    const read = <T>(name: string) =>
      JSON.parse(readFileSync(join(root, "docs", "data", name), "utf8")) as T;
    const index = read<{ weeks: { season: number; week: number }[] }>("index.json");
    const week = Math.max(...index.weeks.filter((w) => w.season === season).map((w) => w.week));
    const board = read<Board>(`board-${season}.json`);
    const had = existsSync(out) ? read<FinishFile>(`finish-${season}.json`) : emptyFinish(season);

    if (!Number.isFinite(week) || !board.players?.length) {
      throw new Error(`no week or no board for ${season}`);
    }

    const file = withRanges(withWeek(
      had, week, board.players, statusesIn(read<Slate>(`slate-${season}-${week}.json`))),
    board.players);

    writeFileSync(out, JSON.stringify(file));
    console.log(`finish: week ${week} written, ${file.weeks.length} weeks in the file`);
  } catch (error) {
    console.warn(`finish: the coming week was not written: ${String(error)}`);
  }

  process.exit(0);
}

const commits = git("log", "--format=%H %cI", "--", boardPath)
  .trim().split("\n").filter(Boolean)
  .map((line) => {
    const [hash, when] = line.split(" ");

    return { hash: hash!, at: Date.parse(when!) };
  })
  .sort((a, b) => a.at - b.at);

const showJson = <T>(hash: string, path: string): T | null => {
  try {
    return JSON.parse(git("show", `${hash}:${path}`)) as T;
  } catch {
    return null;
  }
};

let file: FinishFile = emptyFinish(season);

for (let week = 1; week <= 18; week++) {
  const kickoff = opener + (week - 1) * 7 * DAY;

  // the coming week is the last: its board is the latest one
  if (kickoff - 7 * DAY > Date.now()) {
    break;
  }

  const before = commits.filter((c) => c.at < kickoff).at(-1);

  if (!before) {
    console.log(`week ${week}: no board before kickoff`);
    continue;
  }

  const board = showJson<Board>(before.hash, boardPath);

  if (!board?.players?.length) {
    console.log(`week ${week}: board at ${before.hash.slice(0, 7)} unreadable`);
    continue;
  }

  const statuses = statusesIn(
    showJson<Slate>(before.hash, `docs/data/slate-${season}-${week}.json`));

  file = withWeek(file, week, board.players, statuses);
  console.log(
    `week ${week}: board ${before.hash.slice(0, 7)} of ` +
      `${new Date(before.at).toISOString().slice(0, 16)}, ` +
      `${Object.keys(statuses).length} listed, ` +
      `${Object.keys(file.rooms.half).length} players kept`);
}

// every column's range is drawn from the newest board, the same as --coming does
const newest = commits.at(-1);
const latest = newest ? showJson<Board>(newest.hash, boardPath) : null;

if (latest?.players?.length) {
  file = withRanges(file, latest.players);
}

writeFileSync(out, JSON.stringify(file));
console.log(`wrote ${out}: ${file.weeks.length} weeks, ${readFileSync(out).length} bytes`);
