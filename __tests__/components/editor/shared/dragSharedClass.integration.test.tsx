import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DraggableTreeWrapper } from "@/components/editor/shared/DraggableTreeWrapper";
import { EntityTree } from "@/components/editor/shared/EntityTree";
import { useTreeDragDrop, type ReparentHandler } from "@/lib/hooks/useTreeDragDrop";
import type { ClassTreeNode } from "@/lib/ontology/types";

// The tree, the hook, and dnd-kit all run for real; only layout is made up.
const node = (iri: string, ...children: ClassTreeNode[]): ClassTreeNode =>
  ({ iri, label: iri, children, hasChildren: children.length > 0, isExpanded: true, isLoading: false });
// A houseboat is both a house and a boat, so it has a row under each.
const nodes = [node("House", node("Houseboat")), node("Boat", node("Houseboat")), node("Vehicle")];
const ROW = 20;
const rows = () => screen.getAllByRole("treeitem");

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const row = rows().findIndex((item) => item === this || item.contains(this) || this.contains(item) && within(this as HTMLElement).queryAllByRole("treeitem").length === 1);
    return row < 0 ? new DOMRect(0, 1000, 0, 0) : new DOMRect(0, row * ROW, 200, ROW);
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function Tree({ onReparent }: { onReparent: ReparentHandler }) {
  const drag = useTreeDragDrop({ nodes, canEdit: true, expandNode: () => {}, onReparent });
  return (
    <TooltipProvider>
      <DraggableTreeWrapper {...drag.dragState} onDragStart={drag.handleDragStart} onDragOver={drag.handleDragOver}
        onDragEnd={drag.handleDragEnd} onDragCancel={drag.handleDragCancel}>
        <EntityTree nodes={nodes} selectedIri={null} onSelect={() => {}} onExpand={() => {}} onCollapse={() => {}} dragState={drag.dragState} />
      </DraggableTreeWrapper>
    </TooltipProvider>
  );
}

async function drag(from: number, to: number) {
  const at = (row: number) => ({ clientX: 10, clientY: row * ROW + ROW / 2, isPrimary: true, button: 0 });
  const frame = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  fireEvent.pointerDown(rows()[from], at(from));
  fireEvent.pointerMove(document, at(from + 1));
  await frame();
  fireEvent.pointerMove(document, at(to));
  await frame();
  fireEvent.pointerUp(document, at(to));
  await frame();
}

it.each([
  ["first", 1, "House"],
  ["second", 3, "Boat"],
])("moves a class from the parent of its %s row", async (_, row, parent) => {
  const onReparent = vi.fn<ReparentHandler>().mockResolvedValue();
  render(<Tree onReparent={onReparent} />);
  expect(rows().map((item) => item.getAttribute("data-iri"))).toEqual(["House", "Houseboat", "Boat", "Houseboat", "Vehicle"]);
  await drag(row, 4);
  await waitFor(() => expect(onReparent).toHaveBeenCalledOnce());
  expect(onReparent.mock.calls[0]).toEqual(["Houseboat", [parent], ["Vehicle"], "move"]);
});
