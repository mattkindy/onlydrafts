/**
 * The week in review as one tall PNG, next to the week of cards.
 *
 * The ground, the header, and the footer come from the share image, so a
 * report pasted into the chat is recognisably from the same app. Rows go
 * two to a line and each one is four short pieces, because the phone that
 * reads it in the chat is about four hundred points wide. The little bars
 * are worked out here rather than in the canvas, so the card on the page
 * and the picture put them in the same place.
 */

import {
  fitted, FONT, PAD, HEAD, FOOT, roundRect, sharePicture, SHADES,
  SITE, WIDTH, type Picture,
} from "./shareImage.ts";
import { scoredSays } from "./scoring.ts";
import { pointsOf, weekAtNormal, type Spread } from "./spread.ts";
import {
  AWARD_SAYS, ordinalOf, quantileSays,
  type Award, type PlayerNote, type Report, type Scorer, type SideScore,
  type WaiverTeam,
} from "./weekReport.ts";

/** green for a good week, red for a bad one, plain for the rest */
export type Tone = "up" | "down" | "flat";

/** every mark on a spread bar, as a share of the bar's width */
export interface SpreadBar {
  q1: number;
  q3: number;
  mid: number;
  /** where his points landed, which is the dot */
  at: number;
  /** and whether they landed outside the spread altogether */
  beyond: boolean;
}

/**
 * His floor to his ceiling across the whole bar, with the middle half and
 * the median marked, and his points as a dot. A week outside the spread
 * stretches the bar rather than running off the end of it.
 */
export function spreadBarOf(spread: Spread, points: number): SpreadBar {
  const low = Math.min(spread.low, points);
  const high = Math.max(spread.high, points);
  const span = Math.max(high - low, 0.01);
  const share = (n: number) => (n - low) / span;

  return {
    q1: share(spread.q1),
    q3: share(spread.q3),
    mid: share(spread.mid),
    at: share(points),
    beyond: points < spread.low || points > spread.high,
  };
}

/** how far into each tail the curve is drawn, in normals */
const CURVE_FAR = 3.2;

/** how many points the outline is drawn from */
const CURVE_STEPS = 72;

/** how many samples either side the density is averaged over */
const CURVE_SMOOTH = 5;

const normalPdf = (z: number) => Math.exp(-(z * z) / 2) / Math.sqrt(2 * Math.PI);

export interface Curve {
  /** the outline left to right, each point a share of the box it fills */
  line: [number, number][];
  /** where his week landed across that same box */
  at: number;
  /** whether it landed above the middle of the curve rather than below */
  high: boolean;
  /** and where the middle of the curve itself sits, which was the line */
  mid: number;
}

/**
 * One player's week against the shape of every week he could have had.
 *
 * The five shipped figures are his distribution turned inside out, so
 * stepping a normal across them and asking how far the points move per
 * step gives the density back: where a step barely moves the points,
 * the weeks pile up. His own week goes on the same axis, and the sliver
 * of curve past it is the odds of a week that big.
 */
export function curveOf(spread: Spread, points: number): Curve {
  const shipped = pointsOf(spread);
  const step = (CURVE_FAR * 2) / CURVE_STEPS;
  const zs = Array.from(
    { length: CURVE_STEPS + 1 }, (_, i) => -CURVE_FAR + i * step);
  const xs = zs.map((z) => weekAtNormal(shipped, z));
  const tall = xs.map((_, i) => {
    const under = Math.max(0, i - 1);
    const over = Math.min(xs.length - 1, i + 1);
    const across = Math.max(xs[over]! - xs[under]!, 1e-6);

    return normalPdf(zs[i]!) * ((over - under) * step) / across;
  });

  // the five figures are joined by straight lines, so the density they
  // give back is four flat steps. Averaging over a short window turns
  // the staircase into the curve the steps are standing in for.
  const smooth = tall.map((_, i) => {
    const from = Math.max(0, i - CURVE_SMOOTH);
    const to = Math.min(tall.length - 1, i + CURVE_SMOOTH);

    return tall.slice(from, to + 1).reduce((sum, n) => sum + n, 0)
      / (to - from + 1);
  });

  const left = Math.min(xs[0]!, points);
  const span = Math.max(Math.max(xs.at(-1)!, points) - left, 0.01);
  const most = Math.max(...smooth);
  const share = (x: number) => (x - left) / span;

  return {
    line: xs.map((x, i) => [share(x), smooth[i]! / most]),
    at: share(points),
    high: points > spread.mid,
    mid: share(spread.mid),
  };
}

