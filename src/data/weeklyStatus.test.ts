import { describe, expect, it } from "vitest";

import type { GameRow } from "./nflverse.js";
import { datedDepthRanks } from "./weeklyStatus.js";

const game = (week: number, gameday: string, home: string, away: string): GameRow => ({
  id: `2025_${week}_${away}_${home}`, season: 2025, week, homeTeamId: home, awayTeamId: away,
  gameday, indoors: false, divisional: false,
});

const spot = (dt: string, team: string, playerId: string, position: string, rank: number) => ({
  dt, team, gsis_id: playerId, pos_abb: position, pos_rank: String(rank),
});

describe("the depth chart for the week", () => {
  const rows = [
    spot("2025-09-03T07:00:00Z", "CHI", "00-1", "RB", 1),
    spot("2025-09-03T07:00:00Z", "CHI", "00-2", "RB", 2),
    // he moves up midweek before week 2
    spot("2025-09-10T07:00:00Z", "CHI", "00-1", "RB", 2),
    spot("2025-09-10T07:00:00Z", "CHI", "00-2", "RB", 1),
    // a snapshot taken on game day is not read for that game
    spot("2025-09-14T07:00:00Z", "CHI", "00-1", "RB", 1),
    spot("2025-09-14T07:00:00Z", "CHI", "00-2", "RB", 2),
    // his standing on returns is not his standing at his position
    spot("2025-09-10T07:00:00Z", "CHI", "00-3", "WR", 4),
    spot("2025-09-10T07:00:00Z", "CHI", "00-3", "KR", 1),
    spot("2025-09-03T07:00:00Z", "MIN", "00-9", "QB", 1),
  ];
  const games = [
    game(1, "2025-09-07", "CHI", "MIN"),
    game(2, "2025-09-14", "DET", "CHI"),
  ];
  const depth = datedDepthRanks(rows, games);

  it("reads the last snapshot taken before each side's game", () => {
    expect(depth.covered).toBe(true);
    expect(depth.rankFor("00-1", 1)).toBe(1);
    expect(depth.rankFor("00-2", 1)).toBe(2);
    expect(depth.rankFor("00-1", 2)).toBe(2);
    expect(depth.rankFor("00-2", 2)).toBe(1);
  });

  it("ranks a player only at his own position", () => {
    expect(depth.rankFor("00-3", 2)).toBe(4);
  });

  it("leaves a side with no chart before its game unranked", () => {
    expect(depth.rankFor("00-9", 1)).toBe(1);
    expect(depth.rankFor("00-9", 2)).toBeUndefined();
  });
});
