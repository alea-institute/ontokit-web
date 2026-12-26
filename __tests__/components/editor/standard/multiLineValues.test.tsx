import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AnnotationRow } from "@/components/editor/standard/AnnotationRow";
import { InlineAnnotationAdder } from "@/components/editor/standard/InlineAnnotationAdder";

const DEFINITION = "http://www.w3.org/2004/02/skos/core#definition";

const valueOf = (field: HTMLElement) => (field as HTMLInputElement | HTMLTextAreaElement).value;

function Row({ start, onText }: { start: string; onText?: (text: string) => void }) {
  const [value, setValue] = useState(start);
  return <AnnotationRow propertyIri={DEFINITION} value={value} lang="en" onLangChange={() => {}} onValueChange={(text) => { setValue(text); onText?.(text); }} />;
}

describe("annotation values", () => {
  it.each([["short", "First line.\nSecond line."], ["long", `${"word ".repeat(30)}\n\nSecond paragraph.`]])("shows and keeps the line breaks of a %s value", async (_, text) => {
    const onText = vi.fn();
    render(<Row start={text} onText={onText} />);
    const field = screen.getByRole("textbox", { name: "Definition value" });
    expect(valueOf(field)).toBe(text);
    await userEvent.type(field, "!");
    expect(onText).toHaveBeenLastCalledWith(`${text}!`);
  });

  it("keeps the kind of line break the value uses", () => {
    const onText = vi.fn();
    render(<Row start={"One.\r\nTwo."} onText={onText} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Definition value" }), { target: { value: "One.\nTwo!" } });
    expect(onText).toHaveBeenLastCalledWith("One.\r\nTwo!");
  });

  it("keeps the focus while the text grows past one line", async () => {
    render(<Row start="" />);
    const text = "A court hears and decides disputes between parties, and applies the law to the facts it finds.";
    await userEvent.click(screen.getByRole("textbox", { name: "Definition value" }));
    await userEvent.keyboard(text);
    expect(valueOf(screen.getByRole("textbox", { name: "Definition value" }))).toBe(text);
  });

  it("adds a pasted value with its line breaks", async () => {
    const onAdd = vi.fn();
    render(<InlineAnnotationAdder excludeIris={[]} onAdd={onAdd} />);
    await userEvent.click(screen.getByRole("textbox", { name: "Select annotation property" }));
    await userEvent.click(screen.getByRole("button", { name: /skos:example/ }));
    await userEvent.click(screen.getByRole("textbox", { name: "Annotation value" }));
    await userEvent.paste("One.\nTwo.");
    await userEvent.keyboard("{Enter}");
    expect(onAdd).toHaveBeenCalledWith(expect.stringContaining("example"), "One.\nTwo.", "en");
  });
});