/** what one row draws beside its figures, where a picture says anything */
export type RowChart =
  | { kind: "spread"; bar: SpreadBar }
  | { kind: "curve"; curve: Curve }
  | { kind: "fill"; fill: number; won: boolean | null };

export interface ReportRow {
  /** what the row is for, above the name */
  label: string;
  /** whose row it is */
  head: string;
  /** the number, against the right hand edge of its column */
  figure: string;
  /**
   * The short line underneath. A line break splits it in two in the
   * picture, where a column is too narrow for all of it, and the page
   * reads the two parts as one line.
   */
  foot: string;
  /**
   * The break in the foot only fits it to a column of the picture, so the
   * page joins the two halves with a space, not a dot: a sentence broken
   * at its middle is still one sentence.
   */
  soft?: boolean;
  tone: Tone;
  chart?: RowChart;
  /** across the whole card, where its line would not fit in a column */
  wide?: boolean;
  /** one player of a lineup, which the page sets a line to a player */
  lineup?: boolean;
}

/** where a row sits across its card */
export type Place = "left" | "right" | "wide";

/** the foot as one line, for the page and for reading the picture back */
export const footLine = (row: ReportRow) =>
  row.foot.split("\n").join(row.soft ? " " : " · ");

/** one team's bar on the scores strip */
export interface ScoreBar extends SideScore {
  /** its points as a share of the biggest week, and the same for its best */
  fill: number;
  most: number;
}

export interface ScoresBlock {
  kind: "scores";
  title: string;
  bars: ScoreBar[];
  /** the middle of the week, as a share of the widest bar */
  median: number;
  /** and what that middle was */
  middle: string;
  y: number;
  height: number;
}

export interface RowsBlock {
  kind: "rows";
  title: string;
  rows: ReportRow[];
  /** one row to a line, across the whole card, for the week's headline */
  wide: boolean;
  /** where each row starts under the title, since a chart needs more room */
  tops: number[];
  /** and where it sits across the card */
  places: Place[];
  y: number;
  height: number;
}

export type ReportBlock = RowsBlock | ScoresBlock;

export interface ReportLayout extends Picture {
  /** said when the week is not over yet */
  note: string | null;
  blocks: ReportBlock[];
}

// room to breathe: a recap is read on a phone, a block at a time
const GAP = 36;
/** from a block's top to its first row, the title in between */
const BLOCK_TITLE = 70;
/** inside a block, at its sides and under its last row */
const BLOCK_PAD = 32;
const STRIP_ROW = 54;

/*
 * A row's type, and where each line of it sits under the row's top. The
 * lines of one row sit close, and rows sit well apart, so a label reads
 * as the start of its own row rather than the end of the one above.
 */
const LABEL_SIZE = 20;
const NAME_SIZE = 30;
/** the week's headline is set larger */
const HERO_SIZE = 46;
const FOOT_SIZE = 21;
/** the label's baseline */
const LABEL_AT = 20;
/** between the label and the top of the name */
const OVER_NAME = 12;
/** a name's baseline to its foot's, more under a bigger name, and one foot line to the next */
const nameToFoot = (size: number) => Math.round(size * 0.35) + 20;
const FOOT_LINE = 27;
/** how far type reaches under its baseline */
const DESCENT = 6;
/** from the last line of a row's words to the top of its chart */
const TO_CHART = 18;
/** between the bottom of one row and the top of the next */
const ROW_GAP = 44;
/** the note on a week still being played, under the subtitle */
const NOTE_ROOM = 44;

/** a green award is one you would want, a red one is not */
const AWARD_TONE: Record<Award, Tone> = {
  highest: "up",
  lowest: "down",
  blowout: "up",
  closest: "flat",
  lucky: "flat",
  unlucky: "down",
  stolen: "up",
  choke: "down",
  beater: "up",
  shortfall: "down",
  bench: "down",
  manager: "up",
  swap: "down",
};

const spreadChart = (note: PlayerNote): RowChart =>
  ({ kind: "spread", bar: spreadBarOf(note.spread, note.points) });

