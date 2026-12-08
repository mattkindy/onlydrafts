import { describe, expect, it } from "vitest";
import type { GameRow } from "../src/data/nflverse.js";
import type { Forecast } from "../src/data/weatherWeekly.js";
import {
  calendarWeek, forecastCount, sleeperPriced, sleeperShare,
} from "./refreshChecks.js";

function game(
  week: number, gameday: string, extra: Partial<GameRow> = {},
): GameRow {
  return {
    id: `2026_${week}_${extra.homeTeamId ?? "CHI"}`, season: 2026, week,
    homeTeamId: "CHI", awayTeamId: "GB", indoors: false, divisional: true,
    gameday, ...extra,
  };
}

function forecast(week: number, homeTeam: string, source: Forecast["source"]) {
  return {
    season: 2026, week, homeTeam, wind: 5, temperature: 60, precipitation: 0,
    precipChance: 0, soaked: false, snow: false, source,
  } satisfies Forecast;
}

describe("sleeperShare", () => {
  it("counts a quiet zero as a number and a null as none", () => {
    expect(sleeperShare([
      { position: "QB", sleeper: 18 },
      { position: "RB", sleeper: 0 },
      { position: "WR", sleeper: null },
      { position: "TE" },
      { position: "K", sleeper: null },
      { position: "DEF", sleeper: 7 },
    ])).toBe(0.5);
  });

  it("is zero on a slate with no skill players", () => {
    expect(sleeperShare([{ position: "DEF", sleeper: 7 }])).toBe(0);
  });
});

describe("sleeperPriced", () => {
  it("counts a player priced from Sleeper in any format", () => {
    expect(sleeperPriced([
      { adpBy: { ppr: { from: "sleeper" } } },
      { adpBy: { ppr: { from: "mocks" }, half: { from: "sleeper" } } },
      { adpBy: { ppr: { from: "mocks" } } },
      { adpBy: null },
      {},
    ])).toBe(2);
  });
});

describe("calendarWeek", () => {
  const scored = { homeScore: 21, awayScore: 17 };
  const games = [
    game(2, "2026-09-20", scored), game(2, "2026-09-21", scored),
    game(3, "2026-09-24", scored), game(3, "2026-09-27", scored),
    game(4, "2026-10-04"),
  ];

  it("is the first week with a game still to play", () => {
    const tuesday = [
      game(2, "2026-09-20", scored), game(2, "2026-09-21", scored),
      game(3, "2026-09-24"), game(3, "2026-09-27"), game(4, "2026-10-04"),
    ];
    const sunday = [
      game(3, "2026-09-24", scored), game(3, "2026-09-27"), game(4, "2026-10-04"),
    ];
    const monday = [
      game(3, "2026-09-24", scored), game(3, "2026-09-27", scored),
      game(4, "2026-10-04"),
    ];

    expect(calendarWeek(tuesday, 2026, new Date("2026-09-22T11:00:00Z"))).toBe(3);
    expect(calendarWeek(sunday, 2026, new Date("2026-09-27T12:00:00Z"))).toBe(3);
    expect(calendarWeek(monday, 2026, new Date("2026-09-28T11:00:00Z"))).toBe(4);
  });

  it("moves on once the week's last game is scored, even the same evening", () => {
    // Monday night scored by 11:20pm ET, which is still Monday on the east
    // coast; the build has moved to week 14 and the calendar must too
    const monday = [
      game(13, "2026-12-06", scored), game(13, "2026-12-07", scored),
      game(14, "2026-12-10"),
    ];

    expect(calendarWeek(monday, 2026, new Date("2026-12-08T04:20:00Z"))).toBe(14);
  });

  it("reads the day on the east coast, where a gameday is written", () => {
    // 8:30pm ET on the Tuesday is already Wednesday in UTC, which would put
    // Monday night two days back and call its missing score stale
    const late = [game(2, "2026-09-21"), game(3, "2026-09-24")];

    expect(calendarWeek(late, 2026, new Date("2026-09-23T00:30:00Z"))).toBe(2);
  });

  it("waits a day for the score of a game that has just ended", () => {
    const monday = [
      game(2, "2026-09-20", { homeScore: 24 }),
      game(2, "2026-09-21"),
      game(3, "2026-09-24"),
    ];
    // the small hours of Tuesday, with Monday night not yet scored
    const tuesday = new Date("2026-09-22T07:00:00Z");

    expect(calendarWeek(monday, 2026, tuesday)).toBe(2);
    expect(calendarWeek(
      [{ ...monday[1]!, homeScore: 17 }, monday[2]!], 2026, tuesday,
    )).toBe(3);
    // a schedule still without the score a day on has stopped updating
    expect(calendarWeek(monday, 2026, new Date("2026-09-23T14:00:00Z")))
      .toBe(3);
  });

  it("is the last week once every game is past", () => {
    expect(calendarWeek(games, 2026, new Date("2027-01-20T11:00:00Z"))).toBe(4);
  });

  it("is week one for a season with no schedule", () => {
    expect(calendarWeek(games, 2027, new Date("2027-08-01T11:00:00Z"))).toBe(1);
  });
});

describe("forecastCount", () => {
  const today = new Date("2026-09-23T11:00:00Z");
  const games = [
    game(3, "2026-09-27", { homeTeamId: "CHI" }),
    game(3, "2026-09-27", { homeTeamId: "BUF" }),
    game(3, "2026-09-27", { homeTeamId: "DET", indoors: true }),
    game(3, "2026-09-21", { homeTeamId: "NYJ", homeScore: 20 }),
    game(6, "2026-10-18", { homeTeamId: "GB" }),
  ];

  it("counts the outdoor games in range and the ones with a forecast", () => {
    expect(forecastCount(games, [
      forecast(3, "CHI", "forecast"),
      forecast(3, "BUF", "climate"),
      forecast(6, "GB", "climate"),
    ], 2026, today, 14)).toEqual({ due: 2, forecast: 1 });
  });

  it("finds nothing due in a week with every game indoors or played", () => {
    expect(forecastCount(games.slice(2, 4), [], 2026, today, 14))
      .toEqual({ due: 0, forecast: 0 });
  });
});
