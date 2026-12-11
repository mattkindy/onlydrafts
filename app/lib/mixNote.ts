/**
 * How the blend column is made, in words, for the fold over the week's
 * table. The table shows our number, Sleeper's and ESPN's beside the
 * blend, and without this a reader cannot make them add up: the shares
 * are not even, and a quarterback's Sleeper number has points taken off
 * before it is mixed, so his blend can sit below all three.
 */

import type { SlateMix } from "./slate.ts";

const share = (n: number) => `${Math.round(n * 100)}%`;

/** under this the quarterback step rounds to nothing and is not worth a sentence */
const WORTH_SAYING = 0.05;

export function mixSays(mix: SlateMix | undefined): string[] {
  if (!mix) {
    return [];
  }

  const says = [
    `The blend is ${share(mix.ours)} our number, ${share(mix.sleeper)} Sleeper's ` +
      `and ${share(mix.espn)} ESPN's.`,
    `Where ESPN has no number it is ${share(1 - mix.sleeperAlone)} ours ` +
      `and ${share(mix.sleeperAlone)} Sleeper's.`,
  ];

  if (mix.qbOff >= WORTH_SAYING) {
    says.push(
      "Sleeper's quarterback numbers have run high this season, so " +
        `${mix.qbOff.toFixed(1)} points come off each one before it is mixed. ` +
        "That is why a quarterback's blend can sit below all three numbers beside it.",
    );
  } else if (mix.qbOff <= -WORTH_SAYING) {
    says.push(
      "Sleeper's quarterback numbers have run low this season, so " +
        `${(-mix.qbOff).toFixed(1)} points go on each one before it is mixed. ` +
        "That is why a quarterback's blend can sit above all three numbers beside it.",
    );
  }

  return says;
}
