import { describe, expect, it } from "vitest";

import { presets } from "../scoring/fantasyPoints.js";
import {
  ESPN_GOOD_FOR_HOURS,
  espnFetchedToCsv,
  espnKey,
  espnPointsUnder,
  espnProjectionsToCsv,
  espnWeekKey,
  espnWeekUsable,
  joinEspnProjections,
  parseEspnFetched,
  parseEspnWeekly,
  type EspnFetch,
  type EspnPlayerRow,
} from "./espnProjections.js";

const back: EspnPlayerRow = {
  player: {
    id: 4429795,
    defaultPositionId: 2,
    stats: [
      // what he scored in another week, which is not a projection
      { statSourceId: 0, statSplitTypeId: 1, seasonId: 2025, scoringPeriodId: 4, stats: { "24": 140 } },
      {
        statSourceId: 1, statSplitTypeId: 1, seasonId: 2025, scoringPeriodId: 5,
        stats: { "23": 17.4, "24": 87.7, "25": 0.93, "42": 28.3, "43": 0.23, "53": 3.56, "58": 4.49, "72": 0.06, "26": 0.03 },
      },
    ],
  },
};
const ids = new Map([["4429795", "00-0039139"]]);

describe("joinEspnProjections", () => {
  it("reads the projected line for the week asked for", () => {
    const [row] = joinEspnProjections([back], 2025, 5, ids);

    expect(row).toMatchObject({ season: 2025, week: 5, gsisId: "00-0039139", position: "RB", carries: 17.4, targets: 4.49 });
    expect(row!.line.rushYds).toBe(87.7);
    expect(row!.line.twoPointConversions).toBeCloseTo(0.03, 10);
  });

  it("leaves out a player with no line that week, no gsis id or another position", () => {
    expect(joinEspnProjections([back], 2025, 6, ids)).toEqual([]);
    expect(joinEspnProjections([back], 2025, 5, new Map())).toEqual([]);
    expect(joinEspnProjections(
      [{ player: { ...back.player, defaultPositionId: 5 } }], 2025, 5, ids)).toEqual([]);
  });
});

describe("espnPointsUnder", () => {
  it("scores the line at the league's settings", () => {
    const [row] = joinEspnProjections([back], 2025, 5, ids);
    const standard = 8.77 + 0.93 * 6 + 2.83 + 0.23 * 6 - 0.06 * 2 + 0.03 * 2;

    expect(espnPointsUnder(row!, presets.standard)).toBeCloseTo(standard, 6);
    expect(espnPointsUnder(row!, presets.half)).toBeCloseTo(standard + 3.56 / 2, 6);
  });
});

describe("the file", () => {
  it("comes back as it went out", () => {
    const rows = joinEspnProjections([back], 2025, 5, ids);
    const read = parseEspnWeekly(espnProjectionsToCsv(rows));

    expect(read.get(espnKey(2025, 5, "00-0039139"))).toEqual(rows[0]);
  });
});

describe("when a week was pulled", () => {
  const pulled: EspnFetch = {
    season: 2026, week: 14, fetched: "2026-12-10T19:00:00.000Z", final: false,
  };
  const hours = (n: number) => Date.parse(pulled.fetched) + n * 3_600_000;

  it("comes back as it went out", () => {
    const played: EspnFetch = { ...pulled, week: 13, final: true };
    const read = parseEspnFetched(espnFetchedToCsv([pulled, played]));

    expect(read.get(espnWeekKey(2026, 14))).toEqual(pulled);
    expect(read.get(espnWeekKey(2026, 13))).toEqual(played);
  });

  it("is read for a day when the week is still to be played", () => {
    expect(espnWeekUsable(pulled, hours(3))).toBe(true);
    expect(espnWeekUsable(pulled, hours(ESPN_GOOD_FOR_HOURS))).toBe(true);
    expect(espnWeekUsable(pulled, hours(ESPN_GOOD_FOR_HOURS + 1))).toBe(false);
  });

  it("never goes out of date once it is ESPN's last word on the week", () => {
    expect(espnWeekUsable({ ...pulled, final: true }, hours(24 * 300))).toBe(true);
  });

  it("is not read for a week nobody pulled, or one with no time on it", () => {
    expect(espnWeekUsable(undefined, hours(0))).toBe(false);
    expect(espnWeekUsable({ ...pulled, fetched: "" }, hours(0))).toBe(false);
  });
});
