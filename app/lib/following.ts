/**
 * Which teams the season charts follow, what the line under each chart
 * says about them, and where their names go at the ends of their lines.
 *
 * Up to four teams are followed at once, each in a colour of its own. A
 * team takes the first colour free when it is picked and keeps it while
 * others come and go, so the green line is still your team after a rival
 * is dropped. Colouring by place in a list would repaint every line each
 * time one left, and a reader who had learned which was which would be
 * misled.
 */

/** the most teams followed at once: past four the colours stop being easy to tell apart */
export const MOST_FOLLOWED = 4;

/** the teams followed, by colour, the first colour's team first; null where a colour is free */
export type Followed = (string | null)[];

/** the followed list without free colours at its end, so two lists alike compare alike */
function trimmed(followed: Followed): Followed {
  const out = followed.slice();

  while (out.length && out[out.length - 1] === null) {
    out.pop();
  }

  return out;
}

/**
 * The teams followed after a tap on one. A team already followed is
 * dropped and its colour freed; a new one takes the first colour free.
 * Null when all four are taken, so the page can say so rather than drop
 * a team the reader never tapped.
 */
export function followTapped(followed: Followed, owner: string): Followed | null {
  const at = followed.indexOf(owner);

  if (at >= 0) {
    const out = followed.slice();

    out[at] = null;

    return trimmed(out);
  }

  const free = followed.indexOf(null);

  if (free >= 0) {
    const out = followed.slice();

    out[free] = owner;

    return out;
  }

  return followed.length < MOST_FOLLOWED ? [...followed, owner] : null;
}

/** one team's figure in the week read out under a chart */
export interface Reading {
  owner: string;
  /** which colour it has, 0 for the first */
  slot: number;
  /** its figure as the chart says it, or null where it had none that week */
  value: string | null;
  /** where that put it in the league, "3rd" */
  place: string | null;
}

/** the line under a chart: the week, then each team followed in the order of its colour */
export interface Readout {
  week: string;
  readings: Reading[];
  /** how many teams had a figure that week, for "3rd of 12" */
  of: number;
  /** what more the chart says where one team is followed, " · scored 136.6" */
  more: string | null;
}

/**
 * One team's part of a readout in the three weights it is set in:
 * "Tarpstone", "56%", " · 3rd,". The league's size comes once, after the
 * last team with a place, where it reads for all of them and keeps a
 * line of four teams short enough for a phone.
 */
export function readingSays(readout: Readout, i: number): { name: string; value: string; rest: string } {
  const reading = readout.readings[i]!;
  const comma = i < readout.readings.length - 1 ? "," : "";
  const lastPlaced = readout.readings.map((r) => r.place !== null).lastIndexOf(true);

  if (reading.value === null) {
    return { name: reading.owner, value: "–", rest: comma };
  }

  // a chart of places says the place alone
  if (reading.place === null) {
    return { name: reading.owner, value: reading.value, rest: comma };
  }

  return {
    name: reading.owner,
    value: reading.value,
    rest: ` · ${reading.place}${i === lastPlaced ? ` of ${readout.of}` : ""}${comma}`,
  };
}

/** a readout in words, "wk 13 Tarpstone 56% · 3rd, mattkindy 41% · 8th of 12" */
export function readoutSays(readout: Readout): string {
  const teams = readout.readings.map((_, i) => {
    const said = readingSays(readout, i);

    return `${said.name} ${said.value}${said.rest}`;
  });

  return `${readout.week} ${teams.length ? teams.join(" ") : "no team followed"}${readout.more ?? ""}`;
}

/**
 * Where names at the ends of lines go so that none sits on another: each
 * as near its own line as it can be, a full `gap` from the next, and
 * between `top` and `bottom`. Names that would touch move apart as a
 * group about their middle, so each moves as little as it can and none
 * jumps past another. The answer is in the order the names came in.
 */
export function spreadLabels(wanted: number[], gap: number, top: number, bottom: number): number[] {
  const order = wanted.map((_, i) => i).sort((a, b) => wanted[a]! - wanted[b]!);
  // the first name's place in a run of names that touch, the run kept inside the chart
  const startOf = (names: number[]) => {
    const middle = names.reduce((sum, name, k) => sum + wanted[name]! - k * gap, 0) / names.length;

    return Math.max(top, Math.min(bottom - (names.length - 1) * gap, middle));
  };
  const runs: { start: number; names: number[] }[] = [];

  for (const name of order) {
    runs.push({ start: startOf([name]), names: [name] });

    // a run that reaches into the one above it joins it
    while (runs.length > 1) {
      const last = runs[runs.length - 1]!;
      const above = runs[runs.length - 2]!;

      if (above.start + above.names.length * gap <= last.start) {
        break;
      }

      const names = [...above.names, ...last.names];

      runs.splice(-2, 2, { start: startOf(names), names });
    }
  }

  const placed = wanted.slice();

  for (const run of runs) {
    run.names.forEach((name, k) => {
      placed[name] = run.start + k * gap;
    });
  }

  return placed;
}
