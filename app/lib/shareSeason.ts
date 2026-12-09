/**
 * The season pane's week by week charts as a picture for the league
 * chat: every team's all-play record, recent scoring and playoff chance,
 * the teams followed on the page in their colours over the rest in grey,
 * each named at the end of its line, and the week read out under each
 * chart as the page reads it.
 *
 * Everything comes from the lines the page has already drawn, so sharing
 * plays no season out again and the picture is ready at once. Where each
 * line, mark and word goes is worked out here without a canvas, so a test
 * can read it; painting is the only part that needs one.
 */

import { readingSays, spreadLabels, type Followed, type Readout } from "./following.ts";
import type { ByWeek } from "./seasonOverTime.ts";
import {
  FONT, fitted, FOOT, HEAD, PAD, paintLabel, SHADES, sharePicture, SITE, WIDTH, wrapWords,
  type Picture,
} from "./shareImage.ts";

/**
 * The dark theme's --series colours from style.css, the first team
 * followed first, written out for the reason the rest of the picture's
 * colours are: it should look the same to everyone it is sent to.
 */
export const SERIES = ["#28B867", "#4697E4", "#CD5E11", "#C952A8"] as const;

const LEFT = PAD + 24;
const RIGHT = WIDTH - PAD - 24;
/** the plot's edges: the side's marks to the left of it, the names to the right */
const PLOT_L = LEFT + 76;
const PLOT_R = WIDTH - PAD - 196;
const PLOT_H = 270;
const LABEL = 40;
const HINT = 30;
const HINT_FITS = 80;
/** the word over the side's marks, with room under it for the top mark */
const CAP = 50;
/** the marks along the bottom and the word under them, with a gap before the read-out */
const AXIS = 98;
const SAY = 40;
/** how many characters a line of the read-out holds, set well under what fits */
const SAY_FITS = 64;
const GAP = 44;
/** a name at the end of a line: the room it takes up and down, and its gap from the line */
const NAME = 28;
const NAME_GAP = 18;

/** one chart as the page draws it, its figures still figures */
export interface SeasonChartInput {
  title: string;
  /** the sentence under the title saying what the chart shows */
  hint: string;
  /** what the side and the bottom measure, in a word or two */
  up: string;
  across: string;
  /** each column's mark along the bottom, empty where the page leaves one out */
  ticks: string[];
  lines: ByWeek;
  lo: number;
  hi: number;
  /** the marks up the side: where each goes, and what it says */
  marks: { at: number; text: string }[];
  /** the column read out */
  at: number;
  readout: Readout;
}

export interface SeasonShareInput {
  league: string;
  /** the last week played */
  week: number;
  followed: Followed;
  charts: SeasonChartInput[];
}

export interface Pt {
  x: number;
  y: number;
}

/** a run of words in one weight, after a dot in a team's colour where it names one */
export interface SayPart {
  text: string;
  weight: "bold" | "plain" | "quiet";
  dot: number | null;
}

export interface ChartPicture {
  /** the top of the chart's heading */
  y: number;
  title: string;
  hints: { y: number; text: string }[];
  cap: { y: number; text: string };
  box: { left: number; right: number; top: number; bottom: number };
  grid: { y: number; text: string }[];
  ticks: { x: number; text: string; on: boolean }[];
  across: { y: number; text: string };
  /** where the week read out is, across */
  cross: number;
  /** a grey line for each team not followed, broken where it had no figure */
  field: (Pt | null)[][];
  /** the teams followed, the last colour first, so the first is drawn on top */
  followed: { slot: number; line: (Pt | null)[]; end: Pt | null; at: Pt | null }[];
  /** each followed team's name, by the end of its line and clear of the others */
  names: { slot: number; text: string; x: number; y: number; from: Pt }[];
  says: { y: number; parts: SayPart[] }[];
}

export interface SeasonPicture extends Picture {
  charts: ChartPicture[];
}

/**
 * A read-out cut into lines at the gaps between its teams, never inside
 * one, so a team's name, figure and place stay together. Characters
 * stand in for width here, as they do for every picture's notes.
 */
function sayLines(readout: Readout): SayPart[][] {
  const units: SayPart[][] = readout.readings.map((reading, i) => {
    const said = readingSays(readout, i);

    return [
      { text: said.name + " ", weight: "plain", dot: reading.slot },
      { text: said.value, weight: "bold", dot: null },
      { text: said.rest + " ", weight: "quiet", dot: null },
    ];
  });

  if (!units.length) {
    units.push([{ text: "no team followed", weight: "quiet", dot: null }]);
  }

  if (readout.more) {
    units.push([{ text: readout.more.replace(/^ · /, "· "), weight: "quiet", dot: null }]);
  }

  const lines: SayPart[][] = [[{ text: readout.week + " ", weight: "bold", dot: null }]];
  const length = (parts: SayPart[]) => parts.reduce((n, p) => n + p.text.length + (p.dot === null ? 0 : 2), 0);

  for (const unit of units) {
    const line = lines[lines.length - 1]!;

    if (line.length > 1 && length(line) + length(unit) > SAY_FITS) {
      lines.push(unit);
    } else {
      line.push(...unit);
    }
  }

  return lines;
}

