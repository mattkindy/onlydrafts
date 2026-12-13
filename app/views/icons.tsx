/**
 * The page's small drawn marks, one per thing worth a glance beside a
 * name: the sky at kickoff and a game that has started.
 *
 * They were characters out of the font (≈ ❄ ☂ ☃), which every phone
 * draws in its own size, weight and colour, so the umbrella sat lower
 * than the name beside it and the snowman was an emoji on one phone and
 * a line drawing on the next. Drawn here they sit on the text's line at
 * one size, and each takes a colour of its own from the sheet, so rain
 * reads as rain before anybody taps it.
 */

import type { JSX } from "preact";

type Mark = JSX.SVGAttributes<SVGSVGElement>;

/** the frame every mark draws in: sixteen units square, sized by the sheet */
function Frame({ children, ...rest }: Mark & { children: JSX.Element | JSX.Element[] }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" {...rest}>
      {children}
    </svg>
  );
}

/** two gusts and a short one, the top curling up and the middle down */
export function WindIcon(props: Mark) {
  return (
    <Frame class="ico wx-wind" {...props}>
      <path d="M1.5 5.5H9.2a2.1 2.1 0 1 0-2.1-2.1" />
      <path d="M1.5 8.5h11.2a2.1 2.1 0 1 1-2.1 2.1" />
      <path d="M1.5 11.5h4.5" />
    </Frame>
  );
}

/** a thermometer with the mercury low in the bulb */
export function ColdIcon(props: Mark) {
  return (
    <Frame class="ico wx-cold" {...props}>
      <path d="M6.4 9.3V3a1.6 1.6 0 0 1 3.2 0v6.3a3.1 3.1 0 1 1-3.2 0Z" />
      <circle class="fill" cx="8" cy="11.9" r="1.45" />
      <path d="M8 11.6V8.4" />
      <path class="tick" d="M11.6 3.6h1.6M11.6 6h1.6" />
    </Frame>
  );
}

/** a cloud with three drops slanting out of it */
export function RainIcon(props: Mark) {
  return (
    <Frame class="ico wx-rain" {...props}>
      <path class="cloud" d="M4.6 9.6a2.9 2.9 0 0 1-.3-5.8 3.9 3.9 0 0 1 7.4 1.1 2.35 2.35 0 0 1-.2 4.7Z" />
      <path class="drop" d="M5.2 11.6 4.4 13.9M8.4 11.6l-.8 2.3M11.6 11.6l-.8 2.3" />
    </Frame>
  );
}

/** a six-armed flake, each upright arm with a fork at its end */
export function SnowIcon(props: Mark) {
  return (
    <Frame class="ico wx-snow" {...props}>
      <path d="M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5" />
      <path d="M6.4 2.6 8 4l1.6-1.4M6.4 13.4 8 12l1.6 1.4" />
    </Frame>
  );
}

/** a padlock, shut */
export function LockIcon(props: Mark) {
  return (
    <Frame class="ico lockico" {...props}>
      <path d="M5.3 7.2V5.4a2.7 2.7 0 0 1 5.4 0v1.8" />
      <rect class="fill" x="3.4" y="7" width="9.2" height="7.2" rx="1.7" />
    </Frame>
  );
}

/** a tray with an arrow leaving it, for turning a card into a picture to send */
export function ShareIcon(props: Mark) {
  return (
    <Frame class="ico shareico" {...props}>
      <path d="M8 10V2.2M5.2 4.8 8 2l2.8 2.8" />
      <path d="M5 7H4a1.2 1.2 0 0 0-1.2 1.2v4.6A1.2 1.2 0 0 0 4 14h8a1.2 1.2 0 0 0 1.2-1.2V8.2A1.2 1.2 0 0 0 12 7h-1" />
    </Frame>
  );
}
