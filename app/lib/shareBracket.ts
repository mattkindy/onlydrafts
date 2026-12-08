/**
 * The bracket as pictures for the league chat: the first round as the
 * table seeds it today, how far each team goes, and the games each round
 * is likeliest to bring.
 *
 * The page lists the likeliest games of every round under the bracket,
 * and in one picture all of them made it too tall to read on a phone, so
 * the bracket carries the first round's and the games get a picture of
 * their own. Both read the same helpers as the page, so a figure in the
 * chat is the figure on the screen.
 *
 * As with the other share pictures, the words and where each line goes
 * are worked out here without a canvas, so a test can read them, and
 * painting them is the only part that needs one.
 */

import {
  bracketField, firstRound, likelyGames, roundName, shareCell, usualSeed,
  type Seeded,
} from "./bracket.ts";
import { pct } from "./pctPair.ts";
import type { BracketGame, PlayoffOdds } from "./seasonStats.ts";
import {
  FONT, fitted, FOOT, HEAD, PAD, paintLabel, paintMine, SHADES, sharePicture,
  SITE, subtitleFor, WIDTH, wrapWords, type Picture,
} from "./shareImage.ts";

/** a section's heading and the room under it */
const LABEL = 44;
/** one line of a note */
const NOTE = 32;
/** one first-round game */
const SEEDED = 64;
/** a team's row or a game's, two lines tall */
const ROW = 76;
/** between sections */
const GAP = 36;
/** the characters of 22px type a line holds, with room to spare */
const NOTE_FITS = 82;
/** where the words start and end across the picture */
const LEFT = PAD + 24;
const RIGHT = WIDTH - PAD - 24;

export interface SeedText {
  seed: string;
  name: string;
  mine: boolean;
}

/** one thing the picture draws, at the top of the room it takes */
export type BracketItem =
  /** a heading in small capitals, with the columns' heads at the right */
  | { kind: "label"; y: number; text: string; heads: { text: string; x: number }[] }
  | { kind: "note"; y: number; text: string }
  /** a first-round game as the table seeds it, or a top seed's bye */
  | { kind: "first"; y: number; high: SeedText; low: SeedText | null; mine: boolean }
  /** on a fixed bracket, the line joining two games whose winners meet next */
  | { kind: "join"; y: number; to: number }
  /** how far one team goes, a column a round */
  | { kind: "reach"; y: number; name: string; seed: string; cells: string[]; mine: boolean }
  /** one of a round's likeliest games */
  | { kind: "game"; y: number; teams: string; edge: string; share: string; mine: boolean };

export interface BracketPicture extends Picture {
  items: BracketItem[];
  /** the right edge of each column of chances */
  cols: number[];
  /** the columns in ink, getting in and the title, with the rounds between quieter */
  loud: number[];
  /** how wide a team's name and its seed line may run before the columns */
  nameRoom: number;
}

export interface BracketInput {
  league: string;
  week: number;
  /** what the what-if has in it, so a what-if is never taken for the real odds */
  whatIf?: string | undefined;
  odds: PlayoffOdds[];
  games: BracketGame[][];
  rounds: number;
  playoffTeams: number;
  reseed: boolean;
  /** your team, which gets the band the other pictures give it */
  mine: string;
  /** the table's seeds as it stands, the top seed first, where it is known */
  seeds?: string[] | undefined;
  /** whether the regular season is over, so the seeds are the real ones */
  final?: boolean | undefined;
  /** how many seasons were played out */
  seasons: number;
}

/** a round as a column's head, short enough for the column */
function headOf(name: string): string {
  return name === "quarterfinal" ? "quarters" : name === "semifinal" ? "semis" : name;
}

const seasonsSaid = (n: number) => n.toLocaleString("en-US");

/** how the bracket runs, as the page says it over its table */
function formatLines(input: BracketInput, byes: number): string[] {
  const field = `${input.playoffTeams} teams make it` +
    (byes > 0 ? `, the top ${byes} sitting out round one.` : ".");
  const after = input.reseed
    ? "Reseeded after each round: the best seed left plays the worst."
    : "A fixed bracket: the winners of two joined games meet next.";

  // a sentence a line, so each starts where the eye goes back to
  return [...wrapWords(field, NOTE_FITS), ...wrapWords(after, NOTE_FITS)];
}

