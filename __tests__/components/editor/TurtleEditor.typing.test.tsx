import React, { useEffect, useLayoutEffect, useState } from "react";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TurtleEditor } from "@/components/editor/TurtleEditor";

/** Monaco's text, which changes at once when a key is pressed. */
const monaco = vi.hoisted(() => ({ text: "", type: (_: string) => {}, committed: () => {} }));

// Like the real wrapper: it writes `value` into the editor in an effect, a moment after the render.
vi.mock("@monaco-editor/react", () => ({
  default: function Wrapper({ value, onChange }: { value: string; onChange: (text: string) => void }) {
    useLayoutEffect(() => { monaco.committed(); }, [value]);
    useEffect(() => { monaco.text = value; }, [value]);
    useEffect(() => {
      monaco.type = (key) => { monaco.text += key; onChange(monaco.text); };
    }, [onChange]);
    return null;
  },
  loader: { config: vi.fn() },
}));

const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
beforeEach(() => { vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} })); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); monaco.committed = () => {}; });

it("keeps a key pressed just after the last one was shown", async () => {
  let shown = "";
  function Source() {
    const [text, setText] = useState("ex:");
    useEffect(() => { shown = text; });
    return <TurtleEditor value={text} onChange={setText} />;
  }
  render(<Source />);
  // Outside `act`, React schedules its work as it does in a browser.
  environment.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    const keys = ["o", "g"];
    monaco.committed = () => queueMicrotask(() => { const key = keys.shift(); if (key) monaco.type(key); });
    monaco.type("D");
    await waitFor(() => { expect(keys).toEqual([]); expect(shown).toBe(monaco.text); });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(monaco.text).toBe("ex:Dog");
    expect(shown).toBe("ex:Dog");
  } finally {
    environment.IS_REACT_ACT_ENVIRONMENT = true;
  }
});
