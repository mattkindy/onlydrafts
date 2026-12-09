/**
 * One team's ways to clinch as a picture for the league chat, laid out
 * like its card on the stats tab: what it has settled, each goal still
 * open with the ways to clinch it, and the games that matter with each
 * side's chance to win and projected points.
 *
 * The ways come from the table as it stands and the games left, not from
 * the simulated seasons, so a what-if on the stats tab does not change
 * them. The words and where each line goes are worked out here, without
 * a canvas, so a test can read them.
 */

import {
  chainSays, GOAL_HEADS, settledSays, type GoalPaths, type Run, type TeamPaths,
} from "./clinching.ts";
import { pct } from "./pctPair.ts";
import type { LiveGame } from "./seasonSim.ts";
import type { Strength } from "./seasonStats.ts";
import {
  FONT, fitted, FOOT, HEAD, PAD, roundRect, SHADES, sharePicture, SITE, WIDTH,
  wrapWords, type Picture,
} from "./shareImage.ts";
import { normalCdf } from "./spread.ts";

/** how many ways a goal lists on the picture before it counts the rest */
export const MOST_WAYS = 8;

/** between two conditions of one way, held to the word before it so no line starts with it */
export const BETWEEN = " · ";

const SAY = 46;
const LABEL = 44;
const LINE = 42;
const ROW = 44;
const CARD_PAD = 14;
const GAP = 22;
const NOTE = 32;
const NOTE_FITS = 82;
/** characters a way's line holds at the picture's size, a little under what fits */
const LINE_FITS = 60;
const LEFT = PAD + 24;
const RIGHT = WIDTH - PAD - 24;
/** where the games' columns end: the chance to win, its bar, and the points */
const ODDS_AT = 640;
const BAR_FROM = 664;
const BAR_TO = 860;

/** one of the week's games as a card shows it, a against b */
export interface GameLine {
  a: string;
  b: string;
  /** a's chance to win */
  odds: number;
  projected: [number, number];
}

/**
 * A game's chance and projected points: the matchup tab's, where the
 * week on screen is this one, and otherwise each side's projected
 * scoring and spread, as the simulated seasons play it. A game already
 * over counts as played in the ways to clinch, so none is asked for.
 */
export function gameLine(
  a: string, b: string, live: LiveGame[] | undefined, strength: Map<string, Strength> | undefined,
): GameLine | null {
  const g = live?.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));

  if (g) {
    const turned = g.a !== a;

    return {
      a, b,
      odds: turned ? 1 - g.odds : g.odds,
      projected: turned ? [g.projected[1], g.projected[0]] : g.projected,
    };
  }

  const x = strength?.get(a);
  const y = strength?.get(b);

  if (!x || !y) {
    return null;
  }

  const spread = Math.hypot(x.sd, y.sd);

  return {
    a, b,
    odds: spread > 0 ? normalCdf((x.mean - y.mean) / spread) : 0.5,
    projected: [x.mean, y.mean],
  };
}

/** one side of a game in words: its chance to win and its projected points */
export function sideSays(game: GameLine, side: 0 | 1): { odds: string; points: string } {
  return { odds: pct(side === 0 ? game.odds : 1 - game.odds), points: game.projected[side].toFixed(1) };
}

/** a goal's line above its ways: the win it takes first, or that any one will do */
export function leadSays(paths: GoalPaths): Run[] | null {
  if (paths.win) {
    return [{ text: "Win", tone: "win" }, { text: BETWEEN + "Plus any one of these:" }];
  }

  return paths.chains.length > 1 ? [{ text: "Any one of these:" }] : null;
}

/** a way to clinch as one run of words, its conditions apart */
export function wayRuns(team: string, chain: GoalPaths["chains"][number], coming: number): Run[] {
  return chainSays(team, chain, coming)
    .flatMap((runs, k) => (k ? [{ text: BETWEEN }, ...runs] : runs));
}

/**
 * Runs of words broken into lines of about `fits` characters, at spaces
 * only, each word keeping its tone. A no-break space holds two words.
 */
export function wrapRuns(runs: Run[], fits: number): Run[][] {
  const words: Run[][] = [[]];

  for (const run of runs) {
    for (const piece of run.text.split(/( +)/)) {
      if (!piece) {
        continue;
      }

      if (piece.trim() === "") {
        words.push([]);
        continue;
      }

      words.at(-1)!.push({ text: piece, ...(run.tone ? { tone: run.tone } : {}) });
    }
  }

  const lines: Run[][] = [];
  let line: Run[] = [];
  let length = 0;

  for (const word of words.filter((w) => w.length)) {
    const size = word.reduce((sum, r) => sum + r.text.length, 0);

    if (length && length + 1 + size > fits) {
      lines.push(line);
      line = [];
      length = 0;
    }

    if (length) {
      line.push({ text: " " });
      length++;
    }

    line.push(...word);
    length += size;
  }

  if (line.length) {
    lines.push(line);
  }

  // a word's pieces of one tone back into one run
  return lines.map((parts) => parts.reduce<Run[]>((merged, part) => {
    const last = merged.at(-1);

    if (last && last.tone === part.tone) {
      merged[merged.length - 1] = { ...last, text: last.text + part.text };
    } else {
      merged.push(part);
    }

    return merged;
  }, []));
}