/** one of a round's likeliest games, with who is favoured when it comes up */
function gameItem(g: BracketGame, y: number, mine: string): BracketItem {
  const favourite = g.aWins >= 0.5 ? g.a : g.b;

  return {
    kind: "game",
    y,
    teams: `${g.a} v ${g.b}`,
    edge: `${favourite} wins it ${pct(Math.max(g.aWins, 1 - g.aWins))} of the time`,
    share: pct(g.share),
    mine: g.a === mine || g.b === mine,
  };
}

/**
 * The bracket: the first round as the table seeds it today, then every
 * team with a chance and how far it gets, a column a round, then the
 * likeliest first-round games. A team with a bye counts as reaching the
 * round after it, as on the page, and a note under the table says so.
 */
export function layoutBracket(input: BracketInput): BracketPicture {
  const { rounds, mine } = input;
  const byes = Math.max(0, 2 ** rounds - input.playoffTeams);
  const named = (r: number) => roundName(r, rounds, byes > 0);
  const items: BracketItem[] = [];
  let y = HEAD;
  const note = (text: string) => {
    items.push({ kind: "note", y, text });
    y += NOTE;
  };

  // the first round as it stands, a game a line, joined where the
  // winners meet next on a bracket that is not drawn again
  const first = input.seeds?.length ? firstRound(input.seeds, rounds, input.reseed) : [];
  const seedText = (s: Seeded): SeedText =>
    ({ seed: String(s.seed), name: s.owner, mine: s.owner === mine });

  if (first.length) {
    items.push({
      kind: "label", y, heads: [],
      text: input.final ? "the seeds" : "if the season ended today",
    });
    y += LABEL;

    const tops = first.map((game) => {
      const top = y;
      const high = seedText(game.high);
      const low = game.low && seedText(game.low);

      items.push({ kind: "first", y, high, low, mine: high.mine || Boolean(low?.mine) });
      y += SEEDED;

      return top;
    });

    if (!input.reseed) {
      for (let k = 0; k + 1 < tops.length; k += 2) {
        items.push({ kind: "join", y: tops[k]! + 28, to: tops[k + 1]! + 28 });
      }
    }

    y += 4;
  }

  formatLines(input, byes).forEach(note);
  y += GAP;

  // how far each team goes, the likeliest champion first, as on the page
  const { inIt, out } = bracketField(input.odds);
  const withThird = input.odds.some((o) => o.third !== undefined);
  const heads = [
    "playoffs",
    ...Array.from({ length: rounds - 1 }, (_, r) => headOf(named(r + 1))),
    "title",
    ...(withThird ? ["top 3"] : []),
  ];
  const step = heads.length > 5 ? 118 : 132;
  const cols = heads.map((_, i) => RIGHT - (heads.length - 1 - i) * step);

  items.push({ kind: "label", y, text: "how far each team goes", heads: [] });
  y += LABEL - 8;
  items.push({
    kind: "label", y, text: "team",
    heads: heads.map((text, i) => ({ text, x: cols[i]! })),
  });
  y += LABEL;

  for (const o of inIt) {
    const usual = usualSeed(o.seeds);

    items.push({
      kind: "reach",
      y,
      name: o.owner,
      seed: usual ? `${usual.seed} seed in ${pct(usual.share)} of seasons` : "",
      cells: [
        shareCell(o.playoffs),
        ...Array.from({ length: rounds }, (_, r) => shareCell(o.reach?.[r + 1] ?? 0)),
        ...(withThird ? [shareCell((o.champion ?? 0) + (o.second ?? 0) + (o.third ?? 0))] : []),
      ],
      mine: o.owner === mine,
    });
    y += ROW;
  }

  y += 8;

  if (out.length) {
    wrapWords(`Out in every season: ${out.join(", ")}.`, NOTE_FITS).forEach(note);
  }

  wrapWords(
    `Chances out of ${seasonsSaid(input.seasons)} simulated seasons: making the playoffs, ` +
    `reaching each round, and winning the title.`, NOTE_FITS).forEach(note);

  if (byes > 0 && rounds > 1) {
    note(`A team sitting out round one counts as reaching the ${named(1)}.`);
  }

  if (withThird) {
    note("Top 3: finishing first, second or third.");
  }

  // the first round's likeliest games, which the seeds today may not be
  const likely = likelyGames(input.games[0] ?? []);

  if (likely.length) {
    y += GAP;
    items.push({
      kind: "label", y, text: `most likely ${named(0)} games`,
      heads: [{ text: "how often", x: RIGHT }],
    });
    y += LABEL;

    for (const g of likely) {
      items.push(gameItem(g, y, mine));
      y += ROW;
    }
  }

  return {
    width: WIDTH,
    height: y + FOOT + PAD,
    title: input.league,
    subtitle: subtitleFor("the bracket", input.week, input.whatIf),
    footer: `${SITE} · ${seasonsSaid(input.seasons)} seasons simulated`,
    items,
    cols,
    loud: [0, rounds],
    nameRoom: cols[0]! - 100 - LEFT,
  };
}

