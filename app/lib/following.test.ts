import { describe, expect, it } from "vitest";

import {
  followTapped, MOST_FOLLOWED, readingSays, readoutSays, spreadLabels, type Readout,
} from "./following.ts";

describe("following teams on the season charts", () => {
  it("adds a team in the next colour, and drops one tapped again", () => {
    expect(followTapped(["me"], "ann")).toEqual(["me", "ann"]);
    expect(followTapped(["me", "ann"], "ann")).toEqual(["me"]);
    expect(followTapped(["me"], "me")).toEqual([]);
  });

  it("keeps every team's colour while another is dropped", () => {
    // dropping the first leaves ann on the second colour, not moved up to the first
    expect(followTapped(["me", "ann", "bo"], "me")).toEqual([null, "ann", "bo"]);
  });

  it("gives a new team the first colour free, not the next one along", () => {
    expect(followTapped([null, "ann", "bo"], "cy")).toEqual(["cy", "ann", "bo"]);
  });

  it("follows four at most, and says so rather than dropping one", () => {
    const four = ["me", "ann", "bo", "cy"];

    expect(four).toHaveLength(MOST_FOLLOWED);
    expect(followTapped(four, "dee")).toBeNull();
    expect(followTapped(four, "bo")).toEqual(["me", "ann", null, "cy"]);
  });
});

describe("the line under a chart", () => {
  const two: Readout = {
    week: "wk 13",
    readings: [
      { owner: "Tarpstone", slot: 0, value: "56%", place: "3rd" },
      { owner: "mattkindy", slot: 1, value: "41%", place: "8th" },
    ],
    of: 12,
    more: null,
  };

  it("lists each team followed in turn, and the league's size once at the end", () => {
    expect(readoutSays(two)).toBe("wk 13 Tarpstone 56% · 3rd, mattkindy 41% · 8th of 12");
    expect(readingSays(two, 0)).toEqual({ name: "Tarpstone", value: "56%", rest: " · 3rd," });
  });

  it("says one team as it always has, with what more the chart says about it", () => {
    expect(readoutSays({ ...two, readings: two.readings.slice(1), more: " · scored 136.6" }))
      .toBe("wk 13 mattkindy 41% · 8th of 12 · scored 136.6");
  });

  it("puts the league's size after the last team that had a figure", () => {
    const blank = { owner: "new", slot: 2, value: null, place: null };

    expect(readoutSays({ ...two, readings: [...two.readings, blank] }))
      .toBe("wk 13 Tarpstone 56% · 3rd, mattkindy 41% · 8th of 12, new –");
  });

  it("says a place alone on a chart of places, with no league size after it", () => {
    const places = {
      ...two,
      readings: [
        { owner: "Tarpstone", slot: 0, value: "1st", place: null },
        { owner: "mattkindy", slot: 1, value: "5th", place: null },
      ],
    };

    expect(readoutSays(places)).toBe("wk 13 Tarpstone 1st, mattkindy 5th");
  });

  it("says so when no team is followed", () => {
    expect(readoutSays({ ...two, readings: [] })).toBe("wk 13 no team followed");
  });
});

describe("names at the ends of lines", () => {
  it("leaves names alone that are already apart", () => {
    expect(spreadLabels([20, 60, 100], 11, 0, 200)).toEqual([20, 60, 100]);
  });

  it("moves two names that would touch apart about their middle", () => {
    expect(spreadLabels([50, 52], 11, 0, 200)).toEqual([45.5, 56.5]);
  });

  it("answers in the order the names came in, whatever their order on the chart", () => {
    const [low, high] = spreadLabels([52, 50], 11, 0, 200);

    expect(high).toBe(45.5);
    expect(low).toBe(56.5);
  });

  it("keeps a full gap between every pair when several lines end together", () => {
    const placed = spreadLabels([80, 81, 79, 80], 11, 0, 200).sort((a, b) => a - b);

    placed.slice(1).forEach((y, i) => expect(y - placed[i]!).toBeCloseTo(11));
  });

  it("keeps the names inside the chart, pushing a crowd at the edge back in", () => {
    const placed = spreadLabels([2, 3, 4], 11, 0, 200);

    expect(Math.min(...placed)).toBe(0);
    expect(placed.sort((a, b) => a - b)).toEqual([0, 11, 22]);
    expect(Math.max(...spreadLabels([199, 200], 11, 0, 200))).toBe(200);
  });

  it("joins a run moved into the names above it", () => {
    // the pair at the bottom is pushed up into the name over it, so all three move as one
    const placed = spreadLabels([180, 195, 200], 11, 0, 200);

    expect(placed).toEqual([178, 189, 200]);
  });
});
