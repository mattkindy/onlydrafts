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

async function sheetWith(extra: Record<string, unknown>) {
  // 0.1 × 10 + 0.45 × 11.3 + 0.45 × 10.9 = 10.99 before what is put back
  const slate = readSlate({
    season: 2026, week: 14, perCatch: 0.5, mix: MIX,
    players: [{
      name: "Rome", position: "WR", team: "CHI", opponent: "@ MIA",
      ours: 10, sleeper: 11.3, espn: 10.9, average: 11, floor: 3, ceiling: 21, q1: 6, q3: 15,
      catches: 4,
      ...extra,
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

  return {
    fixes: Array.from(at.querySelectorAll("table.lsum tr.lfix")).map((tr) => [
      tr.querySelector("th")!.textContent, tr.querySelector("td:last-child")!.textContent,
    ]),
    total: at.querySelector("table.lsum tfoot td:last-child")?.textContent,
    hint: Array.from(at.querySelectorAll("p.hint")).map((p) => p.textContent).join(" "),
  };
}

describe("what was put back on the mix", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lists each correction under the mix, signed, adding up to his line", async () => {
    const sheet = await sheetWith({
      average: 9.3, spread: 7, wind: 20, adjust: { spread: 0.06, wind: -1.08, questionable: -0.7 },
    });

    expect(sheet.fixes).toEqual([
      ["favoured by 7", "+0.1"],
      ["wind 20 mph", "−1.1"],
      ["questionable", "−0.7"],
    ]);
    expect(sheet.total).toBe("9.3");
    expect(sheet.hint).toContain("what Sleeper and ESPN have underweighted");
  });

  it("names a roof and the practice report, and leaves off what rounds to nothing", async () => {
    const sheet = await sheetWith({
      average: 10.9, spread: -3.5, wind: 0, adjust: { spread: -0.03, wind: 0.34, practice: -0.42 },
    });

    // the underdog's −0.03 rounds to nothing at a tenth, so it is left off
    expect(sheet.fixes).toEqual([
      ["under a roof", "+0.3"],
      ["limited in practice", "−0.4"],
    ]);
  });

  it("says nothing of it on a row with nothing put back", async () => {
    const sheet = await sheetWith({});

    expect(sheet.fixes).toEqual([]);
    expect(sheet.hint).not.toContain("underweighted");
  });
});
