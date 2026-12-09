/**
 * A player's card as a picture for the league chat: this week's line,
 * the shape of the week he could have, his chance of reaching a few
 * scores, and what the rest of his season adds up to.
 *
 * The shape comes from the same arithmetic the card draws its bars with,
 * so the bars in the chat are the bars on the screen. As with the other
 * share pictures, the words and every position are worked out here
 * without a canvas, so a test can read them.
 */

import {
  atLeast, chanceSays, edgeSays, expectedOf, gamesOf, spanSays, weekShapeOf,
  type BinKind, type WeekAhead, type WeekRow,
} from "./outlook.ts";
import {
  FONT, fitted, FOOT, HEAD, PAD, paintLabel, roundRect, SHADES, sharePicture, SITE,
  WIDTH, type Picture,
} from "./shareImage.ts";

const LEFT = PAD + 24;
const RIGHT = WIDTH - PAD - 24;
const LABEL = 40;
const TILES = 132;
const SAY = 46;
const NOTE = 32;
const KEY = 44;
/** the bars' height, and the room under them for the scale */
const CHART = 230;
const AXIS = 40;
/** the bar for the week he sits, apart from the rest at the left */
const SITS_W = 70;
const GAP = 30;

export interface TileText {
  label: string;
  value: string;
  note: string;
}

export type PlayerItem =
  | { kind: "label"; y: number; text: string }
  | { kind: "tiles"; y: number; tiles: TileText[] }
  | { kind: "say"; y: number; text: string }
  /** a quieter line saying what the figures above it are */
  | { kind: "note"; y: number; text: string }
  /** the week as bars, every position across the picture worked out */
  | {
    kind: "shape"; y: number;
    bars: { x: number; w: number; tall: number; kind: BinKind }[];
    /** the week he does not play, where that is worth a bar */
    sits: { x: number; w: number; tall: number } | null;
    /** his line, and what he scored where the week is played */
    ticks: { x: number; kind: "proj" | "got" }[];
    scale: { x: number; text: string; align: CanvasTextAlign }[];
  }
  | { kind: "key"; y: number; keys: { kind: "range" | "usual" | "proj" | "got"; text: string }[] };

export interface PlayerPicture extends Picture {
  items: PlayerItem[];
}

export interface PlayerInput {
  name: string;
  position: string;
  team: string | null | undefined;
  /** the league, whose scoring every figure is in */
  league?: string | undefined;
  /** the slate's week, and his row in it; a week with no row is his bye */
  thisWeek?: { week: number; row: WeekRow | undefined } | undefined;
  /** his projected points a game */
  ppg?: number | undefined;
  /** the weeks still to come, where the season is under way */
  ahead?: WeekAhead[] | undefined;
  rank?: { rank: number; of: number } | null | undefined;
  playoffFrom?: number | undefined;
}

/** the week's line as the card's first tile says it */
function weekTile(row: WeekRow): TileText {
  const label = `wk ${row.week.w} ${row.week.opp}`;

  return row.got !== null
    ? { label, value: row.got.toFixed(1), note: `scored · proj ${row.band.pts.toFixed(1)}` }
    : {
      label,
      value: row.band.pts.toFixed(1),
      note: `proj · 80% range ${row.band.low.toFixed(0)}–${row.band.high.toFixed(0)}`,
    };
}

/** the weeks to come added up, as the card's rest of the season says them */
function aheadTiles(input: PlayerInput, weeks: WeekAhead[]): TileText[] {
  const total = expectedOf(weeks);
  const games = gamesOf(weeks);
  const playoffs = input.playoffFrom !== undefined
    ? weeks.filter((w) => w.w >= input.playoffFrom!)
    : [];
  const apart = playoffs.length > 0 && playoffs.length < weeks.length;

  return [
    { label: spanSays(weeks), value: String(Math.round(total)), note: `${(total / games).toFixed(1)} per game` },
    ...(apart
      ? [{ label: "playoffs", value: String(Math.round(expectedOf(playoffs))), note: spanSays(playoffs) }]
      : []),
    ...(input.rank
      ? [{
        label: "rank", value: `${input.position}${input.rank.rank}`,
        note: `of ${input.rank.of} at ${input.position}`,
      }]
      : []),
  ];
}

/**
 * The card, top to bottom: this week's line and his average, the week as
 * bars with a line under them saying the middle half, his chance of each
 * of his position's marks, then the rest of his season in points, with
 * the playoffs apart where they are part of it, and where that ranks.
 */