export type ScenarioItem =
  /** something settled, in the colour of how it went */
  | { kind: "say"; y: number; text: string; won: boolean }
  /** a goal's heading, or the games' */
  | { kind: "label"; y: number; text: string }
  /** the card a goal's ways are drawn on */
  | { kind: "card"; y: number; height: number }
  /** a line of a goal's ways: the line above them, or one of them, numbered where it starts */
  | { kind: "line"; y: number; n: string | null; runs: Run[] }
  /** one side of a game that matters, a row each */
  | {
    kind: "side"; y: number; name: string; odds: string; share: number; points: string;
    /** whether it is the team the picture is about, or your team */
    team: boolean; mine: boolean;
  }
  | { kind: "note"; y: number; text: string };

export interface ScenariosPicture extends Picture {
  items: ScenarioItem[];
}

export interface ScenariosInput {
  league: string;
  /** the coming week, which a result's week counts from */
  week: number;
  team: string;
  mine: string;
  paths: TeamPaths | null;
  /** false where too many games are left to work the ways out */
  worked: boolean;
  /** the games that matter to it, its own first */
  games: GameLine[];
}

/**
 * The team's settled goals, then each goal still open on a card of the
 * ways to clinch it, as many as the picture holds and a line counting
 * the rest, then the games that matter, a row a side.
 */
export function layoutScenarios(input: ScenariosInput): ScenariosPicture {
  const { team, paths } = input;
  const items: ScenarioItem[] = [];
  let y = HEAD;
  const note = (sentence: string) => {
    for (const text of wrapWords(sentence, NOTE_FITS)) {
      items.push({ kind: "note", y, text });
      y += NOTE;
    }
  };

  const settled = settledSays(paths?.settled ?? []);

  for (const { text, won } of settled) {
    items.push({ kind: "say", y, text, won });
    y += SAY;
  }

  if (settled.length) {
    y += 10;
  }

  for (const goal of paths?.open ?? []) {
    items.push({ kind: "label", y, text: GOAL_HEADS[goal.goal] });
    y += LABEL;

    const card: ScenarioItem = { kind: "card", y, height: 0 };
    const top = y;

    items.push(card);
    y += CARD_PAD;

    const lead = leadSays(goal);

    if (lead) {
      items.push({ kind: "line", y, n: null, runs: lead });
      y += LINE;
    }

    const numbered = goal.chains.length > 1;

    goal.chains.slice(0, MOST_WAYS).forEach((chain, k) => {
      wrapRuns(wayRuns(team, chain, input.week), numbered ? LINE_FITS : LINE_FITS + 3)
        .forEach((runs, at) => {
          items.push({ kind: "line", y, n: numbered && at === 0 ? String(k + 1) : null, runs });
          y += LINE;
        });
    });

    if (goal.chains.length > MOST_WAYS) {
      const more = goal.chains.length - MOST_WAYS;

      items.push({
        kind: "line", y, n: null,
        runs: [{ text: `Plus ${more} more ${more === 1 ? "way" : "ways"} on the stats tab` }],
      });
      y += LINE;
    }

    y += CARD_PAD;
    card.height = y - top;
    y += GAP;
  }

  if (!input.worked) {
    note("Too many games are left to work out the ways to clinch.");
  }

  if (paths?.open.some((g) => !g.exact)) {
    note("Where it comes down to total points, the points it takes are not worked out.");
  }

  if (paths?.open.length && input.games.length) {
    y += 8;
    items.push({ kind: "label", y, text: "games that matter" });
    y += LABEL;

    for (const game of input.games) {
      ([0, 1] as const).forEach((side) => {
        const name = side === 0 ? game.a : game.b;
        const said = sideSays(game, side);

        items.push({
          kind: "side", y, name, odds: said.odds, points: said.points,
          share: side === 0 ? game.odds : 1 - game.odds,
          team: name === team, mine: name === input.mine && name !== team,
        });
        y += ROW;
      });
      y += 12;
    }
  }

  return {
    width: WIDTH,
    height: y + FOOT + PAD - 8,
    title: input.league,
    subtitle: paths?.open.length
      ? `how ${team} clinches in week ${input.week}`
      : `where ${team} stands in week ${input.week}`,
    footer: `${SITE} · from the table now and the games left`,
    items,
  };
}