const noteRow = (label: string, note: PlayerNote, tone: Tone): ReportRow => ({
  label,
  head: note.name,
  figure: scoredSays(note.points),
  // in two lines, since in a column the whole of it would be cut short
  foot: `${note.owner}\nproj ${note.line.toFixed(1)} · ${quantileSays(note.quantile)}`,
  tone,
  chart: spreadChart(note),
});

const scorerRow = (label: string, his: Scorer, tone: Tone): ReportRow => ({
  label,
  head: his.name,
  figure: scoredSays(his.points),
  foot: his.owner,
  tone,
});

/** how tall each chart is drawn */
const CHART_TALL: Record<RowChart["kind"], number> = {
  spread: 14,
  curve: 120,
  fill: 14,
};

interface RowLines {
  /** the name's size, and the baselines of the name and each foot line */
  size: number;
  name: number;
  feet: number[];
  /** the top of the chart, where there is one */
  chart: number | null;
  /** where the row's ink ends */
  bottom: number;
}

/** where every line of a row sits under its top, for laying it out and drawing it */
export function linesOf(row: ReportRow): RowLines {
  const size = row.chart?.kind === "curve" ? HERO_SIZE : NAME_SIZE;
  const name = LABEL_AT + OVER_NAME + size;
  const feet = (row.foot ? row.foot.split("\n") : [])
    .map((_, at) => name + nameToFoot(size) + at * FOOT_LINE);
  const words = (feet[feet.length - 1] ?? name) + DESCENT;
  const chart = row.chart ? words + TO_CHART : null;

  return {
    size,
    name,
    feet,
    chart,
    bottom: chart === null ? words : chart + CHART_TALL[row.chart!.kind],
  };
}

/** a row and the gap under it */
const rowHeight = (row: ReportRow) => linesOf(row).bottom + ROW_GAP;

/**
 * Where each row starts under its block's title, and where it sits.
 *
 * Rows go two to a line unless the block or the row is wide, and a line
 * is as tall as the taller of its two, so a spread bar next to a plain
 * row does not run into the line below.
 */
function rowTops(
  rows: ReportRow[], wide: boolean,
): { tops: number[]; places: Place[]; height: number } {
  const tops: number[] = [];
  const places: Place[] = [];
  let height = 0;

  for (let at = 0; at < rows.length;) {
    const row = rows[at]!;
    const next = rows[at + 1];

    if (wide || row.wide) {
      tops.push(height);
      places.push("wide");
      height += rowHeight(row);
      at += 1;
    } else if (next && !next.wide) {
      tops.push(height, height);
      places.push("left", "right");
      height += Math.max(rowHeight(row), rowHeight(next));
      at += 2;
    } else {
      tops.push(height);
      places.push("left");
      height += rowHeight(row);
      at += 1;
    }
  }

  return { tops, places, height };
}

function rowsBlock(
  title: string, rows: ReportRow[], y: number, wide = false,
): RowsBlock {
  const { tops, places, height } = rowTops(rows, wide);

  return {
    kind: "rows",
    title,
    rows,
    wide,
    tops,
    places,
    y,
    // the last row's gap gives way to the block's own padding
    height: BLOCK_TITLE + height - ROW_GAP + BLOCK_PAD,
  };
}

function scoresBlock(report: Report, y: number): ScoresBlock {
  const most = Math.max(...report.scores.map((s) => Math.max(s.points, s.best)));
  const share = (n: number) => (most > 0 ? n / most : 0);

  return {
    kind: "scores",
    title: "scores",
    bars: report.scores.map((side) => ({
      ...side,
      fill: share(side.points),
      most: share(side.best),
    })),
    median: share(report.median),
    middle: scoredSays(report.median),
    y,
    height: BLOCK_TITLE + report.scores.length * STRIP_ROW + BLOCK_PAD - 14,
  };
}

const positionRows = (report: Report): ReportRow[] =>
  report.positions.flatMap((pick) => [
    ...(pick.over ? [noteRow(pick.position + " best", pick.over, "up")] : []),
    ...(pick.under
      ? [noteRow(pick.position + " worst", pick.under, "down")]
      : []),
  ]);

/** how many characters of a foot fit across half the card */
const COLUMN_CHARS = 34;

/**
 * A foot too long for a column, broken in two at the space nearest its
 * middle, so it reads whole rather than cut short.
 */
