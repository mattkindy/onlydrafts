/**
 * A week's matchups as one tall PNG, for pasting into the league chat.
 *
 * The picture is drawn by hand on a canvas rather than captured from the
 * page, so what it shows does not depend on how the page happens to be
 * laid out on the phone that made it. The colours are the dark palette
 * written out, because the people it gets sent to have their own themes
 * and a share image should look the same to all of them.
 *
 * Everything except the painting is arithmetic over the matchup data, so
 * the layout and the words can be tested where there is no canvas. The
 * header and the footer are shared with the week in review.
 */

import { wholePair } from "./pctPair.ts";
import { scoredSays } from "./scoring.ts";

/** the dark palette from style.css, written out so a share looks the same to everyone */
export const SHADES = {
  bg: "#10141C",
  panel: "#1A2029",
  edge: "#2A3342",
  ink: "#E8ECF2",
  muted: "#8B95A5",
  faint: "#5B6575",
  go: "#35C06F",
  chip: "#232B38",
  mark: "#F5B841",
  no: "#E5534B",
};

export const FONT =
  'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

export interface ShareSide {
  /** the team's name in the league */
  name: string;
  /** who runs it, when the league says */
  owner?: string | undefined;
  points: number;
  projected: number;
  /** how often this side wins from here, 0 to 1 */
  odds: number;
}

export interface ShareGame {
  sides: [ShareSide, ShareSide];
}

export interface ShareWeek {
  league: string;
  week: number;
  games: ShareGame[];
  /**
   * A week still to come: nobody has scored, so the big figure is the
   * projection and the subtitle says so, where 0.00 against 0.00 read
   * as a final score.
   */
  ahead?: boolean | undefined;
}

/** what the app calls itself, the same word the nav shows */
export const SITE = "onlydrafts";

/** the export is a fixed width, so a phone and a laptop make the same picture */
export const WIDTH = 1080;
/**
 * Pixels drawn per unit of layout: 1620 wide, sharp on a phone held
 * close, with a little over half the pixels of drawing it twice over, so
 * the PNG is quick to make on a phone.
 */
export const SHARE_SCALE = 1.5;
export const PAD = 40;
/** how far down the first thing under the header goes */
export const HEAD = 168;
export const FOOT = 72;
const CARD_GAP = 28;
const CARD_BASE = 300;
const CARD_OWNER = 26;

/** one side of one card, with everything already turned into words */
export interface SideText {
  name: string;
  owner: string | null;
  points: string;
  projected: string;
  odds: string;
  /** the favoured side is the one drawn in green */
  favoured: boolean;
}

export interface CardLayout {
  y: number;
  height: number;
  sides: [SideText, SideText];
  /** how much of the bar the left side fills, 0 to 1 */
  fill: number;
}

/** what every share picture has, whatever it draws in the middle */
export interface Picture {
  width: number;
  height: number;
  title: string;
  subtitle: string;
  footer: string;
}

/** how one kind of picture puts itself on a canvas */
export type Paint<P extends Picture> = (
  ctx: CanvasRenderingContext2D, layout: P,
) => void;

export interface Layout extends Picture {
  cards: CardLayout[];
}

/** both sides of a game as whole percentages that add up to 100 */
export function pctPairText(odds: number): [string, string] {
  return wholePair(odds).map((n) => n + "%") as [string, string];
}

function sideText(
  side: ShareSide, odds: string, favoured: boolean, ahead: boolean,
): SideText {
  return {
    name: side.name,
    owner: side.owner && side.owner !== side.name ? side.owner : null,
    points: scoredSays(ahead ? side.projected : side.points),
    projected: ahead ? "projected" : scoredSays(side.projected) + " proj",
    odds,
    favoured,
  };
}

/**
 * Where every card goes and what it says. A tie leaves neither side
 * green, since marking both would say the same thing as marking neither
 * and reads as a bug.
 */
export function layoutWeek(week: ShareWeek): Layout {
  let y = HEAD;
  const cards = week.games.map((game) => {
    const [home, away] = game.sides;
    const owners = game.sides.some((s) => s.owner && s.owner !== s.name);
    const height = CARD_BASE + (owners ? CARD_OWNER : 0);
    const [homeOdds, awayOdds] = pctPairText(home.odds);
    const card: CardLayout = {
      y,
      height,
      sides: [
        sideText(home, homeOdds, home.odds > away.odds, Boolean(week.ahead)),
        sideText(away, awayOdds, away.odds > home.odds, Boolean(week.ahead)),
      ],
      fill: Math.min(1, Math.max(0, home.odds)),
    };

    y += height + CARD_GAP;

    return card;
  });

  return {
    width: WIDTH,
    height: y - (cards.length ? CARD_GAP : 0) + FOOT,
    title: week.league,
    subtitle: "week " + week.week + (week.ahead ? ", projected" : ""),
    footer: SITE,
    cards,
  };
}

