import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const bridge = vi.hoisted(() => ({ props: {} as Record<string, unknown> }));
vi.mock("@monaco-editor/react", () => ({
  default: (props: Record<string, unknown>) => { bridge.props = props; return null; },
  loader: { config: vi.fn() },
}));

const source = [
  "@prefix my-ont: <https://mine.example/> .",
  "@prefix ex: <https://live.example/> .",
  "# @prefix ex: <https://stale.example/> .",
  "# @base <https://external.example/> .",
  "my-ont:0001 a ex:Class ; ex:see <https://external.example/A> .",
].join("\n");
const line = source.split("\n")[4];

function mountEditor(TurtleEditor: typeof import("@/components/editor/TurtleEditor").TurtleEditor, navigate: (iri: string) => void) {
  const languages = {
    register: vi.fn(), setLanguageConfiguration: vi.fn(), setMonarchTokensProvider: vi.fn(),
    registerHoverProvider: vi.fn(), registerLinkProvider: vi.fn(), registerCompletionItemProvider: vi.fn(),
  };
  const monaco = { languages, editor: { setModelMarkers: vi.fn(), MouseTargetType: {} }, MarkerSeverity: {} };
  const lines = source.split("\n");
  const model = {
    getValue: () => source, getLineCount: () => lines.length, getLineContent: (n: number) => lines[n - 1], isDisposed: () => false,
  };
  render(<TurtleEditor value={source} onInternalLinkClick={navigate} />);
  (bridge.props.beforeMount as (m: unknown) => void)(monaco);
  let mouse!: (event: unknown) => void;
  act(() => (bridge.props.onMount as (e: unknown, m: unknown) => void)(
    { getModel: () => model, onMouseDown: (handler: typeof mouse) => { mouse = handler; } }, monaco,
  ));
  const columnOf = (token: string) => line.indexOf(token) + 2;
  return {
    hover: (token: string) => languages.registerHoverProvider.mock.calls[0][1]
      .provideHover(model, { lineNumber: 5, column: columnOf(token) })?.contents.map((c: { value: string }) => c.value),
    links: () => languages.registerLinkProvider.mock.calls[0][1].provideLinks(model).links.map((l: { url: string }) => l.url),
    click: (token: string) => act(() => mouse({
      event: { ctrlKey: true, metaKey: false, preventDefault: vi.fn(), stopPropagation: vi.fn() },
      target: { type: 6, position: { lineNumber: 5, column: columnOf(token) } },
    })),
  };
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.spyOn(window, "open").mockImplementation(() => null);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("TurtleEditor prefix handling", () => {
  it("resolves hover, links and Ctrl+Click through live declarations with any prefix name", async () => {
    const navigate = vi.fn();
    const editor = mountEditor((await import("@/components/editor/TurtleEditor")).TurtleEditor, navigate);

    expect(editor.hover("my-ont:0001")).toEqual(["**my-ont:0001**", "Full IRI: `https://mine.example/0001`", "*Ctrl+Click to navigate to class*"]);
    expect(editor.hover("ex:Class")).toContain("Full IRI: `https://live.example/Class`");
    expect(editor.hover("<https://external")).toContain("*Ctrl+Click to open in browser*");
    expect(editor.links()).toContain("https://external.example/A");

    editor.click("my-ont:0001");
    editor.click("ex:Class");
    expect(navigate.mock.calls).toEqual([["https://mine.example/0001"], ["https://live.example/Class"]]);
    editor.click("<https://external");
    expect(window.open).toHaveBeenCalledWith("https://external.example/A", "_blank", "noopener,noreferrer");
  });
});