export function inTwo(foot: string, fits = COLUMN_CHARS): string {
  if (foot.length <= fits) {
    return foot;
  }

  const middle = foot.length / 2;
  let best = -1;

  for (let at = foot.indexOf(" "); at >= 0; at = foot.indexOf(" ", at + 1)) {
    if (best < 0 || Math.abs(at - middle) < Math.abs(best - middle)) {
      best = at;
    }
  }

  return best < 0 ? foot : foot.slice(0, best) + "\n" + foot.slice(best + 1);
}

const awardRows = (report: Report): ReportRow[] =>
  report.awards
    // the manager of the week is already at the top of the report
    .filter((given) => given !== report.manager)
    .map((given) => ({
      label: AWARD_SAYS[given.award],
      head: given.owner,
      figure: given.figure,
      // a chance bar's row is across the card, and the rest share a line
      foot: given.fill === undefined ? inTwo(given.note ?? "") : given.note ?? "",
      soft: given.fill === undefined,
      tone: AWARD_TONE[given.award],
      ...(given.fill === undefined
        ? {}
        : {
          // a chance bar's row has a sentence for a foot, so it takes the card
          wide: true,
          chart: {
            kind: "fill", fill: given.fill, won: given.won ?? null,
          } as RowChart,
        }),
    }));

const zeroRows = (report: Report): ReportRow[] =>
  report.zeroes.map((its) => ({
    label: its.owner,
    head: its.names.join(", "),
    // a count only says anything when a manager started more than one
    figure: its.names.length > 1 ? String(its.names.length) : "",
    foot: "",
    tone: "down" as Tone,
  }));

/** a pickup who let his team down: under his line, or over a big week on the bench */
const pickupRows = (report: Report): ReportRow[] =>
  report.pickups.map((its) => ({
    label: `${its.owner} pickup`,
    head: its.name,
    figure: scoredSays(its.points),
    foot: its.benched
      ? inTwo(`started over ${its.benched.name}, who scored ${scoredSays(its.benched.points)}`)
      : `proj ${its.line.toFixed(1)} · ${quantileSays(its.quantile)}`,
    soft: Boolean(its.benched),
    tone: "down" as Tone,
  }));

const stackRows = (report: Report): ReportRow[] =>
  report.stack
    ? [{
      label: report.stack.team + " stack",
      head: report.stack.names[0],
      figure: scoredSays(report.stack.points),
      foot: `with ${report.stack.names[1]}, ${report.stack.owner}`,
      tone: "up" as Tone,
    }]
    : [];

/** what the report calls a flex slot, the one beside it saying who filled it */
const SLOT_SAYS: Record<string, string> = {
  SUPER_FLEX: "SUPERFLEX", WRRB_FLEX: "FLEX", REC_FLEX: "FLEX",
};

/** where the waiver team's points would have put it among the week's scores */
const placeSays = (team: WaiverTeam) =>
  team.place === 1 ? "top score"
  : team.place > team.sides ? "lowest score"
  : `${ordinalOf(team.place)} highest score`;

/** you against the waiver team, then the waiver team against who you played */
function againstYou(team: WaiverTeam): ReportRow | null {
  const you = team.you;

  if (!you) {
    return null;
  }

  const gap = you.points - team.points;
  const them = you.against;
  const edge = Math.sign(team.points - them.points);
  // "too" where it does to them what it did to you
  const too = edge !== 0 && edge === Math.sign(-gap) ? " too" : "";

  return {
    label: "you",
    head: you.owner,
    figure: scoredSays(you.points),
    foot: [
      gap < 0 ? `waivers beat you by ${scoredSays(-gap)}`
      : gap > 0 ? `you beat waivers by ${scoredSays(gap)}`
      : "you tie waivers",
      (edge > 0 ? "they beat " : edge < 0 ? "they lose to " : "they tie ") +
        them.owner + too,
    // two lines in the picture, where a long team name would run off the card
    ].join("\n"),
    tone: gap >= 0 ? "up" : "down",
    wide: true,
  };
}