/**
 * The likeliest games of every round, as the page lists them under the
 * bracket: up to three a round, each one that comes up in at least one
 * season in twenty, with how often and who is favoured.
 */
export function layoutBracketGames(input: BracketInput): BracketPicture {
  const byes = Math.max(0, 2 ** input.rounds - input.playoffTeams);
  const items: BracketItem[] = [];
  let y = HEAD;

  for (const text of wrapWords(
    "How often each pair meets in a round, and who wins it when they do.", NOTE_FITS)) {
    items.push({ kind: "note", y, text });
    y += NOTE;
  }

  input.games.forEach((round, r) => {
    const likely = likelyGames(round);

    if (!likely.length) {
      return;
    }

    y += GAP - 8;
    items.push({
      kind: "label", y, text: roundName(r, input.rounds, byes > 0),
      heads: [{ text: "how often", x: RIGHT }],
    });
    y += LABEL;

    for (const g of likely) {
      items.push(gameItem(g, y, input.mine));
      y += ROW;
    }
  });

  return {
    width: WIDTH,
    height: y + FOOT + PAD,
    title: input.league,
    subtitle: subtitleFor("most likely playoff games", input.week, input.whatIf),
    footer: `${SITE} · ${seasonsSaid(input.seasons)} seasons simulated`,
    items,
    cols: [],
    loud: [],
    nameRoom: 0,
  };
}

/** every word the picture shows, in reading order, for tests */
export function bracketText(layout: BracketPicture): string[] {
  const words = [layout.title, layout.subtitle];

  for (const item of layout.items) {
    if (item.kind === "label") {
      words.push(item.text, ...item.heads.map((h) => h.text));
    } else if (item.kind === "note") {
      words.push(item.text);
    } else if (item.kind === "first") {
      words.push(item.high.seed, item.high.name,
        ...(item.low ? ["v", item.low.seed, item.low.name] : ["sits out round one"]));
    } else if (item.kind === "reach") {
      words.push(item.name, item.seed, ...item.cells);
    } else if (item.kind === "game") {
      words.push(item.teams, item.edge, item.share, "of seasons");
    }
  }

  words.push(layout.footer);

  return words;
}

/** a seed and its team, the seed small and faint before the name */
function paintSeed(
  ctx: CanvasRenderingContext2D, side: SeedText, x: number, y: number, room: number,
) {
  ctx.textAlign = "right";
  ctx.fillStyle = SHADES.faint;
  ctx.font = "700 24px " + FONT;
  ctx.fillText(side.seed, x + 30, y);

  ctx.textAlign = "left";
  ctx.fillStyle = SHADES.ink;
  ctx.font = (side.mine ? "800 " : "600 ") + "30px " + FONT;
  ctx.fillText(fitted(ctx, side.name, room), x + 44, y);
}

