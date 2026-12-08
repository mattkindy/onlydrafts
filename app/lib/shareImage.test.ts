import { describe, expect, it } from "vitest";

import {
  fileNameFor, layoutGame, layoutWeek, pctPairText, subtitleFor, textOf, WIDTH, wrapWords,
  type ShareGame,
} from "./shareImage.ts";

function game(
  home: [string, number, number, number], away: [string, number, number, number],
  owners?: [string, string],
): ShareGame {
  return {
    sides: [
      {
        name: home[0], points: home[1], projected: home[2], odds: home[3],
        ...(owners ? { owner: owners[0] } : {}),
      },
      {
        name: away[0], points: away[1], projected: away[2], odds: away[3],
        ...(owners ? { owner: owners[1] } : {}),
      },
    ],
  };
}

const week = {
  league: "Dynasty Warriors",
  week: 3,
  games: [
    game(["Team Rocket", 88.4, 120.25, 0.63], ["Gronk Life", 72, 110.4, 0.37]),
    game(["Sunday Scaries", 0, 99.9, 0.5], ["Bye Week", 0, 99.9, 0.5]),
  ],
};

describe("layoutWeek", () => {
  it("stacks the cards down the page without overlapping", () => {
    const layout = layoutWeek(week);

    expect(layout.width).toBe(WIDTH);
    expect(layout.cards).toHaveLength(2);

    const [first, second] = layout.cards;

    expect(second!.y).toBeGreaterThan(first!.y + first!.height);
    expect(layout.height).toBeGreaterThan(second!.y + second!.height);
  });

  it("marks the favoured side and leaves a tie unmarked", () => {
    const [close, tied] = layoutWeek(week).cards;

    expect(close!.sides.map((s) => s.favoured)).toEqual([true, false]);
    expect(tied!.sides.map((s) => s.favoured)).toEqual([false, false]);
  });

  it("fills the bar with the left side's chance", () => {
    expect(layoutWeek(week).cards[0]!.fill).toBeCloseTo(0.63);
  });

  it("says the league, the week, the points, the odds, and the site", () => {
    const said = textOf(layoutWeek(week));

    expect(said[0]).toBe("Dynasty Warriors");
    expect(said[1]).toBe("week 3");
    expect(said).toContain("Team Rocket");
    expect(said).toContain("88.40");
    expect(said).toContain("120.25 proj");
    expect(said).toContain("63%");
    expect(said.at(-1)).toBe("onlydrafts");
  });

  it("leaves room for the owners when the league gives them", () => {
    const withOwners = layoutWeek({
      ...week,
      games: [game(
        ["Team Rocket", 88.4, 120.25, 0.63],
        ["Gronk Life", 72, 110.4, 0.37],
        ["matt", "dave"],
      )],
    });

    expect(withOwners.cards[0]!.height)
      .toBeGreaterThan(layoutWeek(week).cards[0]!.height);
    expect(textOf(withOwners)).toContain("matt");
  });

  it("leaves the owner out when it is the team name again", () => {
    const same = layoutWeek({
      ...week,
      games: [game(
        ["matt", 1, 2, 0.5], ["dave", 1, 2, 0.5], ["matt", "dave"])],
    });

    expect(same.cards[0]!.sides[0]!.owner).toBe(null);
  });

  it("shows a week still to come as projected, not as 0 to 0", () => {
    const later = layoutWeek({
      league: "Dynasty Warriors",
      week: 14,
      ahead: true,
      games: [game(["Team Rocket", 0, 120.25, 0.63], ["Gronk Life", 0, 110.4, 0.37])],
    });
    const said = textOf(later);

    expect(later.subtitle).toBe("week 14, projected");
    expect(later.cards[0]!.sides.map((s) => s.points)).toEqual(["120.25", "110.40"]);
    expect(later.cards[0]!.sides.map((s) => s.projected))
      .toEqual(["projected", "projected"]);
    expect(said).not.toContain("0.00");
    expect(said).toContain("63%");
    expect(layoutGame("Dynasty Warriors", 14, week.games[0]!, true).subtitle)
      .toBe("week 14, projected");
  });

  it("gives an empty week a header and a footer and no cards", () => {
    const empty = layoutWeek({ league: "Dynasty Warriors", week: 3, games: [] });

    expect(empty.cards).toEqual([]);
    expect(empty.height).toBeGreaterThan(0);
  });
});

describe("layoutGame", () => {
  it("lays out one card the same way the week does", () => {
    const one = layoutGame("Dynasty Warriors", 3, week.games[0]!);

    expect(one.cards).toHaveLength(1);
    expect(one.cards[0]).toEqual(layoutWeek(week).cards[0]);
  });
});

describe("pctPairText", () => {
  it("rounds to whole points that add up to 100", () => {
    expect(pctPairText(0.634)).toEqual(["63%", "37%"]);
    expect(pctPairText(0.635)).toEqual(["64%", "36%"]);
    expect(pctPairText(1)).toEqual(["100%", "0%"]);
    expect(pctPairText(0)).toEqual(["0%", "100%"]);
  });
});

describe("fileNameFor", () => {
  it("names the file after the site and the week", () => {
    expect(fileNameFor(layoutWeek(week))).toBe("onlydrafts-week-3.png");
  });

  it("leaves the commas of a subtitle out", () => {
    expect(fileNameFor({ ...layoutWeek(week), subtitle: "the bracket, what if 2 picks, week 9" }))
      .toBe("onlydrafts-the-bracket-what-if-2-picks-week-9.png");
  });
});

describe("subtitleFor", () => {
  it("names a what-if between what the picture shows and the week", () => {
    expect(subtitleFor("the bracket", 9)).toBe("the bracket, week 9");
    expect(subtitleFor("the bracket", 9, "1 trade")).toBe("the bracket, what if 1 trade, week 9");
  });
});

describe("wrapWords", () => {
  it("breaks a line at its spaces, never past the count", () => {
    const lines = wrapWords("Out in every season: TurboTommy, VABeachWarriors7, Kaifeng.", 24);

    expect(lines).toEqual(["Out in every season:", "TurboTommy,", "VABeachWarriors7,", "Kaifeng."]);
    expect(lines.every((l) => l.length <= 24)).toBe(true);
  });

  it("keeps a short line whole and says nothing for nothing", () => {
    expect(wrapWords("a game", 24)).toEqual(["a game"]);
    expect(wrapWords("  ", 24)).toEqual([]);
  });
});
