import { describe, expect, it } from "vitest";
import {
  fitWeeklyByPosition,
  predictWeeklyByPosition,
  weeklyParts,
} from "./fitWeeklyByPosition.js";
import type { WeeklyExample } from "./weekly.js";
import { weeklyFactors } from "./weeklyFactors.js";

function example(over: Partial<WeeklyExample> = {}): WeeklyExample {
  return {
    playerId: "wr",
    playerName: "wr",
    position: "WR",
    season: 2025,
    week: 8,
    target: 0,
    targetTargets: 0,
    targetCarries: 0,
    targetReceptions: 0,
    targetRecYds: 0,
    targetRushYds: 0,
    last4: 10,
    gamesBehind: 6,
    targetsRecent: 6,
    carriesRecent: 0,
    gamesMissedRecent: 0,
    targetsExpected: 6,
    carriesExpected: 0,
    airYardsRecent: 60,
    receptionsRecent: 4,
    recYdsRecent: 50,
    rushYdsRecent: 0,
    seasonPpg: 10,
    prevPpg: 9,
    snapRecent: 0.7,
    oppIndex: 1,
    home: true,
    impliedTotal: 22,
    spread: 0,
    targetShareRecent: 0.2,
    backfieldShareRecent: 0,
    passTendency: 0.57,
    staff: { ocChanged: false, hcChanged: false, passShift: 0 },
    questionable: false,
    ruledOut: false,
    status: "",
    limitedPractice: false,
    absenceShare: 0,
    qbAbsenceShare: 0,
    depthRank: 1,
    depthKnown: true,
    teamId: "DET",
    opponent: "KC",
    ...over,
  };
}

/**
 * Receivers whose weeks follow their form, their targets, the opponent and
 * their team's implied points, with a teammate out in one week of five, so
 * the fit has something to find in every column it reads.
 */
const train: WeeklyExample[] = Array.from({ length: 400 }, (_, i) => {
  const form = 4 + (i % 13);
  const targets = 2 + (i % 7);
  const opp = 0.7 + ((i * 7) % 11) / 18;
  const implied = 17 + ((i * 3) % 12);
  const absence = i % 5 === 0 ? 0.3 : 0;

  return example({
    last4: form,
    seasonPpg: form + ((i % 3) - 1),
    prevPpg: form - 1,
    targetsRecent: targets,
    targetsExpected: targets + absence * 10,
    airYardsRecent: targets * 9,
    snapRecent: 0.4 + (i % 6) / 10,
    oppIndex: opp,
    home: i % 2 === 0,
    impliedTotal: implied,
    absenceShare: absence,
    target: 0.6 * form + 0.5 * targets + 3 * (opp - 1) + 0.2 * (implied - 22) +
      4 * absence + ((i % 9) - 4) / 4,
  });
});

const model = fitWeeklyByPosition(train);

describe("a weekly line told as a sum", () => {
  it("adds up to the line the ridge gives", () => {
    for (const e of [
      example(),
      example({ last4: 16, targetsExpected: 9, oppIndex: 1.3, home: false }),
      example({ absenceShare: 0.4, impliedTotal: 27, qbAbsenceShare: 0.9 }),
    ]) {
      const parts = weeklyParts(model, e)!;
      const sum = [...parts.values()].reduce((a, b) => a + b, 0);

      expect(sum).toBeCloseTo(predictWeeklyByPosition(model, e), 9);
    }
  });

  it("starts from the average receiver, so he comes out as just that", () => {
    const means = model.means.get("WR")!;
    const average = example({
      last4: means[1],
      seasonPpg: means[2],
      prevPpg: means[3],
      snapRecent: means[4],
      oppIndex: means[5],
      home: true,
      impliedTotal: means[7],
      targetsRecent: means[8],
      carriesRecent: means[9],
      airYardsRecent: means[10],
      targetsExpected: means[12],
    });
    const parts = weeklyParts(model, average)!;

    // half the rows are at home, so a home game is worth a little over it
    for (const [name, points] of parts) {
      if (!["average", "home"].includes(name)) {
        expect(points, name).toBeCloseTo(0, 9);
      }
    }
  });

  it("gives teammates out nothing when nobody is out", () => {
    const parts = weeklyParts(model, example({ absenceShare: 0, qbAbsenceShare: 0 }))!;

    expect(parts.get("absence")).toBe(0);
    expect(parts.get("qbAbsence")).toBe(0);
    expect(weeklyParts(model, example({ absenceShare: 0.3 }))!.get("absence")).toBeGreaterThan(0);
  });

  it("has no sum for a position the pooled ridge answers", () => {
    expect(weeklyParts(model, example({ position: "K" }))).toBeUndefined();
  });
});

describe("the factors a page names", () => {
  it("gathers the columns and still adds up", () => {
    const e = example({ last4: 15, absenceShare: 0.3, impliedTotal: 26, home: false, oppIndex: 1.2 });
    const factors = weeklyFactors(weeklyParts(model, e)!);
    const sum = Object.values(factors).reduce((a, b) => a + b, 0);

    expect(Object.keys(factors)).toEqual(
      expect.arrayContaining(["average", "form", "role", "matchup", "home", "vegas", "out"]),
    );
    expect(sum).toBeCloseTo(predictWeeklyByPosition(model, e), 1);
    expect(factors.vegas).toBeGreaterThan(0);
    expect(factors.out).toBeGreaterThan(0);
  });

  it("names the factors in order, leaves off nothing worth a hundredth, and keeps a column it does not know", () => {
    const factors = weeklyFactors(new Map([
      ["home", 0.2],
      ["average", 6.3],
      ["last4", 1.004],
      ["seasonPpg", 2],
      ["qbAbsence", 0.001],
      ["somethingNew", 0.5],
    ]));

    expect(factors).toEqual({ average: 6.3, form: 3, role: 0.5, home: 0.2 });
    expect(Object.keys(factors)).toEqual(["average", "form", "role", "home"]);
  });
});