export function paintBracket(ctx: CanvasRenderingContext2D, layout: BracketPicture) {
  const middle = layout.width / 2;

  for (const item of layout.items) {
    if (item.kind === "label") {
      paintLabel(ctx, item.text, LEFT, item.y + 24);
      item.heads.forEach((h) => paintLabel(ctx, h.text, h.x, item.y + 24, "right"));
    } else if (item.kind === "note") {
      ctx.textAlign = "left";
      ctx.fillStyle = SHADES.muted;
      ctx.font = "500 22px " + FONT;
      ctx.fillText(fitted(ctx, item.text, RIGHT - LEFT), LEFT, item.y + 22);
    } else if (item.kind === "first") {
      if (item.mine) {
        paintMine(ctx, layout.width, item.y, SEEDED - 8);
      }

      const base = item.y + 39;

      paintSeed(ctx, item.high, LEFT, base, middle - 40 - LEFT - 44);

      if (item.low) {
        ctx.textAlign = "center";
        ctx.fillStyle = SHADES.muted;
        ctx.font = "600 26px " + FONT;
        ctx.fillText("v", middle, base);
        paintSeed(ctx, item.low, middle + 50, base, RIGHT - 16 - middle - 50 - 44);
      } else {
        ctx.textAlign = "left";
        ctx.fillStyle = SHADES.muted;
        ctx.font = "600 26px " + FONT;
        ctx.fillText("sits out round one", middle + 50, base);
      }
    } else if (item.kind === "join") {
      // a bracket's elbow at the right: out from each game, and down between them
      const x = RIGHT + 12;

      ctx.strokeStyle = SHADES.faint;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(RIGHT - 4, item.y);
      ctx.lineTo(x, item.y);
      ctx.lineTo(x, item.to);
      ctx.lineTo(RIGHT - 4, item.to);
      ctx.stroke();
    } else if (item.kind === "reach") {
      if (item.mine) {
        paintMine(ctx, layout.width, item.y, ROW - 8);
      }

      ctx.textAlign = "left";
      ctx.fillStyle = SHADES.ink;
      ctx.font = (item.mine ? "800 " : "600 ") + "30px " + FONT;
      ctx.fillText(fitted(ctx, item.name, layout.nameRoom), LEFT, item.y + 34);

      if (item.seed) {
        ctx.fillStyle = SHADES.muted;
        ctx.font = "600 22px " + FONT;
        ctx.fillText(fitted(ctx, item.seed, layout.nameRoom), LEFT, item.y + 61);
      }

      ctx.textAlign = "right";
      item.cells.forEach((cell, i) => {
        const loud = layout.loud.includes(i);

        ctx.fillStyle = loud ? SHADES.ink : SHADES.muted;
        ctx.font = (loud ? "800 " : "700 ") + "28px " + FONT;
        ctx.fillText(cell, layout.cols[i]!, item.y + 34);
      });
    } else if (item.kind === "game") {
      if (item.mine) {
        paintMine(ctx, layout.width, item.y, ROW - 8);
      }

      ctx.textAlign = "left";
      ctx.fillStyle = SHADES.ink;
      ctx.font = (item.mine ? "800 " : "600 ") + "28px " + FONT;
      ctx.fillText(fitted(ctx, item.teams, RIGHT - LEFT - 180), LEFT, item.y + 34);
      ctx.fillStyle = SHADES.muted;
      ctx.font = "600 22px " + FONT;
      ctx.fillText(fitted(ctx, item.edge, RIGHT - LEFT - 180), LEFT, item.y + 61);

      ctx.textAlign = "right";
      ctx.fillStyle = SHADES.ink;
      ctx.font = "800 30px " + FONT;
      ctx.fillText(item.share, RIGHT, item.y + 34);
      ctx.fillStyle = SHADES.faint;
      ctx.font = "600 20px " + FONT;
      ctx.fillText("of seasons", RIGHT, item.y + 60);
    }
  }
}

export const shareBracket = (layout: BracketPicture) => sharePicture(layout, paintBracket);