/** the best lineup off the waiver wire, how it would have done, and who was in it */
const waiverRows = (report: Report): ReportRow[] => {
  const team = report.waiverTeam;

  if (!team) {
    return [];
  }

  const you = againstYou(team);

  return [
    {
      label: "best lineup",
      head: placeSays(team),
      figure: scoredSays(team.points),
      foot: "",
      tone: "up",
      wide: true,
    },
    ...(you ? [you] : []),
    ...team.starters.map((his): ReportRow => ({
      label: SLOT_SAYS[his.slot] ?? his.slot,
      head: his.name,
      figure: scoredSays(his.points),
      foot: his.slot === his.position ? "" : his.position,
      tone: "flat",
      lineup: true,
    })),
  ];
};

/** the one row that gets the whole width and the curve behind it */
const heroRows = (report: Report): ReportRow[] =>
  report.player
    ? [{
      ...noteRow("player of the week", report.player, "up"),
      chart: {
        kind: "curve" as const,
        curve: curveOf(report.player.spread, report.player.points),
      },
    }]
    : [];

const leadRows = (report: Report): ReportRow[] => [
  ...(report.manager
    ? [{
      label: "manager of the week",
      head: report.manager.owner,
      figure: report.manager.figure,
      foot: report.manager.note ?? "",
      tone: "up" as Tone,
    }]
    : []),
];

/** how much of the week is in, for one somebody is still playing */
const noteFor = (report: Report) =>
  report.provisional
    ? `${report.games - report.finished} ${report.games - report.finished === 1 ? "game" : "games"} still going, numbers will move`
    : null;

export function layoutReport(report: Report): ReportLayout {
  const note = noteFor(report);
  let y = HEAD + (note ? NOTE_ROOM : 0);
  const blocks: ReportBlock[] = [];
  const put = (block: ReportBlock) => {
    blocks.push(block);
    y += block.height + GAP;
  };
  const rows = (title: string, its: ReportRow[], wide = false) => {
    if (!its.length) {
      return;
    }

    put(rowsBlock(title, its, y, wide));
  };

  rows("headliners", [...heroRows(report), ...leadRows(report)], true);

  if (report.scores.length) {
    put(scoresBlock(report, y));
  }

  rows("best from the waiver wire", waiverRows(report));

  rows("awards", awardRows(report));
  rows("best and worst by position", positionRows(report));
  rows(
    "best on the bench",
    report.benched.map((his) => scorerRow(his.position, his, "flat")),
  );
  rows("goose eggs", zeroRows(report));
  rows("waiver pickups that hurt", pickupRows(report));
  rows("best stack", stackRows(report));

  return {
    width: WIDTH,
    height: y - (blocks.length ? GAP : 0) + FOOT,
    title: report.league,
    subtitle: `week ${report.week} recap`,
    footer: SITE,
    note,
    blocks,
  };
}

/** every word the picture shows, in reading order, for tests */
export function reportTextOf(layout: ReportLayout): string[] {
  const words = [layout.title, layout.subtitle];

  if (layout.note) {
    words.push(layout.note);
  }

  for (const block of layout.blocks) {
    words.push(block.title);

    if (block.kind === "scores") {
      words.push(...block.bars.flatMap(
        (bar) => [bar.owner, scoredSays(bar.points)]));
      words.push("median " + block.middle);

      continue;
    }

    for (const row of block.rows) {
      words.push(row.label, row.head, row.figure, footLine(row));
    }
  }

  words.push(layout.footer);

  return words;
}

const TONES: Record<Tone, string> = {
  up: SHADES.go,
  down: SHADES.no,
  flat: SHADES.ink,
};

const BAR = 12;
const DOT = 9;

/*
 * The picture's own greys, lighter than the page's: a picture is seen
 * small and often in a bright room, so every word clears 7:1 against
 * the panel, and every bar 3:1 against its track.
 */
const LABEL = "#A3ADBC";
const FOOT_INK = "#BCC4CF";
const TITLE = SHADES.ink;
const TRACK = "#38424F";
const BENCHED = "#5A6678";
const TICK = "#D5DBE4";
const CURVE_EDGE = "#7A8597";

/** the middle half of a spread, clear of its track */
const MIDDLE = "#47A574";

