/**
 * The standings pane as a picture for the league chat: each division's
 * table, with the record now, the wins the simulated seasons end on, the
 * chance of the division and of the playoffs, and what each team has
 * clinched.
 *
 * The playoff picture lists the same chances in one table, best first,
 * which is the race; this one is the standings a divisional league
 * posts, grouped and tagged the way the page groups and tags them. The
 * words and positions are worked out here, without a canvas.
 */

import { pct } from "./pctPair.ts";
import {
  FONT, fitted, FOOT, HEAD, PAD, paintLabel, paintMine, roundRect, SHADES,
  sharePicture, SITE, subtitleFor, WIDTH, wrapWords, type Picture,
} from "./shareImage.ts";

/** a team's row, and the gap a heading takes */
const ROW = 64;
const LABEL = 48;
const NOTE = 32;
const GAP = 24;
const NOTE_FITS = 82;
const LEFT = PAD + 24;
const RIGHT = WIDTH - PAD - 24;

/** what a team has settled, in the page's word for it */
export type ClinchTag = "bye" | "div" | "in" | "out";

export interface StandingRow {
  y: number;
  name: string;
  tag: ClinchTag | null;
  cells: string[];
  mine: boolean;
}

export interface StandingsPicture extends Picture {
  /** each division's heading, with its columns' heads at the right */
  groups: { y: number; name: string }[];
  heads: string[];
  /** the right edge of each column after the name */
  cols: number[];
  rows: StandingRow[];
  notes: { y: number; text: string }[];
}

export interface StandingsInput {
  league: string;
  week: number;
  whatIf?: string | undefined;
  /** who gets in, as the page says it */
  rule: string;
  seasons: number;
  /** whether the league plays in divisions, which gives the division column */
  byDivision: boolean;
  groups: {
    name: string;
    teams: {
      name: string;
      /** the record now, this week's finished games in it */
      record: string;
      /** the wins it ends the regular season on, on average */
      wins: number;
      division?: number | undefined;
      playoffs: number;
      tag: ClinchTag | null;
      mine: boolean;
    }[];
  }[];
}

const TAG_SAYS: Record<ClinchTag, string> = {
  bye: "bye = clinched a bye",
  div: "div = clinched the division",
  in: "in = clinched a spot",
  out: "out = can't make the playoffs",
};

/**
 * Each division's table, its teams in the page's order: likeliest to
 * take the division first, then likeliest to get in, then most wins.
 */
export function layoutStandings(input: StandingsInput): StandingsPicture {
  const heads = ["now", "proj W", ...(input.byDivision ? ["div"] : []), "playoffs"];
  const cols = input.byDivision ? [560, 700, 850, RIGHT] : [640, 810, RIGHT];
  const groups: StandingsPicture["groups"] = [];
  const rows: StandingRow[] = [];
  const notes: StandingsPicture["notes"] = [];
  let y = HEAD;

  for (const group of input.groups) {
    groups.push({ y, name: group.name });
    y += LABEL;

    const order = [...group.teams].sort((a, b) =>
      (b.division ?? 0) - (a.division ?? 0) || b.playoffs - a.playoffs || b.wins - a.wins);

    for (const team of order) {
      rows.push({
        y,
        name: team.name,
        tag: team.tag,
        cells: [
          team.record,
          team.wins.toFixed(1),
          ...(input.byDivision ? [pct(team.division ?? 0)] : []),
          pct(team.playoffs),
        ],
        mine: team.mine,
      });
      y += ROW;
    }

    y += GAP;
  }

  const tags = (["bye", "div", "in", "out"] as const)
    .filter((tag) => rows.some((r) => r.tag === tag));
  const said = [
    `${input.rule[0]!.toUpperCase()}${input.rule.slice(1)}. Now: the record today.`,
    "Proj W: the wins a team ends the regular season on, on average.",
    `${input.byDivision ? "Div and playoffs: the chance of winning the division and of" : "Playoffs: the chance of"} ` +
      `making the playoffs, out of ${input.seasons.toLocaleString("en-US")} simulated seasons.`,
    ...(tags.length ? [`Tags: ${tags.map((t) => TAG_SAYS[t]).join(", ")}.`] : []),
  ];

  for (const sentence of said) {
    for (const text of wrapWords(sentence, NOTE_FITS)) {
      notes.push({ y, text });
      y += NOTE;
    }
  }

  return {
    width: WIDTH,
    height: y + FOOT + PAD - 16,
    title: input.league,
    subtitle: subtitleFor("standings", input.week, input.whatIf),
    footer: `${SITE} · ${input.seasons.toLocaleString("en-US")} seasons simulated`,
    groups,
    heads,
    cols,
    rows,
    notes,
  };
}

/** every word the picture shows, in reading order, for tests */
export function standingsText(layout: StandingsPicture): string[] {
  const words = [layout.title, layout.subtitle];
  const marks = [
    ...layout.groups.map((g) => ({ y: g.y, words: [g.name, ...layout.heads] })),
    ...layout.rows.map((r) => ({ y: r.y, words: [r.name, ...(r.tag ? [r.tag] : []), ...r.cells] })),
    ...layout.notes.map((n) => ({ y: n.y, words: [n.text] })),
  ].sort((a, b) => a.y - b.y);

  return [...words, ...marks.flatMap((m) => m.words), layout.footer];
}

export function paintStandings(ctx: CanvasRenderingContext2D, layout: StandingsPicture) {
  for (const group of layout.groups) {
    paintLabel(ctx, group.name, LEFT, group.y + 28);
    layout.heads.forEach((head, i) => paintLabel(ctx, head, layout.cols[i]!, group.y + 28, "right"));
  }

  const nameRoom = layout.cols[0]! - 110 - LEFT;

  for (const row of layout.rows) {
    if (row.mine) {
      paintMine(ctx, layout.width, row.y, ROW - 8);
    }

    const base = row.y + 38;

    ctx.textAlign = "left";
    ctx.fillStyle = SHADES.ink;
    ctx.font = (row.mine ? "800 " : "600 ") + "30px " + FONT;

    const chip = row.tag ? 76 : 0;
    const name = fitted(ctx, row.name, nameRoom - chip);

    ctx.fillText(name, LEFT, base);

    if (row.tag) {
      // the tag as the page draws it, a small pill after the name
      const x = LEFT + ctx.measureText(name).width + 12;

      ctx.font = "700 20px " + FONT;

      const w = ctx.measureText(row.tag).width + 20;

      ctx.fillStyle = row.mine ? SHADES.bg : SHADES.chip;
      roundRect(ctx, x, base - 22, w, 30, 15);
      ctx.fill();
      ctx.fillStyle = row.tag === "out" ? SHADES.no : SHADES.go;
      ctx.fillText(row.tag, x + 10, base - 1);
    }

    ctx.textAlign = "right";
    row.cells.forEach((cell, i) => {
      const last = i === row.cells.length - 1;

      ctx.fillStyle = last ? SHADES.ink : SHADES.muted;
      ctx.font = (last ? "800 " : "600 ") + "28px " + FONT;
      ctx.fillText(cell, layout.cols[i]!, base);
    });
  }

  ctx.textAlign = "left";
  ctx.fillStyle = SHADES.muted;
  ctx.font = "500 22px " + FONT;

  for (const note of layout.notes) {
    ctx.fillText(fitted(ctx, note.text, RIGHT - LEFT), LEFT, note.y + 22);
  }
}

export const shareStandings = (layout: StandingsPicture) =>
  sharePicture(layout, paintStandings);
