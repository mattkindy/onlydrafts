import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Player } from "../lib/scoring.ts";
import { readSlate } from "../lib/slate.ts";
import { PlayerSheet } from "./PlayerSheet.tsx";

const MIX = { ours: 0.1, sleeper: 0.45, espn: 0.45, sleeperAlone: 0.8, qbOff: 1 };

const ROME: Player = {
  name: "Rome", key: "rome", position: "WR", team: "CHI",
  projected: { recYds: 60, receptions: 4 },
  sim: { games: 17 } as Player["sim"],
  weeks: [14, 15].map((w) => ({ w, opp: "@ MIA", of: 1 })),
};

const pause = () => act(() => new Promise<void>((done) => setTimeout(done, 20)));

async function sheetWith(teamTotal: number) {
  const slate = readSlate({
    season: 2026, week: 14, perCatch: 0.5, mix: MIX,
    players: [{
      name: "Rome", position: "WR", team: "CHI", opponent: "@ MIA",
      ours: 10, sleeper: 11.3, espn: 10.9, average: 11, floor: 3, ceiling: 21, q1: 6, q3: 15,
      catches: 4, weatherLift: 0.967,
      weather: { wind: 15, temp: 82, wet: false, snow: false },
      built: {
        average: 6.28, form: 2.18, role: 1.56, matchup: -0.05, home: -0.09, vegas: 0.47, qbOut: 0.01,
      },
      teamTotal,
    }],
  });
  const at = document.createElement("div");

  render(
    <PlayerSheet
      p={ROME} plus={[]} minus={[]} teams={12} season={2026}
      thisWeek={{ week: 14, row: slate.rows[0], mix: MIX }} onClose={() => {}}
    />,
    at,
  );
  await pause();

  return Array.from(at.querySelectorAll("table.osum tbody tr")).map((tr) => [
    tr.querySelector("th")!.textContent, tr.querySelector("td:last-child")!.textContent,
  ]);
}

describe("inside our number", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lists what the model adds up, then the weather, leaving off what rounds to nothing", async () => {
    expect(await sheetWith(29)).toEqual([
      ["average WR", "6.3"],
      ["his scoring", "+2.2"],
      ["his usage", "+1.5"],
      ["WR pts MIA allows", "−0.1"],
      ["away", "−0.1"],
      ["Vegas: CHI to score 29", "+0.5"],
      ["weather, 15 mph wind, 82°F", "−0.3"],
    ]);
  });

  it("prints the points the betting line has his side scoring as a book does", async () => {
    const said = async (n: number) =>
      (await sheetWith(n)).map(([label]) => label).find((l) => l!.startsWith("Vegas"));

    expect(await said(24.5)).toBe("Vegas: CHI to score 24.5");
    expect(await said(16.25)).toBe("Vegas: CHI to score 16.25");
  });
});