function drawSpread(
  ctx: CanvasRenderingContext2D, bar: SpreadBar,
  left: number, width: number, top: number,
) {
  // the dot is kept clear of the ends, so a week outside the spread is
  // still a dot on the bar rather than half of one past it
  const at = (share: number) => left + DOT + share * (width - DOT * 2);

  ctx.fillStyle = TRACK;
  roundRect(ctx, left, top, width, BAR, BAR / 2);
  ctx.fill();

  ctx.fillStyle = MIDDLE;
  ctx.fillRect(at(bar.q1), top, Math.max(2, at(bar.q3) - at(bar.q1)), BAR);

  ctx.fillStyle = TICK;
  ctx.fillRect(at(bar.mid) - 1, top - 3, 3, BAR + 6);

  ctx.beginPath();
  ctx.arc(at(bar.at), top + BAR / 2, DOT, 0, Math.PI * 2);
  ctx.fillStyle = bar.beyond ? SHADES.mark : SHADES.ink;
  ctx.fill();
}

/** how tall the curve is drawn, under the row's own three lines */
const CURVE_TALL = 120;

/**
 * The curve, with the part past his week filled in his colour.
 *
 * That filled sliver is the odds the row says in words, so it is drawn
 * over the rest rather than beside it, and the line down from his week
 * is where the two meet.
 */
function drawCurve(
  ctx: CanvasRenderingContext2D, curve: Curve,
  left: number, width: number, top: number,
) {
  const foot = top + CURVE_TALL;
  const at = (point: [number, number]): [number, number] =>
    [left + point[0] * width, foot - point[1] * (CURVE_TALL - 8)];
  const outline = () => {
    ctx.beginPath();
    ctx.moveTo(left, foot);

    for (const point of curve.line) {
      ctx.lineTo(...at(point));
    }

    ctx.lineTo(left + width, foot);
    ctx.closePath();
  };

  outline();
  ctx.fillStyle = TRACK;
  ctx.fill();

  const edge = left + curve.at * width;

  ctx.save();
  ctx.beginPath();
  ctx.rect(
    curve.high ? edge : left, top,
    curve.high ? left + width - edge : edge - left, CURVE_TALL);
  ctx.clip();
  outline();
  ctx.fillStyle = curve.high ? SHADES.go : SHADES.no;
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = CURVE_EDGE;
  ctx.lineWidth = 2;
  ctx.beginPath();

  for (const [i, point] of curve.line.entries()) {
    const to = at(point);

    if (i === 0) {
      ctx.moveTo(...to);

      continue;
    }

    ctx.lineTo(...to);
  }

  ctx.stroke();

  // where the line had him, so the gap to where he landed is the story
  ctx.strokeStyle = LABEL;
  ctx.setLineDash([4, 5]);
  ctx.beginPath();
  ctx.moveTo(left + curve.mid * width, top + 20);
  ctx.lineTo(left + curve.mid * width, foot);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = curve.high ? SHADES.go : SHADES.no;
  ctx.fillRect(edge - 2, top, 4, CURVE_TALL);
}

function drawFill(
  ctx: CanvasRenderingContext2D, chart: { fill: number; won: boolean | null },
  left: number, width: number, top: number,
) {
  ctx.fillStyle = TRACK;
  roundRect(ctx, left, top, width, BAR, BAR / 2);
  ctx.fill();

  ctx.fillStyle = chart.won === false ? SHADES.no : SHADES.go;
  roundRect(
    ctx, left, top,
    Math.max(4, Math.min(1, Math.max(0, chart.fill)) * width), BAR, BAR / 2);
  ctx.fill();

  if (chart.won === null) {
    return;
  }

  // the tick says who actually won it, which is the whole point of the bar
  ctx.fillStyle = SHADES.ink;
  ctx.fillRect(chart.won ? left + width - 4 : left, top - 4, 4, BAR + 8);
}

const CHARTS: Record<
  RowChart["kind"],
  (
    ctx: CanvasRenderingContext2D, chart: RowChart,
    left: number, width: number, top: number,
  ) => void
> = {
  spread: (ctx, chart, left, width, top) => {
    if (chart.kind === "spread") {
      drawSpread(ctx, chart.bar, left, width, top);
    }
  },
  curve: (ctx, chart, left, width, top) => {
    if (chart.kind === "curve") {
      drawCurve(ctx, chart.curve, left, width, top);
    }
  },
  fill: (ctx, chart, left, width, top) => {
    if (chart.kind === "fill") {
      drawFill(ctx, chart, left, width, top);
    }
  },
};

