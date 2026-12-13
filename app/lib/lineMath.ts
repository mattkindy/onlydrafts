/**
 * How a week's line adds up, so the sheet can show the sum rather than
 * only its answer.
 *
 * The line is a mix: our number, Sleeper's and ESPN's, each times its
 * share, with a quarterback's Sleeper number moved first by what it has
 * run high this season (src/features/sleeperBlend.ts has the shares and
 * why). Our number already carries the weather, which is the only one of
 * the three this site moves for it. A player the injury report leaves in
 * doubt is then marked down by his chance of playing. Every figure on
 * the row is already in this league's scoring, which moves each number
 * by the same share, so the sum holds in it.
 *
 * Rows the mix does not explain, a defence's, which is ours alone, or a
 * slate from before the build wrote its shares, are left to say less
 * rather than a sum that does not add up.
 */

import type { SlateMix, SlateRow } from "./slate.ts";

export type Source = "ours" | "sleeper" | "espn";

export interface LinePart {
  source: Source;
  /** the source's number for his week, in this league's scoring */
  points: number;
  /** points taken off before the mix, Sleeper's quarterback lean; negative adds */
  less: number;
  /** its share of the blend, zero to one */
  share: number;
  /** what it puts in the blend, to a tenth, the parts adding up to the blend */
  adds: number;
}

export interface LineMath {
  /**
   * mix: the three numbers (or two) times their shares.
   * ours: our number alone, where Sleeper has no line for him, or a row
   * built that way, a defence's.
   * benched: Sleeper lists him without a number, which means he is not
   * expected to play, so the line is nothing whatever the others say.
   */
  kind: "mix" | "ours" | "benched";
  parts: LinePart[];
  /** what the parts add up to, if he plays */
  blend: number;
  /** his chance of playing, where the report marked him down */
  chance?: number;
  /** the line the page shows, after the chance */
  line: number;
  /** what the forecast did to our number, where it did anything */
  weatherLift?: number;
  /** our number is the board's, since the weekly model has not seen him play */
  fromBoard: boolean;
}

/** how far the parts may come from the blend and still be the blend's sum */
const ADDS_UP = 0.15;

const tenth = (n: number) => Math.round(n * 10) / 10;

/**
 * Values to a tenth that add up to a total to a tenth, the remainder
 * going to the values rounding cost the most. Each part on the row was
 * rounded to a tenth before it was mixed, so rounding the products
 * separately can leave the sum a tenth off the line printed under it.
 */
export function apportion(values: number[], total: number): number[] {
  const tenths = values.map((v) => v * 10);
  const out = tenths.map(Math.floor);
  const order = tenths
    .map((v, i) => ({ i, cut: v - Math.floor(v) }))
    .sort((a, b) => b.cut - a.cut);
  let left = Math.round(total * 10) - out.reduce((a, b) => a + b, 0);

  for (let k = 0; left !== 0 && order.length; k++) {
    const at = left > 0 ? order[k % order.length]! : order[order.length - 1 - (k % order.length)]!;

    out[at.i]! += left > 0 ? 1 : -1;
    left += left > 0 ? -1 : 1;
  }

  return out.map((n) => n / 10);
}

/** the parts of a mixed line, before they are checked against the blend */
function partsOf(row: Pick<SlateRow, "ours" | "sleeper" | "espn" | "position">, mix: SlateMix) {
  const less = row.position === "QB" ? mix.qbOff : 0;
  const sleeper = row.sleeper!;

  return row.espn === undefined
    ? [
      { source: "ours" as const, points: row.ours, less: 0, share: Number((1 - mix.sleeperAlone).toFixed(4)) },
      { source: "sleeper" as const, points: sleeper, less, share: mix.sleeperAlone },
    ]
    : [
      { source: "ours" as const, points: row.ours, less: 0, share: mix.ours },
      { source: "sleeper" as const, points: sleeper, less, share: mix.sleeper },
      { source: "espn" as const, points: row.espn, less: 0, share: mix.espn },
    ];
}

export function lineMathOf(row: SlateRow | undefined, mix: SlateMix | undefined): LineMath | null {
  if (!row || row.bye || row.ruledOut) {
    return null;
  }

  // the sum is of his week if he plays; the chance comes after it
  const base = row.full ? { ...row, ...row.full } : row;
  const chance = row.playChance !== undefined && row.playChance > 0 && row.playChance < 1
    ? row.playChance
    : undefined;
  const common = {
    ...(chance !== undefined ? { chance } : {}),
    line: row.blend,
    ...(row.weatherLift !== undefined && Math.abs(1 - row.weatherLift) >= 0.01
      ? { weatherLift: row.weatherLift }
      : {}),
    fromBoard: row.lineFrom === "board",
  };
  const alone = (): LineMath => ({
    kind: "ours",
    parts: [{ source: "ours", points: base.ours, less: 0, share: 1, adds: tenth(base.ours) }],
    blend: base.blend,
    ...common,
  });

  if (base.sleeper === 0 && base.blend === 0) {
    return { kind: "benched", parts: [], blend: 0, ...common };
  }

  if (base.sleeper === null) {
    return Math.abs(base.blend - base.ours) <= ADDS_UP ? alone() : null;
  }

  if (!mix) {
    return null;
  }

  const raw = partsOf(base, mix);
  const sum = raw.reduce((total, p) => total + p.share * (p.points - p.less), 0);

  if (Math.abs(sum - base.blend) > ADDS_UP) {
    // a row the build did not mix, a defence's, is ours alone
    return Math.abs(base.blend - base.ours) <= 0.05 ? alone() : null;
  }

  const adds = apportion(raw.map((p) => p.share * (p.points - p.less)), base.blend);

  return {
    kind: "mix",
    parts: raw.map((p, i) => ({ ...p, adds: adds[i]! })),
    blend: base.blend,
    ...common,
  };
}
