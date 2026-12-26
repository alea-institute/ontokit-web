import { beforeEach, describe, expect, it, vi } from "vitest";
import { draftKey, type DraftEntry } from "@/lib/stores/draftStore";

const COURT = draftKey("p", "main", "https://example.test/Court");
const FORUM = draftKey("p", "main", "https://example.test/Forum");
const draft = (label: string): DraftEntry => ({
  labels: [{ lang: "en", value: label }], comments: [], parentIris: [], parentLabels: {}, annotations: [], relationships: [], updatedAt: 1,
});

/** A browser tab: its own copy of the store, over the storage all tabs share. */
async function openTab(owner: string | null = "ann") {
  vi.resetModules();
  const { useDraftStore } = await import("@/lib/stores/draftStore");
  useDraftStore.getState().setOwner(owner);
  return useDraftStore.getState;
}
const labels = (tab: Awaited<ReturnType<typeof openTab>>) =>
  Object.fromEntries(Object.entries(tab().drafts).map(([key, entry]) => [key, entry.labels[0].value]));

describe("drafts of several tabs", () => {
  beforeEach(() => localStorage.clear());

  it("keeps a draft that another tab stored", async () => {
    const [first, second] = [await openTab(), await openTab()];
    first().setDraft(COURT, draft("Court 1"));
    second().setDraft(FORUM, draft("Forum 1"));
    first().setDraft(COURT, draft("Court 2"));
    expect(labels(await openTab())).toEqual({ [COURT]: "Court 2", [FORUM]: "Forum 1" });
  });

  it("clears a saved draft, and only that one", async () => {
    const [first, second] = [await openTab(), await openTab()];
    first().setDraft(COURT, draft("Court 1"));
    second().setDraft(FORUM, draft("Forum 1"));
    first().clearDraft(COURT);
    expect(labels(await openTab())).toEqual({ [FORUM]: "Forum 1" });
  });

  it("does not bring back a draft that another tab saved", async () => {
    (await openTab())().setDraft(COURT, draft("Court 1"));
    const [first, second] = [await openTab(), await openTab()];
    first().clearDraft(COURT);
    second().setDraft(FORUM, draft("Forum 1"));
    expect(labels(await openTab())).toEqual({ [FORUM]: "Forum 1" });
  });

  it("stores a draft that did not fit, along with the next one", async () => {
    const tab = await openTab();
    vi.spyOn(localStorage, "setItem").mockImplementationOnce(() => { throw new DOMException("Full", "QuotaExceededError"); });
    expect(() => tab().setDraft(COURT, draft("Court 1"))).toThrow("Full");
    tab().setDraft(FORUM, draft("Forum 1"));
    expect(labels(await openTab())).toEqual({ [COURT]: "Court 1", [FORUM]: "Forum 1" });
  });

  it.each([["was cleared", null], ["cannot be read", "{broken"]])("stores every draft again when the stored copy %s", async (_, copy) => {
    const tab = await openTab();
    tab().setDraft(COURT, draft("Court 1"));
    localStorage.clear();
    if (copy) localStorage.setItem("ontokit-drafts", copy);
    tab().setDraft(FORUM, draft("Forum 1"));
    expect(labels(await openTab())).toEqual({ [COURT]: "Court 1", [FORUM]: "Forum 1" });
  });

  it("opens over a stored copy that cannot be read", async () => {
    localStorage.setItem("ontokit-drafts", "{broken");
    const tab = await openTab();
    tab().setDraft(COURT, draft("Court 1"));
    expect(labels(await openTab())).toEqual({ [COURT]: "Court 1" });
  });

  it("keeps the drafts of two accounts apart", async () => {
    const [ann, bo] = [await openTab("ann"), await openTab("bo")];
    ann().setDraft(COURT, draft("Ann's"));
    bo().setDraft(COURT, draft("Bo's"));
    ann().setDraft(FORUM, draft("Ann's forum"));
    expect(labels(await openTab("bo"))).toEqual({ [COURT]: "Bo's" });
    expect(labels(await openTab("ann"))).toEqual({ [COURT]: "Ann's", [FORUM]: "Ann's forum" });
  });

  describe("after a write that failed", () => {
    const failOnce = () => vi.spyOn(localStorage, "setItem").mockImplementationOnce(() => { throw new DOMException("Full", "QuotaExceededError"); });
    const later = { updatedAt: Date.now() + 60_000 };

    it("does not put its older text over a newer one of another tab", async () => {
      const [a, b] = [await openTab(), await openTab()];
      failOnce();
      expect(() => b().setDraft(COURT, draft("Older"))).toThrow("Full");
      a().setDraft(COURT, { ...draft("Newer"), ...later });
      b().setDraft(FORUM, draft("Forum"));
      expect(labels(await openTab())).toEqual({ [COURT]: "Newer", [FORUM]: "Forum" });
    });

    it("does not remove a newer draft of another tab", async () => {
      const a = await openTab();
      a().setDraft(COURT, draft("Shared"));
      const b = await openTab();
      failOnce();
      expect(() => b().clearDraft(COURT)).toThrow("Full");
      a().setDraft(COURT, { ...draft("Newer"), ...later });
      b().setDraft(FORUM, draft("Forum"));
      expect(labels(await openTab())).toEqual({ [COURT]: "Newer", [FORUM]: "Forum" });
    });

    it("still stores its own text when that is the newer one", async () => {
      const [a, b] = [await openTab(), await openTab()];
      a().setDraft(COURT, draft("Older"));
      failOnce();
      expect(() => b().setDraft(COURT, { ...draft("Newer"), ...later })).toThrow("Full");
      b().setDraft(FORUM, draft("Forum"));
      expect(labels(await openTab())).toEqual({ [COURT]: "Newer", [FORUM]: "Forum" });
    });
  });
});
