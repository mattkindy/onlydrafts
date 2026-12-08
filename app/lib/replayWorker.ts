/**
 * The season played out again from every week, off the main thread.
 *
 * A thousand seasons from each of a dozen weeks is more than twice the
 * work of the tab's own odds, a second or more on a phone, so the page
 * hands the weeks over and gets back each team's chance from each.
 */

import { replayFrom, type ReplayAnswer, type ReplayAsk } from "./seasonOverTime.ts";

export function answer(asks: ReplayAsk[]): ReplayAnswer[] {
  return asks.map((ask) => ({ after: ask.after, chances: replayFrom(ask) }));
}

self.onmessage = (event: MessageEvent<ReplayAsk[]>) => {
  self.postMessage(answer(event.data));
};
