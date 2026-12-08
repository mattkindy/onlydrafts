/**
 * Playoff scenarios in the shortest form: from every way the games left
 * can go, the fewest results that settle something, the way a league's
 * own page says "in with a win, or with a loss and a Kaifeng loss".
 *
 * A way is a number whose bit k says game k's first team won. A scenario
 * is a cube over those bits: `fixed` holds the games it names and `value`
 * which way each went; a game it does not name can go either way. The
 * cubes are the prime implicants of the ways that settle it, merged the
 * Quine-McCluskey way, and the fewest that cover every such way are kept,
 * picked greedily, the most ways first and then the fewest results.
 */

export interface Cube {
  /** the games the scenario names, as bits */
  fixed: number;
  /** for each named game, whether its first team won */
  value: number;
}

/**
 * The shortest scenarios that cover every way in `on`. A way in `either`
 * may be swallowed by a scenario or not, which lets a scenario name fewer
 * results: a way already settled some other way does no harm inside one.
 */
export function scenariosOf(on: number[], games: number, either: number[] = []): Cube[] {
  if (!on.length) {
    return [];
  }

  const all = (1 << games) - 1;
  // every cube is held as its free bits and its value, value zero on the free bits
  let level = new Map<number, Cube>();
  const keyOf = (c: Cube) => c.fixed * (all + 1) + c.value;

  for (const way of [...on, ...either]) {
    const c = { fixed: all, value: way };

    level.set(keyOf(c), c);
  }

  const primes: Cube[] = [];

  while (level.size) {
    const next = new Map<number, Cube>();
    const merged = new Set<number>();

    for (const [key, c] of level) {
      for (let bit = 0; bit < games; bit++) {
        const b = 1 << bit;

        if (!(c.fixed & b) || (c.value & b)) {
          continue;
        }

        // its partner differs only in this game, which it won
        const partner = keyOf({ fixed: c.fixed, value: c.value | b });

        if (level.has(partner)) {
          const up = { fixed: c.fixed & ~b, value: c.value };

          next.set(keyOf(up), up);
          merged.add(key);
          merged.add(partner);
        }
      }
    }

    for (const [key, c] of level) {
      if (!merged.has(key)) {
        primes.push(c);
      }
    }

    level = next;
  }

  const covers = (c: Cube, way: number) => (way & c.fixed) === c.value;
  const named = (c: Cube) => bitsIn(c.fixed);
  let left = new Set(on);
  const chosen: Cube[] = [];

  while (left.size) {
    let best: Cube | null = null;
    let bestCount = 0;

    for (const c of primes) {
      let count = 0;

      for (const way of left) {
        if (covers(c, way)) {
          count++;
        }
      }

      if (count > bestCount || (count === bestCount && best && count > 0 && named(c) < named(best))) {
        best = c;
        bestCount = count;
      }
    }

    if (!best) {
      break;
    }

    chosen.push(best);
    left = new Set([...left].filter((way) => !covers(best!, way)));
  }

  return chosen.sort((x, y) => named(x) - named(y));
}

export function bitsIn(n: number): number {
  let count = 0;

  for (let m = n; m; m &= m - 1) {
    count++;
  }

  return count;
}
