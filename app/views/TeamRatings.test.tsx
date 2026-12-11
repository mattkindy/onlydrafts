import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Player } from "../lib/scoring.ts";
import { readSlate, type SlateMix } from "../lib/slate.ts";
import type { ClubRating, TeamRatingsFile } from "../lib/teamRatings.ts";
import { PlayerSheet } from "./PlayerSheet.tsx";
import { WeekRanks } from "./WeekRanks.tsx";

const club = (off: number, def: number, over: Partial<ClubRating["def"]> = {}): ClubRating => ({
  off: { pass: off, run: off },
  def: { pass: def, run: def, WR: def, TE: def, RB: def, ...over },
});

/** each test its own season, since the file is read once a season */
let season = 2050;

const ratings = (): TeamRatingsFile => ({
  season,
  week: 14,
  teams: {
    NE: club(-0.05, -0.1),
    DET: club(0.12, 0.02, { TE: -0.2 }),
    MIA: club(0.01, 0.08),
    NYJ: club(-0.1, 0.0),
  },
});

const slate = (mix?: SlateMix) => readSlate({
  season,
  week: 14,
  perCatch: 0.5,
  ...(mix ? { mix } : {}),
  players: [{
    name: "Ace", position: "WR", team: "DET", opponent: "@ NE",
    ours: 14, sleeper: 15, espn: 16, average: 15.3, floor: 6, ceiling: 26, q1: 10, q3: 20,
    catches: 5,
  }, {
    name: "Deuce", position: "TE", team: "MIA", opponent: "v NYJ",
    ours: 8, sleeper: 9, average: 8.8, floor: 2, ceiling: 17, q1: 5, q3: 12, catches: 4,
  }],
});

const ACE: Player = {
  name: "Ace",
  key: "ace",
  position: "WR",
  team: "DET",
  projected: { recYds: 70, receptions: 5 },
  sim: { games: 17 } as Player["sim"],
  weeks: [13, 14, 15].map((w) => ({ w, opp: "@ NE", of: 1 })),
};

const pause = () => act(() => new Promise<void>((done) => setTimeout(done, 20)));

/**
 * Waits until the page has asked for the ratings and had its answer
 * drawn. A set wait is too short when the whole suite is running.
 */
async function settle() {
  const asked = () => vi.mocked(fetch).mock.calls
    .some(([url]) => String(url).includes(`teams-${season}`));

  for (let tries = 0; tries < 100 && !asked(); tries += 1) {
    await pause();
  }

  await pause();
  await pause();
}

/** the page with the team ratings on the server, or with none there */
function serving(file: TeamRatingsFile | null) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    (file && String(url).includes(`teams-${season}`)
      ? { ok: true, json: async () => file }
      : { ok: false, json: async () => ({}) })));
}

async function cardOf(file: TeamRatingsFile | null) {
  serving(file);

  const at = document.createElement("div");
  const row = slate().rows[0]!;

  render(
    <PlayerSheet
      p={ACE} plus={[]} minus={[]} teams={12} season={season}
      thisWeek={{ week: 14, row }} onClose={() => {}}
    />,
    at,
  );
  await settle();

  return at;
}

async function ranksOf(file: TeamRatingsFile | null, mix?: SlateMix) {
  serving(file);

  const at = document.createElement("div");
  const week = slate(mix);

  render(
    <WeekRanks
      slate={week} rows={new Map(week.rows.map((row) => [row.playerId, row]))}
      roster={null} listed={new Map()}
    />,
    at,
  );
  await settle();

  return at;
}

