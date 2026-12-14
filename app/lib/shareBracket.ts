/**
 * The bracket as pictures for the league chat: the bracket drawn as the
 * page draws it, the likeliest seeds with every favourite going through, then
 * how far each team goes, and a second picture of the games each round
 * is likeliest to bring. Both read the same helpers as the page, so a
 * figure in the chat is the figure on the screen.
 *
 * As with the other share pictures, the words and where each line goes
 * are worked out here without a canvas, so a test can read them, and
 * painting them is the only part that needs one.
 */

import {
  bracketAhead, bracketField, comesUp, likelyGames, placeBracket, roundName, shareCell,
  shortRound, usualSeed, type AheadGame,
} from "./bracket.ts";
import { pct } from "./pctPair.ts";
import type { BracketGame, PlayoffOdds } from "./seasonStats.ts";
import {
  FONT, fitted, FOOT, HEAD, PAD, paintLabel, paintMine, pctPairText, roundRect, SHADES, sharePicture,
  SITE, subtitleFor, WIDTH, wrapWords, type Picture,
} from "./shareImage.ts";

/** a section's heading and the room under it */
const LABEL = 44;
/** one line of a note */
const NOTE = 32;
/** a game's card: the round and how often it comes up, then a line a team */
const CAPTION = 42;
const TEAM = 52;
const CARD = CAPTION + 2 * TEAM + 10;
/** the lines from one round's games down to the next */
const LINK = 64;
/** the champion's card */
const CHAMP = 128;
/** the widest a card gets, so a final across the picture still reads as a card */
const CARD_MOST = 600;
/** a team's row or a game's, two lines tall */
const ROW = 76;
/** between sections */
const GAP = 36;
/** the characters of 22px type a line holds, with room to spare */
const NOTE_FITS = 82;
/** where the words start and end across the picture */
const LEFT = PAD + 24;
const RIGHT = WIDTH - PAD - 24;

/** a team on a game's card */
export interface CardTeam {
  seed: string;
  name: string;
  /** its chance to win this game, when the two meet */
  says: string;
  /** the favourite, who goes on */
  won: boolean;
  mine: boolean;
}

/** one thing the picture draws, at the top of the room it takes */
export type BracketItem =
  /** a heading in small capitals, with the columns' heads at the right */
  | { kind: "label"; y: number; text: string; heads: { text: string; x: number }[] }
  | { kind: "note"; y: number; text: string }
  /** one game of the bracket, its round and how often it comes up over it */
  | {
    kind: "card"; y: number; x: number; w: number; round: string; comes: string;
    teams: CardTeam[]; mine: boolean;
  }
  /** a line from a game down to the next, lit along your team's way through */
  | { kind: "link"; y: number; points: [number, number][]; lit: boolean }
  /** whoever the bracket ends with, and how often that team wins it all */
  | { kind: "champ"; y: number; x: number; w: number; name: string; says: string; mine: boolean }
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

/** a team as a card shows it, with its chance in the game it is in */
function cardTeam(team: AheadGame["high"], says: string, g: AheadGame, mine: string): CardTeam {
  return {
    seed: String(team.seed), name: team.owner, says,
    won: team.owner === g.winner.owner, mine: team.owner === mine,
  };
}