export function layoutPlayer(input: PlayerInput): PlayerPicture {
  const items: PlayerItem[] = [];
  let y = HEAD;
  const now = input.thisWeek?.row;
  const say = (text: string) => {
    items.push({ kind: "say", y, text });
    y += SAY;
  };

  items.push({
    kind: "tiles", y,
    tiles: [
      ...(input.thisWeek && !now ? [{ label: `wk ${input.thisWeek.week}`, value: "bye", note: "no game" }] : []),
      ...(now ? [weekTile(now)] : []),
      ...(input.ppg !== undefined ? [{ label: "per game", value: input.ppg.toFixed(1), note: "projected" }] : []),
    ],
  });
  y += TILES + GAP;

  if (input.thisWeek && !now) {
    say(`No game in week ${input.thisWeek.week}: his bye.`);
  }

  const shape = now ? weekShapeOf(now, input.position) : null;

  if (now && !shape) {
    say("Not expected to play this week.");
  }

  if (now && shape) {
    items.push({ kind: "label", y, text: "how his week could go" });
    y += LABEL;

    const left = LEFT + (shape.showSits ? SITS_W + 20 : 0);
    const plot = RIGHT - left;
    const x = (v: number) => left + (Math.max(0, Math.min(shape.top, v)) / shape.top) * plot;
    const width = plot / shape.bins.length;
    const tallest = Math.max(...shape.bins.map((b) => b.share), shape.showSits ? shape.sits : 0) || 1;

    items.push({
      kind: "shape",
      y,
      bars: shape.bins.map((b) => ({
        x: x(b.from) + 3, w: Math.max(2, width - 6), tall: b.share / tallest, kind: b.kind,
      })),
      sits: shape.showSits ? { x: LEFT, w: SITS_W, tall: shape.sits / tallest } : null,
      ticks: [
        { x: x(now.band.pts), kind: "proj" },
        ...(now.got !== null ? [{ x: x(now.got), kind: "got" as const }] : []),
      ],
      scale: [
        ...(shape.showSits ? [{ x: LEFT + SITS_W / 2, text: "out", align: "center" as const }] : []),
        { x: left, text: "0", align: "left" },
        { x: x(shape.top / 2), text: edgeSays(shape.top / 2), align: "center" },
        { x: RIGHT, text: `${edgeSays(shape.top)}+ pts`, align: "right" },
      ],
    });
    y += CHART + AXIS;

    items.push({
      kind: "key", y,
      keys: [
        { kind: "range", text: "80% range" },
        { kind: "usual", text: "50% range" },
        { kind: "proj", text: "proj" },
        ...(now.got !== null ? [{ kind: "got" as const, text: "scored" }] : []),
      ],
    });
    y += KEY;

    say(now.got !== null
      ? `He scored ${now.got.toFixed(1)}. He scores that or more in ` +
        `${chanceSays(atLeast(shape.band, shape.chance, now.got))} of simulations.`
      : `Scores between ${Math.round(shape.q1)} and ${Math.round(shape.q3)} in 50% of simulations` +
        (shape.showSits ? `, and does not play in ${chanceSays(shape.sits)}.` : "."));
    y += 10;

    items.push({ kind: "label", y, text: "his chance of scoring at least" });
    y += LABEL;
    items.push({
      kind: "tiles", y,
      tiles: shape.marks.map((m) => ({ label: `${m.at} pts`, value: chanceSays(m.chance), note: "" })),
    });
    y += TILES - 26 + GAP;
  }

  const ahead = input.ahead;

  if (ahead) {
    items.push({ kind: "label", y, text: "rest of the season" });
    y += LABEL;

    if (!ahead.length) {
      say("No games left this season.");
    } else if (gamesOf(ahead) < 0.05) {
      say("Not expected to play again this season.");
    } else {
      items.push({ kind: "tiles", y, tiles: aheadTiles(input, ahead) });
      y += TILES + 14;
      items.push({
        kind: "note", y,
        text: "The points he is projected to add, his chance of playing each week counted.",
      });
      y += NOTE;
    }
  }

  const week = input.thisWeek?.week ?? ahead?.[0]?.w;

  return {
    width: WIDTH,
    height: y + FOOT + PAD - 10,
    title: input.name,
    subtitle: `${input.position} · ${input.team ?? "no team"}` + (week !== undefined ? ` · week ${week}` : ""),
    footer: SITE + (input.league ? ` · points in ${input.league}'s scoring` : ""),
    items,
  };
}

/** every word the picture shows, in reading order, for tests */
export function playerText(layout: PlayerPicture): string[] {
  const words = [layout.title, layout.subtitle];

  for (const item of layout.items) {
    if (item.kind === "label" || item.kind === "say" || item.kind === "note") {
      words.push(item.text);
    } else if (item.kind === "tiles") {
      words.push(...item.tiles.flatMap((t) => [t.label, t.value, t.note].filter(Boolean)));
    } else if (item.kind === "shape") {
      words.push(...item.scale.map((s) => s.text));
    } else {
      words.push(...item.keys.map((k) => k.text));
    }
  }

  words.push(layout.footer);

  return words;
}

/** a share of the way from one colour to another, as the stylesheet's color-mix does */
function mix(a: string, b: string, share: number): string {
  const at = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);

  return "#" + [0, 1, 2]
    .map((i) => Math.round(at(a, i) * share + at(b, i) * (1 - share)).toString(16).padStart(2, "0"))
    .join("");
}

