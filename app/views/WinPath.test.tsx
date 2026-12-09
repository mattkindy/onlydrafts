import { render } from "preact";
import { afterEach, describe, expect, it } from "vitest";

import type { PathPoint } from "../lib/winPath.ts";
import { biggestSwing, pointSays, WinPath } from "./WinPath.tsx";

const WEEK: PathPoint[] = [
  { label: "before kickoff", short: "start", odds: 0.48, at: 0 },
  { label: "after Thursday night", short: "Thu", odds: 0.75, at: 1, by: "Thursday night" },
  { label: "after the early games", short: "1pm", odds: 0.28, at: 2, by: "the early games" },
  { label: "final", short: "final", odds: 1, at: 3, by: "the late games" },
];

describe("pointSays", () => {
  it("says each point with the chance before the games that moved it", () => {
    expect(pointSays(WEEK, 0)).toBe("Before kickoff: 48% to win.");
    expect(pointSays(WEEK, 2)).toBe("After the early games: 28% to win (75% before the early games).");
    expect(pointSays(WEEK, 3)).toBe("Final: you won. You had 28% before the late games.");
  });
});

describe("biggestSwing", () => {
  it("names the games that moved the chance most", () => {
    expect(biggestSwing(WEEK)).toBe("Biggest swing: the late games, 28% → 100%.");
  });

  it("says nothing of a week that hardly moved", () => {
    expect(biggestSwing([WEEK[0]!, { ...WEEK[1]!, odds: 0.5 }, { ...WEEK[2]!, odds: 0.51 }])).toBe(null);
  });
});

describe("WinPath", () => {
  const root = document.createElement("div");

  afterEach(() => render(null, root));

  it("draws a dot a point and reads the last one until another is tapped", async () => {
    render(<WinPath points={WEEK} />, root);

    expect(root.querySelectorAll("circle.sdot")).toHaveLength(4);
    expect(root.querySelector(".wsays")?.textContent).toBe("Final: you won. You had 28% before the late games.");

    (root.querySelectorAll("rect.whit")[1] as SVGRectElement).dispatchEvent(new Event("click", { bubbles: true }));
    await new Promise((done) => setTimeout(done, 0));

    expect(root.querySelector(".wsays")?.textContent).toBe("After Thursday night: 75% to win (48% before Thursday night).");
  });

  it("draws nothing from one point", () => {
    render(<WinPath points={WEEK.slice(0, 1)} />, root);

    expect(root.innerHTML).toBe("");
  });
});
