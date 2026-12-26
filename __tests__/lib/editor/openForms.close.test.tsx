import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { useOpenForm } from "@/lib/editor/openForms";

function Form({ store }: { store: (text: string) => void }) {
  useOpenForm(async () => true, "draft");
  return <input aria-label="Label" onBlur={(event) => store(event.target.value)} />;
}

it("stores the text of the field in use when the page closes", async () => {
  const store = vi.fn();
  const view = render(<Form store={store} />);
  await userEvent.click(screen.getByRole("textbox", { name: "Label" }));
  window.dispatchEvent(new Event("pagehide"));
  await userEvent.type(screen.getByRole("textbox", { name: "Label" }), "Court");
  expect(store).not.toHaveBeenCalled();
  window.dispatchEvent(new Event("pagehide"));
  expect(store).toHaveBeenCalledExactlyOnceWith("Court");

  view.unmount();
  render(<input aria-label="Other" autoFocus />);
  window.dispatchEvent(new Event("pagehide"));
  expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Other" }));
});