/**
 * The bracket: the likeliest seeds played forward with every favourite going
 * through, drawn top to bottom as the page draws it, then every team with
 * a chance and how far it gets, a column a round. A team with a bye
 * counts as reaching the round after it, as on the page, and a note
 * under the table says so.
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

  const ahead = input.seeds?.length
    ? bracketAhead(input.seeds, input.games, rounds, input.reseed)
    : null;
  const placed = ahead && placeBracket(ahead);

  if (ahead && placed?.width) {
    items.push({
      kind: "label", y, heads: [],
      text: input.final ? "the seeds" : "the likeliest seeds",
    });
    y += LABEL;
    note("The favourite wins every game. Beside a team: its chance to win it.");
    note("Over a game: how often it happens.");
    y += 16;

    const top = y;
    const span = (RIGHT - LEFT) / placed.width;
    const rowAt = (r: number) => top + r * (CARD + LINK);
    const middleOf = (col: number, cols: number) => LEFT + (col + cols / 2) * span;
    const widthOf = (cols: number) => Math.min(cols * span - 16, CARD_MOST);

    placed.rows.forEach((row, r) => {
      for (const p of row) {
        const g = p.game;
        const [highSays, lowSays] = g.highWins === null ? ["–", "–"] : pctPairText(g.highWins);
        const teams = [
          cardTeam(g.high, highSays, g, mine),
          ...(g.low ? [cardTeam(g.low, lowSays, g, mine)] : []),
        ];
        const mid = middleOf(p.col, p.span);
        const w = widthOf(p.span);

        if (r > 0 && p.feeds.length) {
          const from = rowAt(r - 1) + CARD;
          const bend = from + LINK / 2;
          let anyLit = false;

          for (const f of p.feeds) {
            const x = LEFT + (p.col + f.at * p.span) * span;
            const lit = f.game.winner.owner === mine;

            anyLit ||= lit;
            items.push({ kind: "link", y: from, points: [[x, from], [x, bend], [mid, bend]], lit });
          }

          items.push({ kind: "link", y: bend, points: [[mid, bend], [mid, rowAt(r)]], lit: anyLit });
        }

        items.push({
          kind: "card", y: rowAt(r), x: mid - w / 2, w,
          round: shortRound(named(r)), comes: comesUp(g.share),
          teams, mine: teams.some((t) => t.mine),
        });
      }
    });

    const champion = ahead.winner;
    const won = input.odds.find((o) => o.owner === champion.owner)?.champion;
    const from = rowAt(placed.rows.length - 1) + CARD;
    const w = widthOf(placed.width);
    const mid = middleOf(0, placed.width);

    items.push({
      kind: "link", y: from, points: [[mid, from], [mid, from + LINK]],
      lit: champion.owner === mine,
    });
    y = from + LINK;
    items.push({
      kind: "champ", y, x: mid - w / 2, w, name: champion.owner,
      says: won === undefined ? "" : `wins the title in ${pct(won)} of seasons`,
      mine: champion.owner === mine,
    });
    y += CHAMP + 24;

    const seeded = new Set(input.seeds);
    const others = bracketField(input.odds).inIt.filter((o) => !seeded.has(o.owner));

    if (others.length) {
      wrapWords(
        `Also with a chance to make it: ${others.map((o) => `${o.owner} ${pct(o.playoffs)}`).join(", ")}.`,
        NOTE_FITS).forEach(note);
      y += 16;
    }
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

  // without a bracket to draw, the first round's likeliest games stand in
  // for it; with one, each card already says how often it happens
  const likely = placed?.width ? [] : likelyGames(input.games[0] ?? []);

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
    } else if (item.kind === "card") {
      words.push(item.round, item.comes, ...item.teams.flatMap((t) => [t.seed, t.name, t.says]));
    } else if (item.kind === "champ") {
      words.push("champion", item.name, ...(item.says ? [item.says] : []));
    } else if (item.kind === "reach") {
      words.push(item.name, item.seed, ...item.cells);
    } else if (item.kind === "game") {
      words.push(item.teams, item.edge, item.share, "of seasons");
    }
  }

  words.push(layout.footer);

  return words;
}

/** one game's card: the round and how often over it, then a line a team */
function paintCard(ctx: CanvasRenderingContext2D, item: Extract<BracketItem, { kind: "card" }>) {
  ctx.fillStyle = SHADES.panel;
  roundRect(ctx, item.x, item.y, item.w, CARD, 16);
  ctx.fill();
  ctx.strokeStyle = item.mine ? SHADES.go : SHADES.edge;
  ctx.lineWidth = item.mine ? 3 : 2;
  ctx.stroke();

  const left = item.x + 20;
  const right = item.x + item.w - 20;

  ctx.fillStyle = SHADES.faint;
  ctx.font = "700 18px " + FONT;
  ctx.textAlign = "left";
  ctx.fillText(item.round.toUpperCase(), left, item.y + 30);
  ctx.textAlign = "right";
  ctx.font = "600 18px " + FONT;
  ctx.fillText(fitted(ctx, item.comes, item.w / 2 - 20), right, item.y + 30);

  item.teams.forEach((t, k) => {
    const base = item.y + CAPTION + k * TEAM + 36;

    ctx.textAlign = "left";
    ctx.fillStyle = SHADES.faint;
    ctx.font = "700 22px " + FONT;
    ctx.fillText(t.seed, left, base);

    ctx.fillStyle = t.won ? SHADES.ink : SHADES.muted;
    ctx.font = (t.mine ? "800 " : t.won ? "700 " : "500 ") + "28px " + FONT;
    ctx.fillText(fitted(ctx, t.name, right - left - 34 - 76), left + 34, base);

    ctx.textAlign = "right";
    ctx.fillStyle = t.won ? SHADES.ink : SHADES.muted;
    ctx.font = (t.won ? "800 " : "600 ") + "26px " + FONT;
    ctx.fillText(t.says, right, base);
  });
}

export function paintBracket(ctx: CanvasRenderingContext2D, layout: BracketPicture) {
  for (const item of layout.items) {
    if (item.kind === "label") {
      paintLabel(ctx, item.text, LEFT, item.y + 24);
      item.heads.forEach((h) => paintLabel(ctx, h.text, h.x, item.y + 24, "right"));
    } else if (item.kind === "note") {
      ctx.textAlign = "left";
      ctx.fillStyle = SHADES.muted;
      ctx.font = "500 22px " + FONT;
      ctx.fillText(fitted(ctx, item.text, RIGHT - LEFT), LEFT, item.y + 22);
    } else if (item.kind === "card") {
      paintCard(ctx, item);
    } else if (item.kind === "link") {
      ctx.strokeStyle = item.lit ? SHADES.go : SHADES.edge;
      ctx.lineWidth = item.lit ? 4 : 3;
      ctx.lineJoin = "round";
      ctx.beginPath();
      item.points.forEach(([x, at], k) => (k ? ctx.lineTo(x, at) : ctx.moveTo(x, at)));
      ctx.stroke();
    } else if (item.kind === "champ") {
      ctx.fillStyle = SHADES.panel;
      roundRect(ctx, item.x, item.y, item.w, CHAMP, 18);
      ctx.fill();
      ctx.strokeStyle = item.mine ? SHADES.go : SHADES.mark;
      ctx.lineWidth = 3;
      ctx.stroke();

      const middle = item.x + item.w / 2;

      ctx.textAlign = "center";
      paintLabel(ctx, "champion", middle, item.y + 34, "center");
      ctx.fillStyle = SHADES.ink;
      ctx.font = "800 36px " + FONT;
      ctx.fillText(fitted(ctx, item.name, item.w - 40), middle, item.y + 78);

      if (item.says) {
        ctx.fillStyle = SHADES.muted;
        ctx.font = "600 22px " + FONT;
        ctx.fillText(fitted(ctx, item.says, item.w - 40), middle, item.y + 112);
      }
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
