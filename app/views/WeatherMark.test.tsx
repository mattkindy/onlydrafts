import { describe, expect, it } from "vitest";
import { render } from "preact";
import { act } from "preact/test-utils";
import type { SlateRow } from "../lib/slate.ts";
import { WeatherMark, weatherWords } from "./WeatherMark.tsx";

const row = (extra: Partial<SlateRow>): SlateRow => ({
  playerId: "one",
  name: "A Player",
  position: "WR",
  team: "BUF",
  opponent: "NYJ",
  home: true,
  ours: 12,
  sleeper: null,
  blend: 12,
  floor: 4,
  ceiling: 22,
  catches: 4,
  questionable: false,
  ruledOut: false,
  gamesMissedRecent: 0,
  absenceShare: 0,
  ...extra,
});

function drawn(r: SlateRow): HTMLElement {
  const into = document.createElement("div");
  render(<WeatherMark row={r} />, into);

  return into;
}

describe("the forecast beside a name", () => {
  it("draws nothing at all for a row with no weather on it", () => {
    expect(drawn(row({})).querySelector(".weather")).toBeNull();
  });

  it("draws a mark that names the forecast for a row the forecast moves", () => {
    const mark = drawn(row({
      weather: { wind: 18, temp: 28, wet: true, snow: false },
    })).querySelector(".weather button");

    expect(mark).not.toBeNull();
    expect(mark?.getAttribute("aria-label")).toBe("weather: 18 mph wind, 28°F, rain");
  });

  it("leaves the wind out of the words on a still cold day", () => {
    const mark = drawn(row({
      weather: { wind: 6, temp: 21, wet: false, snow: true },
    })).querySelector(".weather button");

    expect(mark?.getAttribute("aria-label")).toBe("weather: 21°F, snow");
  });

  it("draws one icon per thing the sky is doing, snow standing for the wet too", () => {
    const icons = (r: SlateRow) => drawn(r).querySelectorAll(".weather svg.ico").length;

    expect(icons(row({ weather: { wind: 6, temp: 55, wet: true, snow: false } }))).toBe(1);
    expect(icons(row({ weather: { wind: 22, temp: 20, wet: false, snow: true } }))).toBe(3);
    expect(icons(row({ weather: { wind: 6, temp: 30, wet: true, snow: true } }))).toBe(2);
  });

  it("says what it is and whether it moved him on a tap, and not before", () => {
    const into = drawn(row({
      weather: { wind: 18, temp: 28, wet: true, snow: false },
      weatherLift: 0.91,
    }));
    const mark = into.querySelector<HTMLButtonElement>(".weather button")!;

    expect(into.querySelector(".tipsays")).toBeNull();

    act(() => mark.click());

    expect(mark.getAttribute("aria-expanded")).toBe("true");
    expect(into.querySelector(".tipsays")?.textContent)
      .toBe("18 mph wind, 28°F, rain Our model takes 9% off his number for it.");
  });

  it("says so where the forecast left his number alone", () => {
    const into = drawn(row({ weather: { wind: 6, temp: 45, wet: true, snow: false } }));

    act(() => into.querySelector<HTMLButtonElement>(".weather button")!.click());

    expect(into.querySelector(".tipsays")?.textContent)
      .toBe("45°F, rain Not enough to move our number for him.");
  });

  it("keeps the tap from reaching the row, which opens his sheet", () => {
    const into = document.createElement("div");
    let opened = 0;

    render(
      <div onClick={() => { opened++; }}>
        <WeatherMark row={row({ weather: { wind: 18, temp: 28, wet: true, snow: false } })} />
      </div>,
      into,
    );
    act(() => into.querySelector<HTMLButtonElement>(".weather button")!.click());

    expect(opened).toBe(0);
  });
});

describe("what the weather did to his line, in words", () => {
  it("says the conditions and how far the line moved", () => {
    expect(weatherWords(row({
      weather: { wind: 18, temp: 28, wet: true, snow: false },
      weatherLift: 0.91,
    }))).toBe("wind and cold and rain, ours down 9%");
  });

  it("says nothing where the weather barely moved him", () => {
    expect(weatherWords(row({
      weather: { wind: 16, temp: 55, wet: false, snow: false },
      weatherLift: 0.998,
    }))).toBeUndefined();
  });

  it("says nothing where the build wrote no lift", () => {
    expect(weatherWords(row({
      weather: { wind: 18, temp: 28, wet: true, snow: false },
    }))).toBeUndefined();
  });
});