/** one game on its own, so a single card shares the same way a week does */
export function layoutGame(
  league: string, week: number, game: ShareGame, ahead?: boolean,
): Layout {
  return layoutWeek({ league, week, games: [game], ahead });
}

/** every word the picture shows, in reading order, for tests */
export function textOf(layout: Layout): string[] {
  const words = [layout.title, layout.subtitle];

  for (const card of layout.cards) {
    for (const side of card.sides) {
      words.push(side.name);

      if (side.owner) {
        words.push(side.owner);
      }

      words.push(side.points, side.projected, side.odds);
    }
  }

  words.push(layout.footer);

  return words;
}

/**
 * What a picture's subtitle says: what it shows and the week, with a
 * what-if named between them so a picture of one is never taken for the
 * real odds once it is out of the app and in the chat.
 */
export function subtitleFor(what: string, week: number, whatIf?: string): string {
  return whatIf ? `${what}, what if ${whatIf}, week ${week}` : `${what}, week ${week}`;
}

/**
 * A line of words broken at its spaces into lines of at most `fits`
 * characters. Laying out happens where there is no canvas to measure
 * with, so the count stands in for the width; a size's `fits` is set
 * well under what the picture holds, and painting still shortens a line
 * that somehow runs long rather than letting it off the edge.
 */
export function wrapWords(text: string, fits: number): string[] {
  const lines: string[] = [];
  let line = "";

  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > fits) {
      lines.push(line);
      line = word;
    } else {
      line = line ? line + " " + word : word;
    }
  }

  return line ? [...lines, line] : lines;
}

/** a section's heading in small capitals, the way the pictures head their columns */
export function paintLabel(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number,
  align: CanvasTextAlign = "left",
) {
  ctx.fillStyle = SHADES.faint;
  ctx.font = "700 20px " + FONT;
  ctx.textAlign = align;
  ctx.fillText(text.toUpperCase(), x, y);
}

/** the band behind your own team's row, as the playoff picture marks it */
export function paintMine(
  ctx: CanvasRenderingContext2D, width: number, y: number, height: number,
) {
  ctx.fillStyle = SHADES.panel;
  roundRect(ctx, PAD, y, width - PAD * 2, height, 14);
  ctx.fill();
}

/** shortens a name that would run past the space it has */
export function fitted(
  ctx: CanvasRenderingContext2D, text: string, width: number,
): string {
  if (ctx.measureText(text).width <= width) {
    return text;
  }

  let cut = text;

  while (cut.length > 1 && ctx.measureText(cut + "...").width > width) {
    cut = cut.slice(0, -1);
  }

  return cut + "...";
}

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawSide(
  ctx: CanvasRenderingContext2D, side: SideText, at: 0 | 1,
  left: number, right: number, top: number,
) {
  const x = at ? right : left;
  const half = (right - left - 40) / 2;

  ctx.textAlign = at ? "right" : "left";

  ctx.fillStyle = side.favoured ? SHADES.go : SHADES.ink;
  ctx.font = "700 30px " + FONT;
  ctx.fillText(fitted(ctx, side.name, half), x, top + 30);

  let y = top + 30;

  if (side.owner) {
    y += CARD_OWNER;
    ctx.fillStyle = SHADES.faint;
    ctx.font = "500 22px " + FONT;
    ctx.fillText(fitted(ctx, side.owner, half), x, y);
  }

  ctx.fillStyle = SHADES.ink;
  ctx.font = "800 46px " + FONT;
  ctx.fillText(side.points, x, y + 64);

  ctx.fillStyle = SHADES.muted;
  ctx.font = "600 24px " + FONT;
  ctx.fillText(side.projected, x, y + 108);

  ctx.fillStyle = side.favoured ? SHADES.go : SHADES.muted;
  ctx.font = "800 26px " + FONT;
  ctx.fillText(side.odds, x, y + 156);
}

/**
 * The ground, the header, and the footer, which every share picture has,
 * with the middle left to whatever kind of picture this is.
 */
