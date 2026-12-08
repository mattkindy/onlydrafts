/**
 * One team's ways into the playoffs as a picture for the league chat:
 * each way a card of the results it takes, the ones that do it whatever
 * the points first, then the ones that also need points, and who it
 * comes down to on points.
 *
 * These come from the table as it stands and the games left, not from
 * the simulated seasons, so a what-if on the stats tab does not change
 * them. The words and where each line goes are worked out here, without
 * a canvas, so a test can read them.
 */

import type { Result, Scenarios, Standing } from "./clinching.ts";
import { pct } from "./pctPair.ts";
import type { TieOdds } from "./seasonStats.ts";
import {
  FONT, fitted, FOOT, HEAD, PAD, roundRect, SHADES, sharePicture, SITE, WIDTH,
  wrapWords, type Picture,
} from "./shareImage.ts";
import { deciderSays } from "./tiebreaks.ts";

/** how many ways of each kind the picture lists before it counts the rest */
export const MOST_SURE = 8;
export const MOST_ON_POINTS = 4;

const SAY = 46;
const LABEL = 44;
const LINE = 44;
/** a card's padding above its first line and below its last */
const CARD_PAD = 12;
const CARD_GAP = 14;
const NOTE = 32;
const GAP = 24;
const NOTE_FITS = 82;
const LEFT = PAD + 24;
const RIGHT = WIDTH - PAD - 24;

export type ScenarioItem =
  /** a plain sentence in ink: in no matter what, out, no way in */
  | { kind: "say"; y: number; text: string }
  | { kind: "label"; y: number; text: string }
  /** the card one way in is drawn on */
  | { kind: "card"; y: number; height: number }
  /** one result a way in takes, the first of a card numbered */
  | {
    kind: "result"; y: number; n: string | null; winner: string; loser: string;
    /** the week it is in, where more than one week is left */
    week: string | null;
    /** whether it is the team's own win or loss, which the page outlines */
    own: "win" | "loss" | null;
    /** where your team is in it, if it is not the team the picture is about */
    mine: "winner" | "loser" | null;
  }
  | { kind: "note"; y: number; text: string };

export interface ScenariosPicture extends Picture {
  items: ScenarioItem[];
}

export interface ScenariosInput {
  league: string;
  /** the coming week, which a result's place counts from */
  week: number;
  team: string;
  mine: string;
  clinch?: {
    playoffs: Standing; division?: Standing | undefined; bye?: Standing | undefined;
  } | undefined;
  scenarios: Scenarios | null;
  /** false where too many games are left to try every way they go */
  worked: boolean;
  /** points for now, for saying who it trails and leads on points */
  pf: Map<string, number>;
  /** how its ties went in the simulated seasons, left out under a what-if */
  ties?: TieOdds | undefined;
}

/** who the team trails and leads on points, as the page says it */
function pointsLine(input: ScenariosInput, rivals: string[]): string {
  const shown = rivals.slice(0, 3);
  const mine = input.pf.get(input.team) ?? 0;
  const said = shown.map((rival) => {
    const gap = (input.pf.get(rival) ?? 0) - mine;

    return `${gap > 0 ? "trails" : "leads"} ${rival} by ${Math.abs(gap).toFixed(0)}`;
  });
  const listed = said.length > 1
    ? said.slice(0, -1).join(", ") + " and " + said.at(-1)
    : said[0];

  return `If it comes down to points for, ${input.team} ${listed}.`;
}

/** how often a tiebreak settled its spot in the seasons played out, where it did */
function tieLine(team: string, t: TieOdds): string | null {
  const won = t.won >= 0.005;
  const lost = t.lost >= 0.005;

  if (!won && !lost) {
    return null;
  }

  const parts = [
    won ? `won a tiebreak for a spot in ${pct(t.won)} of simulated seasons` : "",
    lost
      ? won ? `lost one in ${pct(t.lost)}` : `lost a tiebreak for a spot in ${pct(t.lost)} of simulated seasons`
      : "",
  ].filter(Boolean);

  return `${team} ${parts.join(" and ")}` +
    (t.by[0] ? `, mostly on ${deciderSays(t.by[0].by)}` : "") + ".";
}

/**
 * The team's ways in, a card each: as many as the picture holds of the
 * ones that do it whatever the points, then of the ones that also take
 * points, and a line saying how many there are in all where some are
 * left off, so the count on the picture adds up.
 */