/** every word the picture shows, in reading order, for tests */
export function scenariosText(layout: ScenariosPicture): string[] {
  const words = [layout.title, layout.subtitle];

  for (const item of layout.items) {
    if (item.kind === "line") {
      words.push((item.n ? item.n + ". " : "") + item.runs.map((r) => r.text).join(""));
    } else if (item.kind === "side") {
      words.push(`${item.name} ${item.odds} ${item.points}`);
    } else if (item.kind !== "card") {
      words.push(item.text);
    }
  }

  words.push(layout.footer);

  return words;
}

/** a run of words in a row, each its own weight and colour, from `x` */
function paintRuns(
  ctx: CanvasRenderingContext2D, runs: Run[], x: number, y: number, room: number,
) {
  let at = x;

  for (const run of runs) {
    ctx.font = (run.tone ? "700" : "500") + " 28px " + FONT;
    ctx.fillStyle = run.tone === "win" ? SHADES.go : SHADES.ink;

    const said = fitted(ctx, run.text, Math.max(40, x + room - at));

    ctx.fillText(said, at, y);
    at += ctx.measureText(said).width;
  }
}

export function paintScenarios(ctx: CanvasRenderingContext2D, layout: ScenariosPicture) {
  const columns = layout.items.some((i) => i.kind === "side");

  for (const item of layout.items) {
    ctx.textAlign = "left";

    if (item.kind === "say") {
      // what it has won in green; what it cannot reach quieter, as the page has it
      ctx.fillStyle = item.won ? SHADES.go : SHADES.muted;
      ctx.font = (item.won ? "700" : "600") + " 30px " + FONT;
      ctx.fillText(fitted(ctx, item.text, RIGHT - LEFT), LEFT, item.y + 32);
    } else if (item.kind === "label") {
      ctx.fillStyle = SHADES.faint;
      ctx.font = "700 20px " + FONT;
      ctx.fillText(fitted(ctx, item.text.toUpperCase(), RIGHT - LEFT), LEFT, item.y + 24);

      // the games' columns say what their numbers are
      if (item.text === "games that matter" && columns) {
        ctx.textAlign = "right";
        ctx.fillText("TO WIN", ODDS_AT, item.y + 24);
        ctx.fillText("PROJECTED", RIGHT, item.y + 24);
      }
    } else if (item.kind === "card") {
      ctx.fillStyle = SHADES.panel;
      roundRect(ctx, PAD, item.y, layout.width - PAD * 2, item.height, 16);
      ctx.fill();
      ctx.strokeStyle = SHADES.edge;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (item.kind === "line") {
      const base = item.y + 30;

      if (item.n) {
        ctx.fillStyle = SHADES.faint;
        ctx.font = "700 24px " + FONT;
        ctx.fillText(item.n + ".", LEFT, base);
      }

      const indent = layout.items.some((i) => i.kind === "line" && i.n) ? 44 : 0;

      paintRuns(ctx, item.runs, LEFT + indent, base, RIGHT - LEFT - indent);
    } else if (item.kind === "side") {
      const base = item.y + 30;

      ctx.fillStyle = item.team ? SHADES.go : SHADES.ink;
      ctx.font = (item.team || item.mine ? "800" : "600") + " 28px " + FONT;
      ctx.fillText(fitted(ctx, item.name, ODDS_AT - LEFT - 110), LEFT, base);

      ctx.textAlign = "right";
      ctx.fillStyle = SHADES.ink;
      ctx.font = "700 26px " + FONT;
      ctx.fillText(item.odds, ODDS_AT, base);

      ctx.fillStyle = SHADES.chip;
      roundRect(ctx, BAR_FROM, base - 16, BAR_TO - BAR_FROM, 14, 7);
      ctx.fill();

      if (item.share > 0) {
        ctx.fillStyle = item.share >= 0.5 ? SHADES.go : SHADES.no;
        roundRect(ctx, BAR_FROM, base - 16, Math.max(14, (BAR_TO - BAR_FROM) * item.share), 14, 7);
        ctx.fill();
      }

      ctx.fillStyle = SHADES.muted;
      ctx.font = "600 26px " + FONT;
      ctx.fillText(item.points, RIGHT, base);
    } else {
      ctx.fillStyle = SHADES.muted;
      ctx.font = "500 22px " + FONT;
      ctx.fillText(fitted(ctx, item.text, RIGHT - LEFT), LEFT, item.y + 22);
    }
  }
}

export const shareScenarios = (layout: ScenariosPicture) =>
  sharePicture(layout, paintScenarios);
