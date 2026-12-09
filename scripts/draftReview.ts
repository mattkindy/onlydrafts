/**
 * How the August board did as a draft board: its order at each position
 * against the room's (Sleeper's standard ADP) and against what players
 * have scored since.
 *
 * The board is read as it stood before the draft, from the history, and
 * what happened from the board on disk, which carries every week played.
 * Points are season totals through the weeks played, so a player who got
 * hurt counts as the miss he was on draft day.
 *
 *   npx tsx scripts/draftReview.ts [--season 2026] [--before 2026-08-30T23:00:00Z]
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fantasyPoints, type ScoringRules, type StatLine } from "../src/scoring/fantasyPoints.js";

interface BoardPlayer {
  key: string;
  name: string;
  position: string;
  blend?: number;
  adpBy?: Record<string, { adp: number }>;
  weeks?: { w: number; played?: Partial<StatLine> | null }[];
}

const arg = (name: string, fallback: string) => {
  const at = process.argv.indexOf(`--${name}`);

  return at >= 0 ? process.argv[at + 1]! : fallback;
};

const SEASON = Number(arg("season", "2026"));
const BEFORE = arg("before", "2026-08-30T23:00:00Z");
const ROOT = join(import.meta.dirname, "..");
const FILE = `docs/data/board-${SEASON}.json`;
/** how deep each position is compared: the players a twelve-team room drafts */
const DEPTH: Record<string, number> = { QB: 24, RB: 48, WR: 60, TE: 20 };
const ROOM = "standard";

const git = (...args: string[]) => execFileSync("git", args, { cwd: ROOT, maxBuffer: 1 << 27 }).toString();
const hash = git("log", "-1", "--format=%H", `--before=${BEFORE}`, "--", FILE).trim();

if (!hash) {
  throw new Error(`no ${FILE} committed before ${BEFORE}`);
}

const august = (JSON.parse(git("show", `${hash}:${FILE}`)) as { players: BoardPlayer[] }).players;
const now = JSON.parse(readFileSync(join(ROOT, FILE), "utf8")) as { scoredBy: ScoringRules; players: BoardPlayer[] };
const nowByKey = new Map(now.players.map((p) => [p.key, p]));
const zero: StatLine = {
  passYds: 0, passTd: 0, interceptions: 0, rushYds: 0, rushTd: 0, receptions: 0,
  recYds: 0, recTd: 0, fumblesLost: 0, twoPointConversions: 0,
};
const scored = (key: string) => (nowByKey.get(key)?.weeks ?? [])
  .reduce((sum, w) => sum + (w.played ? fantasyPoints({ ...zero, ...w.played } as StatLine, now.scoredBy) : 0), 0);
const lastWeek = Math.max(...now.players.flatMap((p) => (p.weeks ?? []).filter((w) => w.played).map((w) => w.w)));

/** how often an order puts two players the way their points did */
function pairs(order: string[], points: Map<string, number>): number {
  let right = 0;
  let all = 0;

  for (let i = 0; i < order.length; i++) {
    for (let j = i + 1; j < order.length; j++) {
      const a = points.get(order[i]!)!;
      const b = points.get(order[j]!)!;

      if (a === b) {
        continue;
      }

      all++;
      right += a > b ? 1 : 0;
    }
  }

  return all ? right / all : 0;
}

const pct = (n: number) => `${(100 * n).toFixed(1)}%`;

console.log(`board from ${git("log", "-1", "--format=%cI", hash).trim()}, points through week ${lastWeek}\n`);
console.log("position   players   ours    adp     pairs right where they disagree by 6+ spots: ours / adp");

const calls: { name: string; position: string; ours: number; adp: number; got: number; ourWin: boolean }[] = [];

for (const [position, depth] of Object.entries(DEPTH)) {
  const here = august.filter((p) => p.position === position && p.blend !== undefined && p.adpBy?.[ROOM]);
  const byOurs = [...here].sort((a, b) => a.blend! - b.blend!);
  const byAdp = [...here].sort((a, b) => a.adpBy![ROOM]!.adp - b.adpBy![ROOM]!.adp);
  // everyone either order would have drafted at this position
  const pool = new Set([...byOurs.slice(0, depth), ...byAdp.slice(0, depth)].map((p) => p.key));
  const points = new Map([...pool].map((key) => [key, scored(key)]));
  const ourOrder = byOurs.map((p) => p.key).filter((key) => pool.has(key));
  const adpOrder = byAdp.map((p) => p.key).filter((key) => pool.has(key));
  const ourAt = new Map(ourOrder.map((key, at) => [key, at + 1]));
  const adpAt = new Map(adpOrder.map((key, at) => [key, at + 1]));
  const gotAt = new Map([...pool].sort((a, b) => points.get(b)! - points.get(a)!).map((key, at) => [key, at + 1]));
  let ourCalls = 0;
  let adpCalls = 0;

  for (const key of pool) {
    const ours = ourAt.get(key)!;
    const adp = adpAt.get(key)!;

    if (Math.abs(ours - adp) < 6) {
      continue;
    }

    const got = gotAt.get(key)!;
    const ourWin = Math.abs(got - ours) < Math.abs(got - adp);

    if (Math.abs(got - ours) === Math.abs(got - adp)) {
      continue;
    }

    ourWin ? ourCalls++ : adpCalls++;
    calls.push({ name: here.find((p) => p.key === key)!.name, position, ours, adp, got, ourWin });
  }

  console.log(`${position.padEnd(10)} ${String(pool.size).padStart(7)}   ${pct(pairs(ourOrder, points)).padStart(6)}  ${pct(pairs(adpOrder, points)).padStart(6)}     ${ourCalls} / ${adpCalls}`);
}

const shown = (wins: boolean) => calls
  .filter((c) => c.ourWin === wins)
  .sort((a, b) => Math.abs(b.ours - b.adp) - Math.abs(a.ours - a.adp))
  .slice(0, 8)
  .map((c) => `  ${c.name} (${c.position}): ours ${c.position}${c.ours}, adp ${c.position}${c.adp}, finished ${c.position}${c.got}`)
  .join("\n");

console.log(`\nwhere we were right and the room was not, biggest disagreements first:\n${shown(true)}`);
console.log(`\nwhere the room was right:\n${shown(false)}`);