export function layoutScenarios(input: ScenariosInput): ScenariosPicture {
  const { team, scenarios: found } = input;
  const items: ScenarioItem[] = [];
  let y = HEAD;
  const say = (text: string) => {
    items.push({ kind: "say", y, text });
    y += SAY;
  };
  const note = (sentence: string) => {
    for (const text of wrapWords(sentence, NOTE_FITS)) {
      items.push({ kind: "note", y, text });
      y += NOTE;
    }
  };
  const weeks = found
    ? new Set([...found.sure, ...found.onPoints].flat().map((r) => r.week)).size > 1
    : false;
  const cards = (ways: Result[][], most: number) => {
    ways.slice(0, most).forEach((results, k) => {
      const height = CARD_PAD * 2 + results.length * LINE;

      items.push({ kind: "card", y, height });
      results.forEach((r, at) => {
        items.push({
          kind: "result",
          y: y + CARD_PAD + at * LINE,
          n: at === 0 ? String(k + 1) : null,
          winner: r.winner,
          loser: r.loser,
          week: weeks ? `wk ${input.week + r.week}` : null,
          own: r.winner === team ? "win" : r.loser === team ? "loss" : null,
          mine: team === input.mine ? null
            : r.winner === input.mine ? "winner" : r.loser === input.mine ? "loser" : null,
        });
      });
      y += height + CARD_GAP;
    });

    if (ways.length > most) {
      note(`${most} of the ${ways.length} ways shown.`);
    }
  };

  if (input.clinch?.playoffs === "clinched") {
    say("In the playoffs no matter what.");

    if (input.clinch.bye === "clinched") {
      say("Has clinched a bye.");
    } else if (input.clinch.division === "clinched") {
      say("Has clinched the division.");
    }
  }

  if (input.clinch?.playoffs === "out") {
    say("Out of the playoffs no matter what.");
  }

  if (found && found.sure.length > 0) {
    items.push({ kind: "label", y, text: "in if any one of these happens" });
    y += LABEL;
    cards(found.sure, MOST_SURE);
    y += GAP - CARD_GAP;
  }

  if (found && found.onPoints.length > 0) {
    items.push({
      kind: "label", y, text: `in if these happen and ${team} is ahead on points`,
    });
    y += LABEL;
    cards(found.onPoints, MOST_ON_POINTS);
    y += GAP - CARD_GAP;
  }

  if (found && !found.sure.length && !found.onPoints.length) {
    say("No way in.");
  }

  if (!input.worked) {
    note("Too many games are left to list every way in.");
  }

  if (found && found.onPoints.length > 0 && found.pointsWith.length > 0) {
    note(pointsLine(input, found.pointsWith));
  }

  const tie = input.ties && tieLine(team, input.ties);

  if (tie) {
    note(tie);
  }

  const settled = input.clinch?.playoffs;

  return {
    width: WIDTH,
    height: y + FOOT + PAD - 16,
    title: input.league,
    subtitle: settled === "clinched" ? `${team} is in, week ${input.week}`
      : settled === "out" ? `${team} is out, week ${input.week}`
      : `how ${team} gets in, week ${input.week}`,
    footer: `${SITE} · from the table now and the games left`,
    items,
  };
}

/** every word the picture shows, in reading order, for tests */
export function scenariosText(layout: ScenariosPicture): string[] {
  const words = [layout.title, layout.subtitle];

  for (const item of layout.items) {
    if (item.kind === "result") {
      words.push(`${item.n ? "" : "and "}${item.winner} beats ${item.loser}`
        + (item.week ? ` (${item.week})` : ""));
    } else if (item.kind !== "card") {
      words.push(item.text);
    }
  }

  words.push(layout.footer);

  return words;
}

/** a run of words in a row, each its own weight and colour, from `x` */
function runOf(
  ctx: CanvasRenderingContext2D, parts: [string, string, string][], x: number, y: number,
  room: number,
) {
  let at = x;

  for (const [text, weight, colour] of parts) {
    ctx.font = weight + " 28px " + FONT;
    ctx.fillStyle = colour;

    const said = fitted(ctx, text, Math.max(40, x + room - at));

    ctx.fillText(said, at, y);
    at += ctx.measureText(said).width;
  }
}

export function paintScenarios(ctx: CanvasRenderingContext2D, layout: ScenariosPicture) {
  for (const item of layout.items) {
    ctx.textAlign = "left";

    if (item.kind === "say") {
      ctx.fillStyle = SHADES.ink;
      ctx.font = "700 30px " + FONT;
      ctx.fillText(fitted(ctx, item.text, RIGHT - LEFT), LEFT, item.y + 32);
    } else if (item.kind === "label") {
      ctx.fillStyle = SHADES.faint;
      ctx.font = "700 20px " + FONT;
      ctx.fillText(fitted(ctx, item.text.toUpperCase(), RIGHT - LEFT), LEFT, item.y + 24);
    } else if (item.kind === "card") {
      ctx.fillStyle = SHADES.panel;
      roundRect(ctx, PAD, item.y, layout.width - PAD * 2, item.height, 16);
      ctx.fill();
      ctx.strokeStyle = SHADES.edge;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (item.kind === "result") {
      const base = item.y + 31;

      if (item.n) {
        ctx.fillStyle = SHADES.faint;
        ctx.font = "700 24px " + FONT;
        ctx.fillText(item.n, LEFT, base);
      }

      // the team's own result in the colour the page outlines it in,
      // and your team in heavier type where the picture is about another
      const side = (
        name: string, own: boolean, yours: boolean, weight: string,
      ): [string, string, string] =>
        [name, yours ? "800" : weight, own ? (item.own === "win" ? SHADES.go : SHADES.no) : SHADES.ink];

      runOf(ctx, [
        ...(item.n ? [] : [["and ", "500", SHADES.muted] as [string, string, string]]),
        side(item.winner, item.own === "win", item.mine === "winner", "700"),
        [" beats ", "500", SHADES.muted],
        side(item.loser, item.own === "loss", item.mine === "loser", "600"),
      ], LEFT + 40, base, RIGHT - LEFT - 40 - (item.week ? 90 : 0));

      if (item.week) {
        ctx.textAlign = "right";
        ctx.fillStyle = SHADES.faint;
        ctx.font = "600 22px " + FONT;
        ctx.fillText(item.week, RIGHT, base);
      }
    } else {
      ctx.fillStyle = SHADES.muted;
      ctx.font = "500 22px " + FONT;
      ctx.fillText(fitted(ctx, item.text, RIGHT - LEFT), LEFT, item.y + 22);
    }
  }
}

export const shareScenarios = (layout: ScenariosPicture) =>
  sharePicture(layout, paintScenarios);
