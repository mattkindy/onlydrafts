/**
 * One drawn mark per thing the sky is doing, next to a name or a
 * fixture, and a tap on it says what it is and whether it moved him.
 *
 * The slate only writes a forecast onto a row where it could move him,
 * so a row that has one always has something to say and the mark never
 * renders empty. The numbers go in the words a tap opens rather than on
 * the mark, since Matt reads this on a phone, and a title, where they
 * used to be, never shows on one.
 */

import type { JSX } from "preact";

import type { SlateRow, WeatherNote } from "../lib/slate.ts";
import { ColdIcon, RainIcon, SnowIcon, WindIcon } from "./icons.tsx";
import { Tip } from "./Tip.tsx";

/** wind, cold, rain, snow, in the order the words read them */
const MARKS: { holds: (w: WeatherNote) => boolean; Icon: (p: JSX.SVGAttributes<SVGSVGElement>) => JSX.Element }[] = [
  { holds: (w) => w.wind >= 15, Icon: WindIcon },
  { holds: (w) => w.temp < 40, Icon: ColdIcon },
  // snow is wet as well, and one mark says it
  { holds: (w) => w.wet && !w.snow, Icon: RainIcon },
  { holds: (w) => w.snow, Icon: SnowIcon },
];

/** the forecast in words: the wind where it blows, the temperature, what falls */
export function skySays(w: WeatherNote): string {
  const said: string[] = [];

  if (w.wind >= 15) {
    said.push(`${w.wind} mph wind`);
  }

  said.push(`${w.temp}°F`);

  if (w.snow) {
    said.push("snow");
  } else if (w.wet) {
    said.push("rain");
  }

  return said.join(", ");
}

/**
 * How much of our number the weather took, where it took enough to say.
 * Only ours reads the forecast, so it says ours: his line is a mix in
 * which ours is one share, and "line down 9%" overstated it.
 */
export function weatherWords(row: SlateRow): string | undefined {
  const lift = row.weatherLift;

  if (!row.weather || lift === undefined || Math.abs(1 - lift) < 0.01) {
    return undefined;
  }

  const w = row.weather;
  const parts: string[] = [];

  if (w.wind >= 15) {
    parts.push("wind");
  }

  if (w.temp < 40) {
    parts.push("cold");
  }

  if (w.snow) {
    parts.push("snow");
  } else if (w.wet) {
    parts.push("rain");
  }

  const how = Math.round(Math.abs(1 - lift) * 100);

  return `${parts.join(" and ")}, ours ${lift < 1 ? "down" : "up"} ${how}%`;
}

/**
 * What the weather did to our number for him, as a sentence. Only ours
 * reads the forecast; Sleeper's and ESPN's make their own allowance, and
 * the breakdown on his sheet shows how much of the blend ours is.
 */
export function skyMoved(row: SlateRow): string {
  const lift = row.weatherLift;

  if (lift === undefined || Math.abs(1 - lift) < 0.01) {
    return "Not enough to move our number for him.";
  }

  const how = Math.round(Math.abs(1 - lift) * 100);

  return lift < 1
    ? `Our model takes ${how}% off his number for it.`
    : `Our model adds ${how}% to his number for it.`;
}

export function WeatherMark({ row }: { row: SlateRow }) {
  const w = row.weather;

  if (!w) {
    return null;
  }

  const marks = MARKS.filter((m) => m.holds(w));

  if (!marks.length) {
    return null;
  }

  return (
    <span class="weather" data-testid="weather">
      <Tip
        label={`weather: ${skySays(w)}`}
        tone="wx"
        says={<><b>{skySays(w)}</b> {skyMoved(row)}</>}
      >
        {marks.map(({ Icon }, i) => <Icon key={i} />)}
      </Tip>
    </span>
  );
}