function drawRow(
  ctx: CanvasRenderingContext2D, row: ReportRow,
  left: number, width: number, top: number,
) {
  const right = left + width;
  const lines = linesOf(row);

  ctx.textAlign = "left";
  ctx.fillStyle = LABEL;
  ctx.font = `700 ${LABEL_SIZE}px ` + FONT;
  ctx.fillText(fitted(ctx, row.label, width), left, top + LABEL_AT);

  ctx.fillStyle = SHADES.ink;
  ctx.font = `800 ${lines.size}px ` + FONT;

  const figure = ctx.measureText(row.figure).width;

  ctx.font = `700 ${lines.size}px ` + FONT;
  ctx.fillText(fitted(ctx, row.head, width - figure - 18), left, top + lines.name);

  ctx.textAlign = "right";
  ctx.fillStyle = TONES[row.tone];
  ctx.font = `800 ${lines.size}px ` + FONT;
  ctx.fillText(row.figure, right, top + lines.name);

  ctx.textAlign = "left";
  ctx.fillStyle = FOOT_INK;
  ctx.font = `500 ${FOOT_SIZE}px ` + FONT;
  row.foot.split("\n").forEach((foot, at) => {
    ctx.fillText(fitted(ctx, foot, width), left, top + lines.feet[at]!);
  });

  if (row.chart && lines.chart !== null) {
    CHARTS[row.chart.kind](ctx, row.chart, left, width, top + lines.chart);
  }
}

function drawScores(ctx: CanvasRenderingContext2D, block: ScoresBlock) {
  const left = PAD + BLOCK_PAD;
  const width = WIDTH - PAD * 2 - BLOCK_PAD * 2;
  const named = 250;
  const figures = 130;
  const bars = width - named - figures;

  block.bars.forEach((bar, at) => {
    const top = block.y + BLOCK_TITLE + at * STRIP_ROW;

    ctx.textAlign = "left";
    ctx.fillStyle = SHADES.ink;
    ctx.font = "700 25px " + FONT;
    ctx.fillText(fitted(ctx, bar.owner, named - 16), left, top + 30);

    const barLeft = left + named;

    ctx.fillStyle = TRACK;
    roundRect(ctx, barLeft, top + 14, bars, BAR, BAR / 2);
    ctx.fill();

    // the paler end is what his bench would have added
    ctx.fillStyle = BENCHED;
    roundRect(ctx, barLeft, top + 14, Math.max(4, bar.most * bars), BAR, BAR / 2);
    ctx.fill();

    ctx.fillStyle = bar.won ? SHADES.go : SHADES.muted;
    roundRect(ctx, barLeft, top + 14, Math.max(4, bar.fill * bars), BAR, BAR / 2);
    ctx.fill();

    ctx.fillStyle = SHADES.mark;
    ctx.fillRect(barLeft + block.median * bars - 1, top + 9, 3, BAR + 10);

    ctx.textAlign = "right";
    ctx.fillStyle = SHADES.ink;
    ctx.font = "700 25px " + FONT;
    ctx.fillText(scoredSays(bar.points), left + width, top + 30);
  });
}

export function paintReport(
  ctx: CanvasRenderingContext2D, layout: ReportLayout,
) {
  if (layout.note) {
    ctx.textAlign = "left";
    ctx.fillStyle = SHADES.mark;
    ctx.font = "600 24px " + FONT;
    // under the subtitle, with its own line of room, never on top of it
    ctx.fillText(layout.note, PAD, HEAD + 6);
  }

  const width = layout.width - PAD * 2;
  const column = (width - BLOCK_PAD * 2 - GAP) / 2;

  for (const block of layout.blocks) {
    ctx.fillStyle = SHADES.panel;
    roundRect(ctx, PAD, block.y, width, block.height, 18);
    ctx.fill();
    ctx.strokeStyle = SHADES.edge;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = TITLE;
    ctx.font = "800 27px " + FONT;
    ctx.fillText(block.title, PAD + BLOCK_PAD, block.y + 46);

    if (block.kind === "scores") {
      drawScores(ctx, block);

      continue;
    }

    block.rows.forEach((row, at) => {
      const place = block.places[at] ?? "wide";
      const left = PAD + BLOCK_PAD + (place === "right" ? column + GAP : 0);
      const across = place === "wide" ? width - BLOCK_PAD * 2 : column;

      drawRow(ctx, row, left, across, block.y + BLOCK_TITLE + block.tops[at]!);
    });
  }
}

export const shareReport = (layout: ReportLayout) =>
  sharePicture(layout, paintReport);
