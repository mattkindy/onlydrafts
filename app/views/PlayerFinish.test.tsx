import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FinishFile } from "../lib/finishOverTime.ts";
import type { Player } from "../lib/scoring.ts";
import { PlayerSheet } from "./PlayerSheet.tsx";

const ACE: Player = {
  name: "Ace",
  key: "ace",
  position: "WR",
  projected: { recYds: 70, receptions: 5 },
  sim: { games: 17 } as Player["sim"],
  weeks: [1, 2, 3].map((w) => ({ w, opp: "v NE", of: 1, played: { recYds: 60 + 10 * w } })),
};

/** each test its own season, since the file is read once a season */
let season = 2040;

function fileWith(rank: (number | null)[], points: (number | null)[]): FinishFile {
  return {
    season,
    weeks: [1, 2, 3],
    rooms: { standard: { ace: { rank, points } }, half: {}, ppr: { ace: { rank: [1, 1, 1], points: [300, 300, 300] } } },
  };
}

const settle = () => new Promise((done) => setTimeout(done, 0));

async function historyOf(file: FinishFile, pays = {}) {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => file })));

  const at = document.createElement("div");

  render(
    <PlayerSheet p={ACE} plus={[]} minus={[]} teams={12} pays={pays} season={season} onClose={() => {}} />,
    at,
  );
  await settle();
  (Array.from(at.querySelectorAll(".ptabs [role=tab]"))
    .find((b) => b.textContent === "history") as HTMLButtonElement).click();
  await settle();
  await settle();

  return at;
}

describe("the projected finish on a player's card", () => {
  beforeEach(() => {
    season += 1;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("draws his finish before each week, and says the latest and the first", async () => {
    const at = await historyOf(fileWith([20, 14, 9], [120, 140, 160]));

    expect(at.querySelector("svg.fpath")).not.toBe(null);
    expect(at.querySelectorAll("svg.fpath circle.sdot")).toHaveLength(3);
    expect(at.querySelector("svg.fpath + .wsays")!.textContent)
      .toBe("Before week 3: WR9, 160 points projected for the season. Before week 1: WR20.");
  });

  it("reads the room the league's scoring is nearest", async () => {
    const at = await historyOf(fileWith([20, 14, 9], [120, 140, 160]), { rec: 1 });

    expect(at.querySelector("svg.fpath + .wsays")!.textContent).toContain("WR1, 300 points");
  });

  it("says a week's finish when it is tapped", async () => {
    const at = await historyOf(fileWith([20, 14, 9], [120, 140, 160]));

    (at.querySelectorAll("svg.fpath rect.whit")[1] as SVGRectElement)
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await settle();

    expect(at.querySelector("svg.fpath + .wsays")!.textContent)
      .toBe("Before week 2: WR14, 140 points projected for the season. Before week 1: WR20.");
  });

  it("shades the range each week's finish lands in eight seasons in ten", async () => {
    const file = fileWith([20, 14, 9], [120, 140, 160]);

    file.rooms.standard["ace"] = {
      ...file.rooms.standard["ace"]!, best: [8, 7, 6], worst: [40, 28, 14],
    };

    const at = await historyOf(file);

    expect(at.querySelector("svg.fpath path.s80")).not.toBe(null);
    expect(at.querySelector("svg.fpath + .wsays")!.textContent)
      .toBe("Before week 3: WR9 (80% range WR6–WR14), 160 points projected for the season. Before week 1: WR20.");
    expect(at.querySelector("svg.fpath ~ .pkey")!.textContent).toContain("80% range");
    // the worst of the range reaches past his worst finish, so the scale goes down to it
    expect(Array.from(at.querySelectorAll("svg.fpath text.wlab")).map((t) => t.textContent))
      .toContain("WR48");
  });

  it("shades nothing for a file with no ranges", async () => {
    const at = await historyOf(fileWith([20, 14, 9], [120, 140, 160]));

    expect(at.querySelector("svg.fpath path.s80")).toBe(null);
    expect(at.querySelector("svg.fpath ~ .pkey")).toBe(null);
  });

  it("draws nothing with fewer than two weeks to join", async () => {
    const at = await historyOf(fileWith([null, null, 9], [null, null, 160]));

    expect(at.querySelector("svg.fpath")).toBe(null);
  });
});
