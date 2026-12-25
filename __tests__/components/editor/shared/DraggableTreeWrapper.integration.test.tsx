import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { DraggableTreeWrapper } from "@/components/editor/shared/DraggableTreeWrapper";

const ROW = 28;
const ZONE = 40;
const rows = ["First", "Second", "Third", "Fourth"];

function Row({ name }: { name: string }) {
  const drag = useDraggable({ id: name });
  const drop = useDroppable({ id: name });
  return <div data-row={name} ref={(el) => { drag.setNodeRef(el); drop.setNodeRef(el); }} {...drag.attributes} {...drag.listeners}>{name}</div>;
}

function Tree({ onDrop }: { onDrop: (over: unknown) => void }) {
  const [active, setActive] = useState(false);
  return (
    <DraggableTreeWrapper isDragActive={active} draggedLabel="Third" dragMode="move" onDragStart={() => setActive(true)} onDragOver={() => {}} onDragEnd={({ over }) => onDrop(over?.id)} onDragCancel={() => {}}>
      {rows.map((name) => <Row key={name} name={name} />)}
    </DraggableTreeWrapper>
  );
}

/** Lays the tree out as a browser does: the root drop zone pushes the rows down. */
function installLayout() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const zone = screen.queryByText("Drop here to make root class");
    if (this.textContent === "Drop here to make root class") return new DOMRect(0, 0, 200, ZONE);
    const index = rows.indexOf(this.dataset.row ?? "");
    return index < 0 ? new DOMRect() : new DOMRect(0, (zone ? ZONE : 0) + index * ROW, 200, ROW);
  });
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("dropping a dragged row with the mouse", () => {
  it.each([["First", ZONE + 14], ["Second", ZONE + ROW + 14], ["Fourth", ZONE + 3 * ROW + 14], ["root-drop-zone", 20], [undefined, ZONE + 4 * ROW + 60]])("drops on %s, the row under the pointer", async (expected, y) => {
    installLayout();
    const onDrop = vi.fn();
    render(<Tree onDrop={onDrop} />);
    const at = (clientY: number) => ({ clientX: 50, clientY, button: 0, isPrimary: true });
    fireEvent.pointerDown(screen.getByText("Third"), at(2 * ROW + 14));
    await act(async () => { fireEvent.pointerMove(document, at(2 * ROW + 30)); });
    await screen.findByText("Drop here to make root class");
    await act(async () => { fireEvent.pointerMove(document, at(y)); });
    await act(async () => { fireEvent.pointerUp(document, at(y)); });
    expect(onDrop).toHaveBeenCalledExactlyOnceWith(expected);
  });
});
