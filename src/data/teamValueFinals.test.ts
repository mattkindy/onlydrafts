import { describe, expect, it } from "vitest";

import { emptyValue, FACETS } from "../features/valueOverAverage.js";
import { finalsToCsv, parseFinals, type TeamValueFinals } from "./teamValueFinals.js";

function club(seed: number) {
  const value = emptyValue();

  FACETS.forEach((facet, i) => {
    value.offence[facet] = { epa: seed + i / 10, success: seed / 10 + i / 100 };
    value.defence[facet] = { epa: -seed - i / 10, success: -seed / 10 - i / 100 };
  });

  return value;
}

describe("the kept final ratings", () => {
  const finals: TeamValueFinals = new Map([
    [2025, new Map([["NE", club(0.1)], ["DET", club(0.2)]])],
    [2024, new Map([["NE", club(0.3)]])],
  ]);

  it("come back as they went out", () => {
    const read = parseFinals(finalsToCsv(finals));

    expect([...read.keys()].sort()).toEqual([2024, 2025]);
    expect([...read.get(2025)!.keys()].sort()).toEqual(["DET", "NE"]);

    for (const facet of FACETS) {
      expect(read.get(2025)!.get("DET")!.offence[facet].epa)
        .toBeCloseTo(finals.get(2025)!.get("DET")!.offence[facet].epa, 6);
      expect(read.get(2024)!.get("NE")!.defence[facet].success)
        .toBeCloseTo(finals.get(2024)!.get("NE")!.defence[facet].success, 6);
    }
  });

  it("are written in one order whatever order they were worked out in", () => {
    const turned: TeamValueFinals = new Map([...finals].reverse());

    expect(finalsToCsv(turned)).toBe(finalsToCsv(finals));
  });

  it("leave out a row that names no side or facet the ratings have", () => {
    const read = parseFinals(
      "season,team,side,facet,epa,success\n" +
      "2025,NE,offence,pass,0.1,0.01\n" +
      "2025,NE,special,pass,0.2,0.02\n" +
      "2025,NE,offence,kick,0.3,0.03\n",
    );

    expect(read.get(2025)!.get("NE")!.offence.pass.epa).toBe(0.1);
    expect(read.get(2025)!.get("NE")!.offence.run.epa).toBe(0);
  });
});
