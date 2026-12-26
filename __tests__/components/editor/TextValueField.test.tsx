import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { TextValueField } from "@/components/editor/TextValueField";

const valueOf = (field: HTMLElement) => (field as HTMLInputElement | HTMLTextAreaElement).value;

function Label({ start }: { start: string }) {
  const [value, setValue] = useState(start);
  return <TextValueField oneLine className="" aria-label="Label" value={value} onValueChange={setValue} />;
}

it("adds no line break to a one-line text", async () => {
  render(<Label start="Court" />);
  const field = screen.getByRole("textbox", { name: "Label" });
  await userEvent.type(field, "{Enter}s");
  expect(valueOf(field)).toBe("Courts");
});

it("shows each text in its own direction", () => {
  const { rerender } = render(<TextValueField className="" aria-label="Text" value="בית משפט (עליון)." onValueChange={() => {}} />);
  expect(screen.getByRole("textbox", { name: "Text" }).dir).toBe("auto");
  rerender(<TextValueField oneLine className="" aria-label="Text" value="بيت" onValueChange={() => {}} />);
  expect(screen.getByRole("textbox", { name: "Text" }).dir).toBe("auto");
});

it("keeps a line break that a one-line text already has", async () => {
  render(<Label start={"High\nCourt"} />);
  const field = screen.getByRole("textbox", { name: "Label" });
  await userEvent.type(field, "s");
  expect(valueOf(field)).toBe("High\nCourts");
});