export function drawPicture<P extends Picture>(
  canvas: HTMLCanvasElement, layout: P, paint: Paint<P>, scale = SHARE_SCALE,
) {
  canvas.width = Math.round(layout.width * scale);
  canvas.height = Math.round(layout.height * scale);

  const ctx = canvas.getContext("2d");

  if (!ctx) {
    throw new Error("no 2d canvas to draw the share image on");
  }

  ctx.scale(scale, scale);
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = SHADES.bg;
  ctx.fillRect(0, 0, layout.width, layout.height);

  ctx.textAlign = "left";
  ctx.fillStyle = SHADES.ink;
  ctx.font = "800 44px " + FONT;
  ctx.fillText(fitted(ctx, layout.title, layout.width - PAD * 2), PAD, PAD + 44);

  ctx.fillStyle = SHADES.muted;
  ctx.font = "600 28px " + FONT;
  // a what-if names its picks and trades here, which can run long
  ctx.fillText(fitted(ctx, layout.subtitle, layout.width - PAD * 2), PAD, PAD + 86);

  paint(ctx, layout);

  ctx.textAlign = "left";
  ctx.fillStyle = SHADES.faint;
  ctx.font = "600 24px " + FONT;
  ctx.fillText(layout.footer, PAD, layout.height - PAD + 8);
}

/** the cards of a week, under the header a picture already has */
export function paintWeek(ctx: CanvasRenderingContext2D, layout: Layout) {
  const left = PAD + 28;
  const right = layout.width - PAD - 28;

  for (const card of layout.cards) {
    ctx.fillStyle = SHADES.panel;
    roundRect(ctx, PAD, card.y, layout.width - PAD * 2, card.height, 18);
    ctx.fill();
    ctx.strokeStyle = SHADES.edge;
    ctx.lineWidth = 2;
    ctx.stroke();

    drawSide(ctx, card.sides[0], 0, left, right, card.y + 36);
    drawSide(ctx, card.sides[1], 1, left, right, card.y + 36);

    const bar = card.y + card.height - 48;
    const wide = right - left;

    ctx.fillStyle = SHADES.chip;
    roundRect(ctx, left, bar, wide, 12, 6);
    ctx.fill();
    ctx.fillStyle = SHADES.go;
    roundRect(ctx, left, bar, Math.max(2, wide * card.fill), 12, 6);
    ctx.fill();
  }
}

export function canvasFor<P extends Picture>(
  layout: P, paint: Paint<P>, scale = SHARE_SCALE,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");

  drawPicture(canvas, layout, paint, scale);

  return canvas;
}

/**
 * The picture as a PNG. Encoded at once with toDataURL rather than with
 * toBlob: Chrome runs toBlob's encoding in the page's idle time, and a
 * page with a scoreboard ticking is seldom idle, so a share waited one to
 * seven seconds for a picture that takes a few dozen milliseconds to
 * encode. Waiting that long also costs the tap that opened the share
 * sheet, which some phones then refuse to open.
 */
export function pngOf<P extends Picture>(
  layout: P, paint: Paint<P>, scale = SHARE_SCALE,
): Promise<Blob> {
  try {
    const url = canvasFor(layout, paint, scale).toDataURL("image/png");
    const bytes = atob(url.slice(url.indexOf(",") + 1));
    const out = new Uint8Array(bytes.length);

    for (let k = 0; k < bytes.length; k++) {
      out[k] = bytes.charCodeAt(k);
    }

    return Promise.resolve(new Blob([out], { type: "image/png" }));
  } catch (e) {
    return Promise.reject(e instanceof Error ? e : new Error("the browser would not make a PNG"));
  }
}

/** a file name the chat app will show, like onlydrafts-week-3.png */
export function fileNameFor(layout: Picture): string {
  // commas and dots in a subtitle make a file name that reads as broken
  const said = layout.subtitle.replace(/[^\w+]+/g, "-").replace(/^-+|-+$/g, "");

  return SITE + "-" + said + ".png";
}

/**
 * Hands the picture to the phone's share sheet when it takes files, and
 * otherwise falls back to a download. A cancelled share throws, and
 * there is nothing to say about it, so it is swallowed.
 */
export async function sharePicture<P extends Picture>(
  layout: P, paint: Paint<P>,
): Promise<void> {
  try {
    const blob = await pngOf(layout, paint);
    const name = fileNameFor(layout);
    const title = layout.title + " " + layout.subtitle;
    const file = new File([blob], name, { type: "image/png" });

    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title });

      return;
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = name;
    link.rel = "noopener";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch {
    // a cancelled share sheet lands here, and it means nothing went wrong
  }
}

/** a week or a single card, which is what most of the app shares */
export const shareLayout = (layout: Layout) => sharePicture(layout, paintWeek);
