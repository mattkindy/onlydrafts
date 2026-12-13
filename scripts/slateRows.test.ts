import { describe, expect, it } from "vitest";

import { buildResidualModel } from "../src/backtest/intervals.js";
import { projectionKey } from "../src/data/sleeperProjections.js";
import type { WeekStatus } from "../src/data/weeklyStatus.js";
import {
  blendPoints, publishedLine, SHIPPED_BLEND_WEIGHT,
} from "../src/features/sleeperBlend.js";
import {
  boardSlateRows, cardWeekOf, fixturesIn, slateRow, type BoardPlayer, type BoardWeek,
  type SlateSubject,
} from "./slateRows.js";

const residuals = buildResidualModel(
  Array.from({ length: 40 }, (_, i) => ({
    position: "TE", predicted: 4 + i / 2, actual: 4 + i / 2 + ((i % 9) - 4),
  })),
  4,
);

/** his line blended with Sleeper's 13.41 at the weight that ships */
const BLENDED = Number(blendPoints(14.3, 13.41, SHIPPED_BLEND_WEIGHT).toFixed(1));

const games = [
  { season: 2026, week: 3, homeTeamId: "NO", awayTeamId: "LV" },
  { season: 2026, week: 3, homeTeamId: "GB", awayTeamId: "ATL" },
  { season: 2026, week: 4, homeTeamId: "LV", awayTeamId: "KC" },
];

const bowers: BoardPlayer = {
  playerId: "00-0039338",
  name: "Brock Bowers",
  position: "TE",
  teamId: "LV",
  line: 14.3,
  catches: 5.7,
  catchShare: 0.98,
};

const statusOf = (said: Record<string, WeekStatus>) =>
  (playerId: string) => said[playerId];

function weekOf(over: Partial<BoardWeek> = {}): BoardWeek {
  return {
    season: 2026,
    week: 3,
    residuals,
    fixtures: fixturesIn(games, 2026, 3),
    written: [],
    modelled: new Set(),
    statusOf: statusOf({}),
    projections: new Map([[projectionKey(2026, 3, bowers.playerId), {
      season: 2026, week: 3, gsisId: bowers.playerId, position: "TE",
      points: 13.41, targets: 6.96, carries: 0.23, catches: 5.57,
    }]]),
    quiet: new Set(),
    missedOf: () => 2,
    skyOf: () => ({ note: undefined, lift: 1 }),
    ...over,
  };
}

