/**
 * A scan for where a line misses: one signal's pull on the miss inside
 * one slice of the rows, with an error that respects the weeks, and a
 * correction for having looked in many places.
 *
 * A pooled test can hide an effect that lives in one slice, and a scan of
 * many slices will always find something by chance. So every slope here
 * comes with a standard error taken by leaving out one cluster at a time
 * (a week's rows rise and fall together, so the week is the cluster), and
 * the whole scan is passed through Benjamini and Hochberg's step-up rule,
 * which holds the share of false finds among the finds to a chosen rate.
 */

export interface Observation {
  x: number;
  y: number;
  /** rows that move together, a week of a season here */
  cluster: string;
}

export interface Effect {
  /** change in y for one unit of x */
  slope: number;
  /** standard error from leaving out one cluster at a time */
  se: number;
  /** slope over its standard error */
  z: number;
  /** two-sided chance of a z this large with no effect */
  p: number;
  n: number;
  clusters: number;
}

interface Sums {
  n: number;
  x: number;
  y: number;
  xx: number;
  xy: number;
}

const slopeOf = (s: Sums): number => {
  const sxx = s.xx - (s.x * s.x) / s.n;

  return sxx > 0 ? (s.xy - (s.x * s.y) / s.n) / sxx : NaN;
};

/** the standard normal's upper tail, by Abramowitz and Stegun 26.2.17 */
function upperTail(z: number): number {
  const t = 1 / (1 + 0.2316419 * z);
  const poly = t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));

  return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI) * poly;
}

export function twoSidedP(z: number): number {
  return Number.isFinite(z) ? Math.min(1, 2 * upperTail(Math.abs(z))) : NaN;
}

/**
 * The least squares slope of y on x, and its standard error from the
 * jackknife over clusters. NaN all round with fewer than three clusters or
 * no spread in x.
 */
export function clusteredSlope(observations: Observation[]): Effect {
  const by = new Map<string, Sums>();
  const all: Sums = { n: 0, x: 0, y: 0, xx: 0, xy: 0 };

  for (const o of observations) {
    if (!by.has(o.cluster)) {
      by.set(o.cluster, { n: 0, x: 0, y: 0, xx: 0, xy: 0 });
    }

    for (const s of [by.get(o.cluster)!, all]) {
      s.n++;
      s.x += o.x;
      s.y += o.y;
      s.xx += o.x * o.x;
      s.xy += o.x * o.y;
    }
  }

  const slope = slopeOf(all);
  const clusters = by.size;
  const none: Effect = { slope, se: NaN, z: NaN, p: NaN, n: all.n, clusters };

  if (clusters < 3 || !Number.isFinite(slope)) {
    return none;
  }

  const left = [...by.values()].map((c) => slopeOf({
    n: all.n - c.n, x: all.x - c.x, y: all.y - c.y, xx: all.xx - c.xx, xy: all.xy - c.xy,
  }));

  if (left.some((s) => !Number.isFinite(s))) {
    return none;
  }

  const centre = left.reduce((a, b) => a + b, 0) / clusters;
  const se = Math.sqrt(((clusters - 1) / clusters) * left.reduce((a, s) => a + (s - centre) ** 2, 0));
  const z = se > 0 ? slope / se : NaN;

  return { slope, se, z, p: twoSidedP(z), n: all.n, clusters };
}

/**
 * Benjamini and Hochberg's adjusted p for each test: the smallest rate of
 * false finds at which that test would still be called a find. A NaN p
 * stays NaN and does not count as a test.
 */
export function adjustedP(ps: readonly number[]): number[] {
  const order = ps
    .map((p, i) => ({ p, i }))
    .filter((e) => Number.isFinite(e.p))
    .sort((a, b) => a.p - b.p);
  const m = order.length;
  const out = ps.map(() => NaN);
  let running = 1;

  for (let rank = m; rank >= 1; rank--) {
    const { p, i } = order[rank - 1]!;

    running = Math.min(running, (p * m) / rank);
    out[i] = running;
  }

  return out;
}
