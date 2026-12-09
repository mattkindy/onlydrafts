import { describe, expect, it } from "vitest";

import { weekShapeOf, type WeekAhead, type WeekRow } from "./outlook.ts";
import { layoutPlayer, playerText, type PlayerInput, type PlayerItem } from "./sharePlayer.ts";

const band = { pts: 18.4, low: 9, q1: 14, q3: 23, high: 29 };

const row = (over: Partial<WeekRow> = {}): WeekRow =>
  ({ week: { w: 13, opp: "@ NYG", of: 1 }, band, got: null, ...over });

const ahead = (w: number, chance = 1): WeekAhead =>
  ({ w, opp: "v SEA", band: { ...band, pts: 19 }, chance });

const INPUT: PlayerInput = {
  name: "Brock Purdy",
  position: "QB",
  team: "SF",
  league: "Test League",
  thisWeek: { week: 13, row: row() },
  ppg: 19.1,
  ahead: [ahead(14), ahead(15), ahead(16), ahead(17)],
  rank: { rank: 3, of: 32 },
  playoffFrom: 15,
};

const of = <K extends PlayerItem["kind"]>(items: PlayerItem[], kind: K) =>
  items.filter((i): i is Extract<PlayerItem, { kind: K }> => i.kind === kind);

describe("the player picture", () => {
  const picture = layoutPlayer(INPUT);
  const said = playerText(picture);
  const shape = weekShapeOf(row(), "QB")!;

  it("heads the picture with the player, his position and team, and the week", () => {
    expect(picture.title).toBe("Brock Purdy");
    expect(picture.subtitle).toBe("QB · SF · week 13");
    expect(picture.footer).toBe("onlydrafts · points in Test League's scoring");
  });

  it("leads with this week's line and his average, each with its label", () => {
    expect(of(picture.items, "tiles")[0]!.tiles).toEqual([
      { label: "wk 13 @ NYG", value: "18.4", note: "proj · 80% range 9–29" },
      { label: "per game", value: "19.1", note: "projected" },
    ]);
  });

  it("says what he scored, against his line, once the week is played", () => {
    const played = layoutPlayer({ ...INPUT, thisWeek: { week: 13, row: row({ got: 29.3 }) } });

    expect(of(played.items, "tiles")[0]!.tiles[0]).toEqual(
      { label: "wk 13 @ NYG", value: "29.3", note: "scored · proj 18.4" });
    expect(of(played.items, "shape")[0]!.ticks.map((t) => t.kind)).toEqual(["proj", "got"]);
    expect(playerText(played)).toContain("scored");
    expect(playerText(played).join(" ")).toMatch(/He scored 29\.3\. He scores that or more in \d+% of simulations\./);
  });

  it("draws a bar for every bar on the card, coloured by the range it falls in", () => {
    const drawn = of(picture.items, "shape")[0]!;

    expect(drawn.bars.map((b) => b.kind)).toEqual(shape.bins.map((b) => b.kind));
    expect(Math.max(...drawn.bars.map((b) => b.tall))).toBe(1);
    expect(drawn.sits).toBeNull();
  });

  it("keeps the bars in order across the picture and inside its edges", () => {
    const { bars, ticks, scale } = of(picture.items, "shape")[0]!;

    bars.slice(1).forEach((b, i) => expect(b.x).toBeGreaterThan(bars[i]!.x + bars[i]!.w));
    expect(bars[0]!.x).toBeGreaterThanOrEqual(64);
    expect(bars.at(-1)!.x + bars.at(-1)!.w).toBeLessThanOrEqual(1016);
    expect(ticks[0]!.x).toBeGreaterThan(bars[0]!.x);
    expect(scale.map((s) => s.text)).toEqual(["0", String(shape.top / 2), `${shape.top}+ pts`]);
  });

  it("gives the week he may sit a bar of its own, and says how often", () => {
    const doubtful = layoutPlayer({
      ...INPUT, thisWeek: { week: 13, row: row({ full: band, chance: 0.75 }) },
    });
    const drawn = of(doubtful.items, "shape")[0]!;

    expect(drawn.sits).not.toBeNull();
    expect(drawn.sits!.x + drawn.sits!.w).toBeLessThan(drawn.bars[0]!.x);
    expect(drawn.scale[0]!.text).toBe("out");
    expect(playerText(doubtful).join(" ")).toContain("does not play in 25%");
  });

  it("says the middle half of his weeks, and keys every mark on the bars", () => {
    expect(said).toContain(`Scores between ${Math.round(shape.q1)} and ${Math.round(shape.q3)} in 50% of simulations.`);
    expect(of(picture.items, "key")[0]!.keys.map((k) => k.text))
      .toEqual(["80% range", "50% range", "proj"]);
  });

  it("gives his chance of each of his position's marks, as the card does", () => {
    const marks = of(picture.items, "tiles")[1]!.tiles;

    expect(said).toContain("his chance of scoring at least");
    expect(marks.map((m) => m.label)).toEqual(["15 pts", "20 pts", "25 pts", "30 pts"]);
    expect(marks.map((m) => m.value))
      .toEqual(shape.marks.map((m) => `${Math.round(m.chance * 100)}%`));
  });

  it("adds up the rest of his season, the playoffs apart, and ranks it", () => {
    expect(of(picture.items, "tiles")[2]!.tiles).toEqual([
      { label: "wk 14–17", value: "76", note: "19.0 per game" },
      { label: "playoffs", value: "57", note: "wk 15–17" },
      { label: "rank", value: "QB3", note: "of 32 at QB" },
    ]);
    expect(said.join(" ")).toContain("his chance of playing each week counted");
  });

  it("says a bye is a bye", () => {
    const bye = layoutPlayer({ ...INPUT, thisWeek: { week: 13, row: undefined } });

    expect(of(bye.items, "tiles")[0]!.tiles[0]).toEqual({ label: "wk 13", value: "bye", note: "no game" });
    expect(playerText(bye)).toContain("No game in week 13: his bye.");
    expect(of(bye.items, "shape")).toEqual([]);
  });

  it("says when he is not expected to play this week or again", () => {
    const out = layoutPlayer({
      ...INPUT,
      thisWeek: { week: 13, row: row({ full: band, chance: 0 }) },
      ahead: [ahead(14, 0)],
    });

    expect(playerText(out)).toContain("Not expected to play this week.");
    expect(playerText(out)).toContain("Not expected to play again this season.");
  });

  it("leaves the rest of the season off before it is under way", () => {
    expect(playerText(layoutPlayer({ ...INPUT, ahead: undefined }))).not.toContain("rest of the season");
  });

  it("goes down the picture without two things in the same place", () => {
    const ys = picture.items.map((i) => i.y);

    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(new Set(ys).size).toBe(ys.length);
    expect(picture.height).toBeGreaterThan(ys.at(-1)! + 60);
  });
});