/** one chart, from `top` down */
function layoutChart(chart: SeasonChartInput, followed: Followed, top: number): { picture: ChartPicture; end: number } {
  let y = top + LABEL;
  const hints = wrapWords(chart.hint, HINT_FITS).map((text) => {
    const line = { y, text };

    y += HINT;

    return line;
  });

  y += 8;

  const cap = { y, text: chart.up };

  y += CAP;

  const box = { left: PLOT_L, right: PLOT_R, top: y, bottom: y + PLOT_H };
  const n = chart.ticks.length;
  const step = (PLOT_R - PLOT_L) / Math.max(1, n - 1);
  const xOf = (i: number) => PLOT_L + i * step;
  const yOf = (v: number) => box.top + (1 - (v - chart.lo) / (chart.hi - chart.lo)) * PLOT_H;
  const lineOf = (values: (number | null)[]) =>
    values.map((v, i) => (v === null ? null : { x: xOf(i), y: yOf(v) }));
  const lastOf = (line: (Pt | null)[]) => line.reduce<Pt | null>((end, p) => p ?? end, null);
  const shown = followed.flatMap((owner, slot) => (owner !== null && chart.lines.has(owner) ? [{ owner, slot }] : []));
  const lines = shown.map(({ owner, slot }) => {
    const line = lineOf(chart.lines.get(owner)!);

    return { owner, slot, line, end: lastOf(line), at: line[chart.at] ?? null };
  });
  const ends = lines.filter((l): l is typeof l & { end: Pt } => l.end !== null);
  const placed = spreadLabels(ends.map((l) => l.end.y), NAME, box.top + NAME / 2 - 6, box.bottom);

  y = box.bottom + AXIS;

  const says = sayLines(chart.readout).map((parts) => {
    const line = { y, parts };

    y += SAY;

    return line;
  });

  return {
    picture: {
      y: top,
      title: chart.title,
      hints,
      cap,
      box,
      grid: chart.marks.map((m) => ({ y: yOf(m.at), text: m.text })),
      ticks: chart.ticks.flatMap((text, i) => (text ? [{ x: xOf(i), text, on: i === chart.at }] : [])),
      across: { y: box.bottom + 42, text: chart.across },
      cross: xOf(chart.at),
      field: [...chart.lines]
        .filter(([owner]) => !followed.includes(owner))
        .map(([, values]) => lineOf(values)),
      followed: [...lines].sort((a, b) => b.slot - a.slot)
        .map(({ slot, line, end, at }) => ({ slot, line, end, at })),
      names: ends.map((l, k) => ({
        slot: l.slot, text: l.owner, x: l.end.x + NAME_GAP, y: placed[k]!, from: l.end,
      })),
      says,
    },
    end: y,
  };
}

/**
 * The charts one under another, each with its title and what it shows,
 * its lines, the names at their ends and the week read out under it.
 */
export function layoutSeasonCharts(input: SeasonShareInput): SeasonPicture {
  let y = HEAD;
  const charts = input.charts.map((chart) => {
    const { picture, end } = layoutChart(chart, input.followed, y);

    y = end + GAP;

    return picture;
  });

  return {
    width: WIDTH,
    height: y - GAP + FOOT + PAD - 16,
    title: input.league,
    subtitle: input.week === 1 ? "week 1" : `weeks 1 to ${input.week}`,
    footer: SITE,
    charts,
  };
}

/** every word the picture shows, in reading order, for tests */
export function seasonChartsText(layout: SeasonPicture): string[] {
  return [
    layout.title,
    layout.subtitle,
    ...layout.charts.flatMap((c) => [
      c.title,
      ...c.hints.map((h) => h.text),
      c.cap.text,
      ...c.grid.map((g) => g.text),
      ...c.ticks.map((t) => t.text),
      c.across.text,
      ...c.names.map((n) => n.text),
      ...c.says.map((s) => s.parts.map((p) => p.text).join("").trim()),
    ]),
    layout.footer,
  ];
}