/** the bars' colours, the card's own: the middle half green, the 80% range a paler green */
const BAR: Record<BinKind | "sits", string> = {
  in50: SHADES.go,
  in80: mix(SHADES.go, SHADES.chip, 0.38),
  rest: mix(SHADES.go, SHADES.chip, 0.16),
  sits: mix(SHADES.muted, SHADES.panel, 0.45),
};

/** a bar with a rounded top and a square foot on the baseline */
function bar(ctx: CanvasRenderingContext2D, x: number, w: number, h: number, base: number) {
  const r = Math.min(8, w / 2, h);

  ctx.beginPath();
  ctx.moveTo(x, base);
  ctx.lineTo(x, base - h + r);
  ctx.quadraticCurveTo(x, base - h, x + r, base - h);
  ctx.lineTo(x + w - r, base - h);
  ctx.quadraticCurveTo(x + w, base - h, x + w, base - h + r);
  ctx.lineTo(x + w, base);
  ctx.closePath();
  ctx.fill();
}

function paintTiles(ctx: CanvasRenderingContext2D, item: Extract<PlayerItem, { kind: "tiles" }>) {
  const across = Math.max(3, item.tiles.length);
  const w = (RIGHT - LEFT) / across;

  item.tiles.forEach((tile, i) => {
    const x = LEFT + i * w;

    paintLabel(ctx, fittedLabel(ctx, tile.label, w - 16), x, item.y + 22);
    ctx.textAlign = "left";
    ctx.fillStyle = SHADES.ink;
    ctx.font = "800 52px " + FONT;
    ctx.fillText(tile.value, x, item.y + 80);

    if (tile.note) {
      ctx.fillStyle = SHADES.muted;
      ctx.font = "600 22px " + FONT;
      ctx.fillText(fitted(ctx, tile.note, w - 16), x, item.y + 114);
    }
  });
}

/** a tile's label shortened to its column, in the capitals it is drawn in */
function fittedLabel(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  ctx.font = "700 20px " + FONT;

  return fitted(ctx, text.toUpperCase(), width);
}

export function paintPlayer(ctx: CanvasRenderingContext2D, layout: PlayerPicture) {
  for (const item of layout.items) {
    if (item.kind === "label") {
      paintLabel(ctx, item.text, LEFT, item.y + 24);
    } else if (item.kind === "tiles") {
      paintTiles(ctx, item);
    } else if (item.kind === "say") {
      ctx.textAlign = "left";
      ctx.fillStyle = SHADES.ink;
      ctx.font = "600 26px " + FONT;
      ctx.fillText(fitted(ctx, item.text, RIGHT - LEFT), LEFT, item.y + 30);
    } else if (item.kind === "note") {
      ctx.textAlign = "left";
      ctx.fillStyle = SHADES.muted;
      ctx.font = "500 22px " + FONT;
      ctx.fillText(fitted(ctx, item.text, RIGHT - LEFT), LEFT, item.y + 22);
    } else if (item.kind === "shape") {
      const base = item.y + CHART;

      ctx.strokeStyle = SHADES.edge;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(item.sits ? LEFT : item.bars[0]!.x - 3, base);
      ctx.lineTo(RIGHT, base);
      ctx.stroke();

      if (item.sits) {
        ctx.fillStyle = BAR.sits;
        bar(ctx, item.sits.x, item.sits.w, Math.max(2, item.sits.tall * (CHART - 10)), base);
      }

      for (const b of item.bars) {
        ctx.fillStyle = BAR[b.kind];
        bar(ctx, b.x, b.w, Math.max(2, b.tall * (CHART - 10)), base);
      }

      for (const tick of item.ticks) {
        ctx.fillStyle = tick.kind === "proj" ? SHADES.mark : SHADES.ink;
        ctx.strokeStyle = SHADES.bg;
        ctx.lineWidth = 3;
        roundRect(ctx, tick.x - 3, item.y, 6, CHART, 3);
        ctx.stroke();
        ctx.fill();
      }

      ctx.fillStyle = SHADES.faint;
      ctx.font = "600 22px " + FONT;

      for (const s of item.scale) {
        ctx.textAlign = s.align;
        ctx.fillText(s.text, s.x, base + 30);
      }
    } else {
      let x = LEFT;

      ctx.font = "600 22px " + FONT;
      ctx.textAlign = "left";

      for (const key of item.keys) {
        if (key.kind === "range" || key.kind === "usual") {
          ctx.fillStyle = key.kind === "range" ? BAR.in80 : BAR.in50;
          roundRect(ctx, x, item.y + 8, 28, key.kind === "usual" ? 14 : 20, 4);
          ctx.fill();
          x += 38;
        } else {
          ctx.fillStyle = key.kind === "proj" ? SHADES.mark : SHADES.ink;
          roundRect(ctx, x, item.y + 4, 6, 26, 3);
          ctx.fill();
          x += 16;
        }

        ctx.fillStyle = SHADES.muted;
        ctx.fillText(key.text, x, item.y + 26);
        x += ctx.measureText(key.text).width + 32;
      }
    }
  }
}

export const sharePlayer = (layout: PlayerPicture) => sharePicture(layout, paintPlayer);
