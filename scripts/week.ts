// The weekly refresh, in order: pull this season's nflverse files, pull
// Sleeper's projections and injury statuses, pull ESPN's projections,
// count this season's touches, count the same work again by leverage,
// pull the forecast, build the site, then add each player's projected
// finish and the team ratings to it.
// Run: npm run week [-- --season 2026]

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { currentSeason } from "../src/data/nflverse.js";

interface Step {
  what: string;
  script: string;
  args: string[];
}

const TSX = fileURLToPath(
  new URL("../node_modules/tsx/dist/cli.mjs", import.meta.url),
);

function run(step: Step): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        TSX,
        fileURLToPath(new URL(step.script, import.meta.url)),
        ...step.args,
      ],
      { stdio: "inherit" },
    );

    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`${step.what} exited ${code}`));
    });
  });
}

async function main(): Promise<void> {
  const flag = process.argv.indexOf("--season");
  const season = flag === -1
    ? currentSeason()
    : Number(process.argv[flag + 1]);
  const rest = process.argv.slice(2).filter(
    (a, i, all) => a !== "--season" && all[i - 1] !== "--season",
  );

  const steps: Step[] = [
    {
      what: "the season's nflverse files",
      script: "fetchData.ts",
      args: ["--seasons", String(season), "--force"],
    },
    {
      // after the nflverse files, because the injury snapshot is for the
      // week the schedule says comes next
      what: "Sleeper's projections and injury statuses",
      script: "fetchSleeperProjections.ts",
      args: ["--seasons", String(season)],
    },
    {
      // a run that cannot reach ESPN leaves its file as it was and still
      // ends well. The build reads when each week was pulled and goes
      // without ESPN for a coming week whose rows are over a day old.
      what: "ESPN's projections",
      script: "fetchEspnProjections.ts",
      args: ["--seasons", String(season), "--coming"],
    },
    {
      what: "the touches table",
      script: "aggregateTouches.ts",
      args: ["--seasons", String(season)],
    },
    {
      // without this the file stops at last season and the board ships
      // with no sleeper score on anybody
      what: "the leverage counts",
      script: "aggregateLeverage.ts",
      args: ["--seasons", String(season)],
    },
    {
      // the slate reads this for the weeks it covers, and a fixture with
      // no row in it comes through with no weather rather than failing
      what: "the weather forecast",
      script: "fetchWeather.ts",
      args: ["--season", String(season)],
    },
    { what: "the site", script: "buildSite.ts", args: ["--season", String(season), ...rest] },
    {
      // the coming week's column of each player's projected finish, read
      // off the board the build just wrote; it warns rather than fails
      what: "each player's projected finish",
      script: "backfillFinish.ts",
      args: ["--season", String(season), "--coming"],
    },
    {
      // how each club's offence and defence have played, which the page
      // shows beside a matchup and no projection reads; it warns rather
      // than fails
      what: "the team ratings",
      script: "buildTeamRatings.ts",
      args: ["--season", String(season)],
    },
  ];

  const started = Date.now();

  for (const step of steps) {
    console.log(`\n=== ${step.what} ===`);
    const at = Date.now();
    await run(step);
    console.log(`${step.what}: ${((Date.now() - at) / 1000).toFixed(1)}s`);
  }

  console.log(
    `\nweek ${season} refreshed in ${((Date.now() - started) / 1000).toFixed(1)}s`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
