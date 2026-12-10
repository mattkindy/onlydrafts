/**
 * Your chance to win the week going into each group of games, then how it
 * ended or where it stands now. One line, a dot per kickoff window, tap a
 * dot to read it.
 */

import { useState } from "preact/hooks";

import type { PathPoint } from "../lib/winPath.ts";
import { CHART_MOST, useDrawnFrame } from "./drawnFrame.ts";
import { pct } from "./Advice.tsx";

const FRAME = { w: 320, h: 120 };
const LEFT = 34;
const RIGHT = 14;
const TOP = 8;
const BOTTOM = 18;

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** how one point reads: "After the early games: 28% to win (61% before the early games)." */
export function pointSays(points: PathPoint[], k: number): string {
  const p = points[k]!;
  const before = points[k - 1];

  if (p.label === "final") {
    const result = p.odds === 1 ? "you won" : p.odds === 0 ? "you lost" : "a tie";

    return `Final: ${result}.` + (before && p.by ? ` You had ${pct(before.odds)} before ${p.by}.` : "");
  }

  return `${capital(p.label)}: ${pct(p.odds)} to win` +
    (before && p.by ? ` (${pct(before.odds)} before ${p.by}).` : ".");
}

/** the window that moved the chance most, where there are two or more to choose from */
export function biggestSwing(points: PathPoint[]): string | null {
  let at = -1;
  let most = 0;

  points.forEach((p, k) => {
    const move = k > 0 ? Math.abs(p.odds - points[k - 1]!.odds) : 0;

    if (move > most) {
      most = move;
      at = k;
    }
  });

  if (points.length < 3 || at < 1 || most < 0.05) {
    return null;
  }

  const p = points[at]!;

  return `Biggest swing: ${p.by}, ${pct(points[at - 1]!.odds)} → ${pct(p.odds)}.`;
}

export function WinPath({ points }: { points: PathPoint[] }) {
  const [pick, setPick] = useState<number | null>(null);
  const { ref: drawn, w: W, h: H, style } = useDrawnFrame(FRAME, CHART_MOST);

  if (points.length < 2) {
    return null;
  }

  const shown = pick !== null && pick < points.length ? pick : points.length - 1;
  const gap = (W - LEFT - RIGHT) / (points.length - 1);
  const base = H - BOTTOM;
  const x = (k: number) => LEFT + k * gap;
  const y = (odds: number) => TOP + (1 - odds) * (base - TOP);
  const says = pointSays(points, shown);
  const swing = biggestSwing(points);

  return (
    <section class="winpath">
      <h2>win chance through the week</h2>
      <p class="hint">Your chance to win going into each group of games.</p>
      <svg
        ref={drawn} class="spath wpath" viewBox={`0 0 ${W} ${H}`} style={style} role="img"
        aria-label={`Your chance to win through the week. ${points.map((_, k) => pointSays(points, k)).join(" ")}`}
      >
        {[0, 0.5, 1].map((odds) => (
          <g key={odds}>
            <line class={odds === 0.5 ? "sgrid even" : "sgrid"} x1={LEFT} x2={W - RIGHT} y1={y(odds)} y2={y(odds)} />
            <text class="wlab" x={LEFT - 4} y={y(odds) + 3.5} text-anchor="end">{pct(odds)}</text>
          </g>
        ))}
        {pick !== null && (
          <rect class="spick" x={x(shown) - gap / 2} y={TOP - 4} width={gap} height={base - TOP + 8} rx={3} />
        )}
        <path class="sgot" d={"M" + points.map((p, k) => `${x(k).toFixed(1)},${y(p.odds).toFixed(1)}`).join("L")} />
        {points.map((p, k) => (
          <circle key={k} class={"sdot" + (k === shown ? " on" : "")}
            cx={x(k)} cy={y(p.odds)} r={k === shown ? 4.5 : 3} />
        ))}
        {points.map((p, k) => (
          <text key={"x" + k} class={"wlab" + (k === shown ? " son" : "")}
            x={x(k)} y={H - 3} text-anchor={k === 0 ? "start" : k === points.length - 1 ? "end" : "middle"}
            dx={k === 0 ? -6 : k === points.length - 1 ? 6 : 0}>{p.short}</text>
        ))}
        {points.map((p, k) => (
          <rect key={"h" + k} class="whit" x={x(k) - gap / 2} y={0} width={gap} height={H}
            onClick={() => setPick((was) => (was === k ? null : k))}>
            <title>{pointSays(points, k)}</title>
          </rect>
        ))}
      </svg>
      <p class="wsays" aria-live="polite">{says}</p>
      {swing && <p class="wsays wswing">{swing}</p>}
    </section>
  );
}