describe("the team ratings on the page", () => {
  beforeEach(() => {
    season += 1;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("puts a player's matchup on his card, the defence he meets and then his own offence", async () => {
    const at = await cardOf(ratings());
    const lines = Array.from(at.querySelectorAll("table.mup tr")).map((tr) => [
      tr.querySelector("th")!.textContent, tr.querySelector("td")!.textContent,
    ]);

    expect(lines).toEqual([
      ["NE against wide receivers", "toughest of 4"],
      ["DET passing", "best of 4"],
    ]);
  });

  it("says under it that the projection does not read these places", async () => {
    const at = await cardOf(ratings());

    expect(at.querySelector("table.mup + .hint")!.textContent)
      .toContain("not added to the projection");
  });

  it("leaves the card as it was where the build wrote no ratings", async () => {
    const at = await cardOf(null);

    expect(at.querySelector("table.mup")).toBe(null);
    expect(at.textContent).not.toContain("this week's matchup");
  });

  it("lists every defence over the week's ranks, folded away", async () => {
    const at = await ranksOf(ratings());
    const fold = at.querySelector<HTMLDetailsElement>("details.dfold")!;

    // the table has every player of the week in it, so a fold after it is never found
    expect(fold.compareDocumentPosition(at.querySelector("table.ranks")!) &
      Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(fold.open).toBe(false);
    expect(Array.from(fold.querySelectorAll("thead th")).map((th) => th.textContent))
      .toEqual(["defence", "vs QB", "vs RB", "vs WR", "vs TE"]);
    expect(Array.from(fold.querySelectorAll("tbody th")).map((th) => th.textContent))
      .toEqual(["DET", "MIA", "NE", "NYJ"]);
    expect(fold.querySelector(".hint")!.textContent).toContain("going into week 14");
  });

  it("puts the toughest first for the position the table is filtered to", async () => {
    const at = await ranksOf(ratings());

    (Array.from(at.querySelectorAll(".chips button"))
      .find((b) => b.textContent === "te") as HTMLButtonElement).click();
    await pause();

    const fold = at.querySelector("details.dfold")!;

    expect(Array.from(fold.querySelectorAll("tbody th")).map((th) => th.textContent))
      .toEqual(["DET", "NE", "NYJ", "MIA"]);
    // DET is the toughest against tight ends and third against everything else
    expect(Array.from(fold.querySelectorAll("tbody tr")[0]!.querySelectorAll("td"))
      .map((td) => [td.textContent, td.className]))
      .toEqual([["3", "n"], ["3", "n"], ["3", "n"], ["1", "n tough"]]);
  });

  it("shows no fold where the build wrote no ratings", async () => {
    const at = await ranksOf(null);

    expect(at.querySelector("details.dfold")).toBe(null);
    expect(at.querySelector("table.ranks")).not.toBe(null);
  });

  it("says over the table how the blend is made, where the week's file says", async () => {
    const at = await ranksOf(null, {
      ours: 0.1, sleeper: 0.45, espn: 0.45, sleeperAlone: 0.8, qbOff: 0.96,
    });
    const folds = Array.from(at.querySelectorAll("details.dfold"));

    expect(folds.map((f) => f.querySelector("summary")!.textContent))
      .toEqual(["how the blend is made"]);
    expect(folds[0]!.querySelector(".hint")!.textContent).toBe(
      "The blend is 10% our number, 45% Sleeper's and 45% ESPN's. " +
        "Where ESPN has no number it is 20% ours and 80% Sleeper's. " +
        "Sleeper's quarterback numbers have run high this season, so 1.0 points come off " +
        "each one before it is mixed. That is why a quarterback's blend can sit below all " +
        "three numbers beside it.");
  });

  it("leaves that out for a week whose file does not say", async () => {
    const at = await ranksOf(null);

    expect(at.textContent).not.toContain("how the blend is made");
  });

  it("shows ESPN's number beside ours and Sleeper's, and a dash where it has none", async () => {
    const at = await ranksOf(null);
    const numbers = Array.from(at.querySelectorAll("table.ranks tbody tr")).map((tr) =>
      Array.from(tr.querySelectorAll("td.n")).map((td) => td.textContent!.trim()));

    expect(Array.from(at.querySelectorAll("table.ranks thead th.n")).map((th) => th.textContent))
      .toEqual(["blend", "ours", "sleeper", "espn"]);
    expect(numbers).toEqual([
      ["15.3", "14.0", "15.0", "16.0"],
      ["8.8", "8.0", "9.0", "-"],
    ]);
  });
});
