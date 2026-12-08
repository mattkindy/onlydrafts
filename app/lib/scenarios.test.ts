import { describe, expect, it } from "vitest";
import { scenariosOf } from "./scenarios.ts";

const ways = (games: number, keep: (way: number) => boolean) =>
  [...Array(1 << games).keys()].filter(keep);

describe("the shortest scenarios", () => {
  it("names one game where only that game matters", () => {
    // in whenever game 0's first team wins, whatever games 1 and 2 do
    expect(scenariosOf(ways(3, (w) => (w & 1) === 1), 3)).toEqual([{ fixed: 1, value: 1 }]);
  });

  it("says 'a win, or a loss and help' as two scenarios", () => {
    // in with game 0 won, or with game 0 lost and game 2 lost
    const on = ways(3, (w) => (w & 1) === 1 || (w & 4) === 0);

    const got = scenariosOf(on, 3);

    expect(got).toHaveLength(2);
    expect(got).toEqual(expect.arrayContaining([{ fixed: 1, value: 1 }, { fixed: 4, value: 0 }]));
  });

  it("uses a way settled some other way to name fewer results", () => {
    // in for sure with games 0 and 1 both won; with game 0 won and 1 lost
    // it takes points. Letting that way in, game 0 alone is the scenario
    const sure = ways(2, (w) => w === 3);
    const onPoints = ways(2, (w) => w === 1);

    expect(scenariosOf(onPoints, 2, sure)).toEqual([{ fixed: 1, value: 1 }]);
  });

  it("is empty where nothing gets there", () => {
    expect(scenariosOf([], 4)).toEqual([]);
  });
});
