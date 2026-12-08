import { describe, expect, it } from "vitest";
import { marginBand, timeBand } from "../../src/model/playFactors.ts";
import {
  marginBand as tableMarginBand, MARGIN_BANDS, timeBand as tableTimeBand,
  TIME_BANDS,
} from "./simTables.ts";

/**
 * The browser's tables are the fitted model asked a question in every
 * band, so a band the tables cut differently is one the model learned and
 * the live pages never ask about. Seven score bands stood in for nine
 * once, and a side three scores down was played as one two scores down.
 */
describe("the browser tables' bands", () => {
  it("cut the score where the model does", () => {
    for (let margin = -40; margin <= 40; margin++) {
      expect(tableMarginBand(margin)).toBe(marginBand(margin));
    }

    expect(MARGIN_BANDS).toBe(marginBand(99) + 1);
  });

  it("cut the clock where the model does", () => {
    for (let seconds = 0; seconds <= 3600; seconds += 5) {
      expect(tableTimeBand(seconds)).toBe(timeBand(seconds));
    }

    expect(TIME_BANDS).toBe(timeBand(0) + 1);
  });
});
