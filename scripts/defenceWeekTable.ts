/**
 * Writes `app/lib/defenceWeekTable.ts`: every defence week of a season,
 * grouped by the points-allowed bracket it landed in, holding what the
 * standard ladder does not pay for (return yards, fourth-down stops,
 * special teams scores, tackles, yards allowed and the like).
 *
 *   npx tsx scripts/defenceWeekTable.ts --stats <dir> --season 2025
 *
 * --stats   Sleeper's weekly stats, s<week>.json, from
 *           api.sleeper.app/v1/stats/nfl/regular/<season>/<week>
 *
 * The app draws a defence's week from its own rates and bracket chances,
 * then takes these extras from a real week in the same bracket, so a
 * league that pays for them gets their spread and their tie to the score
 * (a side that gives up more points kicks off more), and a league that
 * pays nothing for them gets the week it always did.
 */

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

type Stats = Record<string, number>;

const { values: args } = parseArgs({
  options: {
    stats: { type: "string" },
    season: { type: "string", default: "2025" },
    weeks: { type: "string", default: "18" },
  },
});

if (!args.stats) {
  throw new Error("give --stats");
}

/**
 * What a Sleeper league can pay a defence for beyond the standard
 * ladder, as its stat lines spell them. Assisted tackles are tackles
 * less solo ones, and yards-allowed brackets come off yards allowed, so
 * neither needs a column.
 */
const FIELDS = [
  "def_kr_yd", "def_pr_yd", "int_ret_yd", "fum_ret_yd", "blk_kick_ret_yd",
  "fg_ret_yd", "def_4_and_stop", "def_3_and_out", "def_forced_punts",
  "def_st_td", "def_st_fum_rec", "def_st_ff", "def_2pt", "ff", "qb_hit",
  "sack_yd", "tkl", "tkl_loss", "tkl_solo", "def_pass_def",
  "def_st_tkl_solo", "yds_allow", "pts_allow",
];

const BRACKETS = [
  "pts_allow_0", "pts_allow_1_6", "pts_allow_7_13", "pts_allow_14_20",
  "pts_allow_21_27", "pts_allow_28_34", "pts_allow_35p",
];

/** yards-allowed brackets as Sleeper names them, by the most yards in each */
const YARD_BRACKETS: [string, number][] = [
  ["yds_allow_0_100", 99], ["yds_allow_100_199", 199],
  ["yds_allow_200_299", 299], ["yds_allow_300_349", 349],
  ["yds_allow_350_399", 399], ["yds_allow_400_449", 449],
  ["yds_allow_450_499", 499], ["yds_allow_500_549", 549],
  ["yds_allow_550p", Infinity],
];

const byBracket: Record<string, number[][]> = Object.fromEntries(
  BRACKETS.map((b) => [b, []]),
);
let yardsChecked = 0;

for (let week = 1; week <= Number(args.weeks); week++) {
  const said = JSON.parse(
    await readFile(join(args.stats, `s${week}.json`), "utf8"),
  ) as Record<string, Stats | null>;

  for (const [id, stats] of Object.entries(said)) {
    // a defence goes by its team code, a player by a number
    if (!/^[A-Z]+$/.test(id) || !stats || (stats["gp"] ?? 0) < 1) {
      continue;
    }

    const landed = BRACKETS.filter((b) => stats[b]);

    if (landed.length !== 1) {
      throw new Error(`${id} week ${week} sits in ${landed.length} brackets`);
    }

    // the yards-allowed bracket must come back off the yards, or the app
    // would pay a league's yardage ladder wrongly
    const yards = stats["yds_allow"] ?? 0;
    const named = YARD_BRACKETS.find(([b]) => stats[b])?.[0];
    const worked = YARD_BRACKETS.find(([, most]) => yards <= most)![0];

    if (named !== undefined) {
      if (named !== worked) {
        throw new Error(`${id} week ${week}: ${yards} yards is ${worked}, Sleeper says ${named}`);
      }

      yardsChecked++;
    }

    byBracket[landed[0]!]!.push(FIELDS.map((f) => Math.round(stats[f] ?? 0)));
  }
}

const total = Object.values(byBracket).reduce((sum, rows) => sum + rows.length, 0);
const out = join(import.meta.dirname, "..", "app", "lib", "defenceWeekTable.ts");
const rows = BRACKETS.map((b) =>
  `  ${b}: [\n${byBracket[b]!.map((r) => `    [${r.join(",")}],`).join("\n")}\n  ],`)
  .join("\n");

await writeFile(out, `/**
 * Every defence week of ${args.season}, ${total} of them, grouped by the
 * points-allowed bracket it landed in. Each row holds what the standard
 * ladder does not pay for, in the order of DEFENCE_WEEK_FIELDS.
 *
 * Written by scripts/defenceWeekTable.ts from Sleeper's weekly stats.
 * Do not edit by hand.
 */

export const DEFENCE_WEEK_SEASON = ${args.season};

export const DEFENCE_WEEK_FIELDS = ${JSON.stringify(FIELDS)} as const;

export const DEFENCE_WEEKS: Record<string, readonly (readonly number[])[]> = {
${rows}
};
`);

console.log(`${total} defence weeks written to ${out}`);
console.log(Object.entries(byBracket).map(([b, r]) => `${b} ${r.length}`).join(", "));
console.log(`yards-allowed brackets checked against Sleeper on ${yardsChecked} weeks`);
