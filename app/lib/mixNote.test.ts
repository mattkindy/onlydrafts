import { describe, expect, it } from "vitest";

import { publishedLine, mixSaid, debiasedSleeper } from "../../src/features/sleeperBlend.ts";
import { mixSays } from "./mixNote.ts";
import { readSlate } from "./slate.ts";

const MIX = { ours: 0.1, sleeper: 0.45, espn: 0.45, sleeperAlone: 0.8, qbOff: 0.96 };

describe("how the blend is made, in words", () => {
  it("gives the three shares and the two a player without an ESPN number gets", () => {
    expect(mixSays({ ...MIX, qbOff: 0 })).toEqual([
      "The blend is 10% our number, 45% Sleeper's and 45% ESPN's.",
      "Where ESPN has no number it is 20% ours and 80% Sleeper's.",
    ]);
  });

  it("says what comes off Sleeper's quarterbacks, which is why a blend can sit under all three", () => {
    expect(mixSays(MIX)[2]).toBe(
      "Sleeper's quarterback numbers have run high this season, so 1.0 points come " +
        "off each one before it is mixed. That is why a quarterback's blend can sit " +
        "below all three numbers beside it.");
  });

  it("turns the sentence round where Sleeper has run low", () => {
    expect(mixSays({ ...MIX, qbOff: -0.4 })[2]).toContain("0.4 points go on each one");
  });

  it("says nothing of quarterbacks where the step rounds to nothing", () => {
    expect(mixSays({ ...MIX, qbOff: 0.04 })).toHaveLength(2);
  });

  it("says nothing for a week whose file does not say how it was mixed", () => {
    expect(mixSays(undefined)).toEqual([]);
  });

  it("describes the mix the build ships", () => {
    const said = mixSaid(0.96);
    // a quarterback at 19.9, 19.7 and 20.0, as Purdy was in week 14 of 2026
    const blend = publishedLine(19.9, debiasedSleeper("QB", 19.7, said.qbOff), 20);

    expect(blend).toBeCloseTo(
      said.ours * 19.9 + said.sleeper * (19.7 - said.qbOff) + said.espn * 20, 9);
    expect(blend).toBeLessThan(19.7);
    expect(publishedLine(10, 20)).toBeCloseTo((1 - said.sleeperAlone) * 10 + said.sleeperAlone * 20, 9);
    expect(mixSays(said)[0]).toBe("The blend is 10% our number, 45% Sleeper's and 45% ESPN's.");
  });
});

describe("the mix on a week's file", () => {
  const file = { season: 2026, week: 14, players: [] };

  it("is read where the build wrote all of it", () => {
    expect(readSlate({ ...file, mix: MIX }).mix).toEqual(MIX);
  });

  it("is left off an older file, and one with a share missing", () => {
    expect(readSlate(file).mix).toBeUndefined();
    expect(readSlate({ ...file, mix: { ours: 0.1, sleeper: 0.45 } }).mix).toBeUndefined();
  });
});
