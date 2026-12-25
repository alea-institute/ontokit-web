import { useRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useKeepOnScreen } from "@/lib/hooks/useKeepOnScreen";

// jsdom has no layout, so the menu's place and the window's width are given.
let left = 0;
let width = 256;
let windowWidth = 412;

function Menu() {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useKeepOnScreen(ref, isOpen);
  return <><button onClick={() => setIsOpen(!isOpen)}>Toggle</button>{isOpen && <div ref={ref} data-testid="menu" />}</>;
}
const shift = () => screen.getByTestId("menu").style.translate;

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ left, right: left + width }) as DOMRect);
  vi.spyOn(document.documentElement, "clientWidth", "get").mockImplementation(() => windowWidth);
  width = 256;
  windowWidth = 412;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("useKeepOnScreen", () => {
  it.each([
    ["past the left edge", -90, 256, "98px"],
    ["past the right edge", 200, 256, "-52px"],
    ["inside the window", 100, 256, ""],
    ["wider than the window, from its start", 20, 500, "-12px"],
  ])("places a menu %s", (_, from, wide, expected) => {
    left = from;
    width = wide;
    render(<Menu />);
    fireEvent.click(screen.getByRole("button"));
    expect(shift()).toBe(expected);
  });

  it("moves the menu at once, so that the next measurement finds it where it stands", () => {
    left = -90;
    render(<Menu />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByTestId("menu").style.transitionProperty).toBe("none");
  });

  it("places the menu again when the window changes size, and stops once it closes", () => {
    left = -90;
    render(<Menu />);
    fireEvent.click(screen.getByRole("button"));
    left = 40;
    act(() => { window.dispatchEvent(new Event("resize")); });
    expect(shift()).toBe("");
    fireEvent.click(screen.getByRole("button"));
    const measured = vi.mocked(HTMLElement.prototype.getBoundingClientRect).mock.calls.length;
    act(() => { window.dispatchEvent(new Event("resize")); });
    expect(vi.mocked(HTMLElement.prototype.getBoundingClientRect).mock.calls.length).toBe(measured);
  });
});
