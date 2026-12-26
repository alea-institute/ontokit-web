import { expect, it, vi } from "vitest";
import { useSourceDraftStore } from "@/lib/stores/sourceDraftStore";

it("tells the page only about an update that changes something", () => {
  const listener = vi.fn();
  const stop = useSourceDraftStore.subscribe(listener);
  useSourceDraftStore.getState().setDrafts((current) => current);
  expect(listener).not.toHaveBeenCalled();
  useSourceDraftStore.getState().setDrafts(() => new Map([["scope", { content: "b", baseContent: "a", baseRevision: "r1" }]]));
  expect(listener).toHaveBeenCalledOnce();
  stop();
});
