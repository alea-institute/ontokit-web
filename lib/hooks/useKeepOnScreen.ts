import { useLayoutEffect, useRef } from "react";

const EDGE_GAP = 8;

/**
 * Slides an open menu sideways when it would run past the edge of the window.
 *
 * A menu lines up with its button. On a phone the button can sit so close to
 * the other edge that the menu does not fit, and no fixed side suits both.
 * Put the ref it returns on the menu.
 */
export function useKeepOnScreen(isOpen: boolean) {
  const menuRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!isOpen || !menu) return;

    // The reduced-motion rule gives everything a brief transition. The menu would
    // then be measured on its way, not where it stands.
    menu.style.transitionProperty = "none";
    const place = () => {
      menu.style.translate = "";
      const { left, right } = menu.getBoundingClientRect();
      const past = right - (document.documentElement.clientWidth - EDGE_GAP);
      // The start edge wins when the menu is wider than the window.
      const shift = left < EDGE_GAP ? EDGE_GAP - left : past > 0 ? -Math.min(past, left - EDGE_GAP) : 0;
      if (shift) menu.style.translate = `${Math.round(shift)}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [isOpen]);
  return menuRef;
}
