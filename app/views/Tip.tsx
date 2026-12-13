/**
 * A small mark that says what it means when you tap it.
 *
 * Marks beside a name used to carry their meaning in a title, which only
 * a mouse resting on them ever sees. On a phone the umbrella beside a
 * running back said nothing at all, and tapping it opened his sheet
 * instead, since the whole row opens one. This is a button of its own:
 * a tap opens a few words under it and does not reach the row, and a tap
 * anywhere else, or Escape, puts the words away again.
 */

import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

/** how near the edge of the screen the words may come */
const MARGIN = 8;

export function Tip(
  { label, says, children, tone }: {
    /** what a screen reader announces, and the title a mouse sees */
    label: string;
    /** the words that open under the mark */
    says: ComponentChildren;
    /** the mark itself */
    children: ComponentChildren;
    /** a class for the mark, which colours it */
    tone?: string;
  },
) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    const away = (e: Event) => {
      if (!at.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    // caught on the way down, so the sheet underneath does not close too
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };

    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key, true);

    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [open]);

  // the words open from the mark's left edge, and a mark near the right
  // of a phone would push them off it, so they slide back in
  useLayoutEffect(() => {
    const el = box.current;

    if (!open || !el) {
      return;
    }

    el.style.transform = "";

    const room = (window.innerWidth || document.documentElement.clientWidth) - MARGIN;
    const over = el.getBoundingClientRect().right - room;

    if (over > 0) {
      el.style.transform = `translateX(${-Math.ceil(over)}px)`;
    }
  }, [open]);

  return (
    <span class="tip" ref={at}>
      <button
        type="button"
        class={"tipmark" + (tone ? " " + tone : "")}
        aria-label={label}
        aria-expanded={open}
        title={label}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((was) => !was);
        }}
      >
        {children}
      </button>
      {open && (
        <span class="tipsays" role="status" ref={box} onClick={(e) => e.stopPropagation()}>
          {says}
        </span>
      )}
    </span>
  );
}