describe("a board player the weekly model has no row for", () => {
  it("gets a row with his opponent and Sleeper's number", () => {
    const [row] = boardSlateRows([bowers], weekOf());

    expect(row).toBeDefined();
    expect(row!.opponent).toBe("@ NO");
    expect(row!.team).toBe("LV");
    expect(row!.ours).toBe(14.3);
    expect(row!.sleeper).toBe(13.4);
    expect(row!.average).toBe(BLENDED);
    expect(row!.catches).toBe(5.57);
    expect(row!.gamesMissed).toBe(2);
    expect(row!.lineFrom).toBe("board");
    expect(row!.floor).toBeLessThan(row!.average);
    expect(row!.ceiling).toBeGreaterThan(row!.average);
  });

  it("carries the word the injury report used for him", () => {
    const [row] = boardSlateRows([bowers], weekOf({
      statusOf: statusOf({
        [bowers.playerId]: {
          out: false, report: "Questionable", questionable: true,
          limitedPractice: true, team: "LV", position: "TE",
        },
      }),
    }));

    expect(row!.questionable).toBe(true);
    expect(row!.status).toBe("Questionable");
    expect(row!.average).toBe(BLENDED);
  });

  it("reads zero when his club has ruled him out", () => {
    const [row] = boardSlateRows([bowers], weekOf({
      statusOf: statusOf({
        [bowers.playerId]: {
          out: true, report: "Out", questionable: false,
          limitedPractice: false, team: "LV", position: "TE",
        },
      }),
    }));

    expect(row!.ruledOut).toBe(true);
    expect(row!.average).toBe(0);
    expect(row!.ceiling).toBe(0);
  });

  it("reads zero where Sleeper listed him without a number", () => {
    const [row] = boardSlateRows([bowers], weekOf({
      projections: new Map(),
      quiet: new Set([projectionKey(2026, 3, bowers.playerId)]),
    }));

    expect(row!.sleeper).toBe(0);
    expect(row!.average).toBe(0);
    expect(row!.ours).toBe(14.3);
  });

  it("keeps the board's line alone where Sleeper never listed him", () => {
    const [row] = boardSlateRows([bowers], weekOf({ projections: new Map() }));

    expect(row!.sleeper).toBeNull();
    expect(row!.average).toBe(14.3);
  });

  it("has no ESPN figure where ESPN has no line for him", () => {
    const [row] = boardSlateRows([bowers], weekOf({ espnOf: () => undefined }));

    expect(row).not.toHaveProperty("espn");
    expect(row!.average).toBe(BLENDED);
  });

  it("mixes ESPN's number in where it has one", () => {
    const [row] = boardSlateRows([bowers], weekOf({
      espnOf: (playerId) => (playerId === bowers.playerId ? 11.26 : undefined),
    }));

    expect(row!.espn).toBe(11.3);
    expect(row!.average).toBe(Number(publishedLine(14.3, 13.41, 11.26).toFixed(1)));
    expect(row!.average).toBeLessThan(BLENDED);
  });

  it("still reads zero where Sleeper left him blank and ESPN did not", () => {
    const [row] = boardSlateRows([bowers], weekOf({
      projections: new Map(),
      quiet: new Set([projectionKey(2026, 3, bowers.playerId)]),
      espnOf: () => 11.26,
    }));

    expect(row!.espn).toBe(11.3);
    expect(row!.average).toBe(0);
  });

  it("keeps the board's line alone where only ESPN lists him", () => {
    const [row] = boardSlateRows([bowers], weekOf({
      projections: new Map(), espnOf: () => 11.26,
    }));

    expect(row!.sleeper).toBeNull();
    expect(row!.average).toBe(14.3);
  });

  it("zeroes ESPN's number too when his club has ruled him out", () => {
    const [row] = boardSlateRows([bowers], weekOf({
      espnOf: () => 11.26,
      statusOf: statusOf({
        [bowers.playerId]: {
          out: true, report: "Out", questionable: false,
          limitedPractice: false, team: "LV", position: "TE",
        },
      }),
    }));

    expect(row!.espn).toBe(0);
    expect(row!.average).toBe(0);
  });

  it("applies the forecast the way the model's rows do", () => {
    const [row] = boardSlateRows([bowers], weekOf({
      skyOf: () => ({
        note: { wind: 22, temp: 50, wet: false, snow: false }, lift: 0.9,
      }),
      projections: new Map(),
    }));

    expect(row!.ours).toBe(12.9);
    expect(row!.weatherLift).toBe(0.9);
    expect(row!.weather?.wind).toBe(22);
  });

  it("is left to the app when his side is on its bye", () => {
    expect(boardSlateRows([{ ...bowers, teamId: "KC" }], weekOf())).toEqual([]);
  });

  it("is not written twice when the model already has him", () => {
    expect(boardSlateRows([bowers], weekOf({
      modelled: new Set([bowers.playerId]),
    }))).toEqual([]);
    expect(boardSlateRows([bowers], weekOf({
      written: [{ key: "brockbowers" }],
    }))).toEqual([]);
  });
});

describe("the week a board card shows", () => {
  it("is zero where Sleeper lists the player with no number", () => {
    const [row] = boardSlateRows([bowers], weekOf({
      projections: new Map(),
      quiet: new Set([projectionKey(2026, 3, bowers.playerId)]),
    }));

    expect(cardWeekOf(row!, 14.3)).toBe(0);
  });

  it("is zero where the club has ruled the player out", () => {
    const [row] = boardSlateRows([bowers], weekOf({
      statusOf: statusOf({
        [bowers.playerId]: {
          out: true, report: "Out", questionable: false,
          limitedPractice: false, team: "LV", position: "TE",
        },
      }),
    }));

    expect(cardWeekOf(row!, 14.3)).toBe(0);
  });

  it("is our own line, before Sleeper, for a player who is playing", () => {
    const [row] = boardSlateRows([bowers], weekOf());

    expect(row!.average).toBe(BLENDED);
    expect(cardWeekOf(row!, 14.3)).toBe(14.3);
  });
});

