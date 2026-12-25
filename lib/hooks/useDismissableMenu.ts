import { useEffect, useRef, useState } from "react";

/**
 * Open state for a button and the panel it reveals.
 *
 * The panel closes on a press outside the container and on Escape. Escape also
 * hands focus back to the button, because the focused item disappears with the
 * panel and focus would otherwise fall to the top of the page.
 */
export function useDismissableMenu<T extends HTMLElement = HTMLDivElement>() {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<T>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handlePress = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setIsOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", handlePress);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePress);
      document.removeEventListener("keydown", handleKey);
    };
  }, [isOpen]);

  return { isOpen, setIsOpen, containerRef, triggerRef };
}