/** a line through its points, lifting the pen where a team had no figure */
function stroke(ctx: CanvasRenderingContext2D, line: (Pt | null)[]) {
  let pen = false;

  ctx.beginPath();

  for (const p of line) {
    if (!p) {
      pen = false;
      continue;
    }

    if (pen) {
      ctx.lineTo(p.x, p.y);
    } else {
      ctx.moveTo(p.x, p.y);
    }

    pen = true;
  }

  ctx.stroke();
}

/** a dot in a team's colour, ringed in the ground so lines crossing it do not cut it */
function dot(ctx: CanvasRenderingContext2D, p: Pt, r: number, colour: string) {
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fillStyle = colour;
  ctx.strokeStyle = SHADES.bg;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fill();
}

function paintChart(ctx: CanvasRenderingContext2D, chart: ChartPicture) {
  const { box } = chart;

  paintLabel(ctx, chart.title, LEFT, chart.y + 24);

  ctx.textAlign = "left";
  ctx.fillStyle = SHADES.muted;
  ctx.font = "500 22px " + FONT;

  for (const hint of chart.hints) {
    ctx.fillText(fitted(ctx, hint.text, RIGHT - LEFT), LEFT, hint.y + 22);
  }

  ctx.fillStyle = SHADES.faint;
  ctx.font = "600 22px " + FONT;
  ctx.fillText(chart.cap.text, LEFT, chart.cap.y + 22);

  ctx.strokeStyle = SHADES.edge;
  ctx.lineWidth = 2;
  ctx.textAlign = "right";

  for (const g of chart.grid) {
    ctx.beginPath();
    ctx.moveTo(box.left, g.y);
    ctx.lineTo(box.right, g.y);
    ctx.stroke();
    ctx.fillText(g.text, box.left - 12, g.y + 8);
  }

  ctx.textAlign = "center";

  for (const t of chart.ticks) {
    ctx.fillStyle = t.on ? SHADES.ink : SHADES.faint;
    ctx.font = (t.on ? "800 " : "600 ") + "22px " + FONT;
    ctx.fillText(t.text, t.x, box.bottom + 32);
  }

  ctx.fillStyle = SHADES.faint;
  ctx.font = "600 22px " + FONT;
  ctx.fillText(chart.across.text, (box.left + box.right) / 2, chart.across.y + 22);

  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = SHADES.faint;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(chart.cross, box.top);
  ctx.lineTo(chart.cross, box.bottom);
  ctx.stroke();

  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 2.5;

  for (const line of chart.field) {
    stroke(ctx, line);
  }

  ctx.globalAlpha = 1;
  ctx.lineWidth = 5;

  for (const team of chart.followed) {
    ctx.strokeStyle = SERIES[team.slot]!;
    stroke(ctx, team.line);
  }

  for (const team of chart.followed) {
    if (team.end && team.end !== team.at) {
      dot(ctx, team.end, 7, SERIES[team.slot]!);
    }

    if (team.at) {
      dot(ctx, team.at, 10, SERIES[team.slot]!);
    }
  }

  ctx.font = "700 24px " + FONT;
  ctx.textAlign = "left";

  for (const name of chart.names) {
    // a name moved off its line's end is tied back to it
    if (Math.abs(name.y - name.from.y) > 4) {
      ctx.strokeStyle = SERIES[name.slot]!;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(name.from.x + 10, name.from.y);
      ctx.lineTo(name.x - 4, name.y);
      ctx.stroke();
    }

    const text = fitted(ctx, name.text, WIDTH - PAD - name.x);

    ctx.strokeStyle = SHADES.bg;
    ctx.lineWidth = 6;
    ctx.strokeText(text, name.x, name.y + 8);
    ctx.fillStyle = SHADES.ink;
    ctx.fillText(text, name.x, name.y + 8);
  }

  for (const line of chart.says) {
    let x = LEFT;

    for (const part of line.parts) {
      if (part.dot !== null) {
        ctx.beginPath();
        ctx.arc(x + 8, line.y + 19, 8, 0, Math.PI * 2);
        ctx.fillStyle = SERIES[part.dot]!;
        ctx.fill();
        x += 24;
      }

      ctx.font = (part.weight === "bold" ? "800 " : part.weight === "plain" ? "600 " : "500 ") + "26px " + FONT;
      ctx.fillStyle = part.weight === "quiet" ? SHADES.muted : SHADES.ink;

      const text = fitted(ctx, part.text, Math.max(40, RIGHT - x));

      ctx.fillText(text, x, line.y + 28);
      x += ctx.measureText(text).width;
    }
  }
}

export function paintSeasonCharts(ctx: CanvasRenderingContext2D, layout: SeasonPicture) {
  for (const chart of layout.charts) {
    paintChart(ctx, chart);
  }
}

export const shareSeasonCharts = (layout: SeasonPicture) =>
  sharePicture(layout, paintSeasonCharts);