describe("what our number is made of", () => {
  const subject: SlateSubject = {
    playerName: "Brock Bowers", position: "TE", teamId: "LV", home: true,
    opponent: "KC", ruledOut: false, questionable: false, status: "",
    receptionsRecent: 5.5, snapRecent: 0.85, gamesMissedRecent: 0, absenceShare: 0,
  };
  const built = {
    factors: { average: 4.6, form: 6.2, role: 2.4, matchup: -0.3, vegas: 0.2 },
    teamTotal: 23.25,
  };

  it("rides along on a row the weekly model wrote, with his team's implied points", () => {
    const row = slateRow(
      residuals, subject, 13.1, undefined, false, undefined, "model", undefined, undefined, built,
    );

    expect(row.built).toEqual(built.factors);
    // implied totals fall on quarter points, so the quarter is kept
    expect(row.teamTotal).toBe(23.25);
  });

  it("is left off a row without it, and off a player ruled out", () => {
    expect(slateRow(residuals, subject, 13.1, undefined, false)).not.toHaveProperty("built");
    expect(slateRow(
      residuals, { ...subject, ruledOut: true }, 13.1, undefined, false,
      undefined, "model", undefined, undefined, built,
    )).not.toHaveProperty("built");
  });
});

describe("what the published lines underweight", () => {
  const back: SlateSubject = {
    playerName: "Bijan Robinson", position: "RB", teamId: "ATL", home: false,
    opponent: "GB", ruledOut: false, questionable: false, status: "",
    receptionsRecent: 3, snapRecent: 0.8, gamesMissedRecent: 0, absenceShare: 0,
    spread: 7, limitedPractice: false,
  };
  const said = {
    season: 2026, week: 3, gsisId: "00-0039000", position: "RB",
    points: 18, targets: 4, carries: 17, catches: 3,
  };

  it("lifts a favourite's back by what the spread is worth, and says so", () => {
    const row = slateRow(residuals, back, 16, said, false, undefined, "model", undefined, 17);
    const mixed = publishedLine(16, 18, 17);

    expect(row.adjust).toEqual({ spread: 0.49 });
    expect(row.spread).toBe(7);
    expect(row.average).toBe(Number((mixed + 0.49).toFixed(1)));
  });

  it("drops a receiver in wind who is questionable and limited", () => {
    const row = slateRow(
      residuals,
      { ...back, position: "WR", spread: 0, questionable: true, limitedPractice: true },
      12, { ...said, position: "WR", points: 12 }, false,
      { note: undefined, lift: 1, wind: 20 }, "model", undefined, 12,
    );

    expect(row.adjust).toEqual({ wind: -1.08, practice: -0.42, questionable: -0.7 });
    expect(row.wind).toBe(20);
    expect(row).not.toHaveProperty("spread");
    expect(row.average).toBe(Number((12 - 1.08 - 0.42 - 0.7).toFixed(1)));
  });

  it("puts nothing back on a player ruled out, benched, or with no Sleeper line", () => {
    expect(slateRow(residuals, { ...back, ruledOut: true }, 16, said, false)).not.toHaveProperty("adjust");
    expect(slateRow(residuals, back, 16, undefined, true)).not.toHaveProperty("adjust");
    expect(slateRow(residuals, back, 16, undefined, false)).not.toHaveProperty("adjust");
  });

  it("reads a board player's spread off the fixture", () => {
    const [row] = boardSlateRows([bowers], weekOf({
      fixtures: fixturesIn([{ season: 2026, week: 3, homeTeamId: "NO", awayTeamId: "LV", spreadLine: -3 }], 2026, 3),
    }));

    // the home side gives three, so Las Vegas is favoured by three
    expect(row!.spread).toBe(3);
    expect(row!.adjust).toEqual({ spread: 0.17 });
  });
});
