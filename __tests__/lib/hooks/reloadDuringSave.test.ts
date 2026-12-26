import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { useEntityAutoSave } from "@/lib/hooks/useEntityAutoSave";
import { useFormRefresh } from "@/lib/hooks/useFormRefresh";
import { useDraftStore, type AnyDraftEntry } from "@/lib/stores/draftStore";

const form = (...comments: string[]) => ({ comments: comments.map((value) => ({ value, lang: "en" })) });
type Form = ReturnType<typeof form>;

beforeEach(() => useDraftStore.setState({ drafts: {} }));

/** An open form whose save runs `whileSaving` before it answers. */
function open(whileSaving: (set: { detail: (next: Form) => void; mine: (next: Form) => void }) => void) {
  return renderHook(() => {
    const [detail, setDetail] = useState(form());
    const [mine, setMine] = useState(form());
    const loadedRef = useRef<object | null>(null);
    const savedRef = useRef<object | null>(null);
    const save = useEntityAutoSave({
      projectId: "p", branch: "main", entityIri: "urn:e", canEdit: true, currentForm: mine, savedFormRef: savedRef,
      buildDraftEntry: () => ({ entityType: "property", labels: [], ...mine, base: loadedRef.current }) as unknown as AnyDraftEntry,
      onFlush: async () => { flushSync(() => whileSaving({ detail: setDetail, mine: setMine })); },
    });
    useFormRefresh({ detail, isEditing: true, isSaving: save.isSaving, loadedRef, savedRef, form: mine, toForm: (from: Form) => from, apply: ({ comments }) => {
      if (comments) setMine({ comments });
      if (Object.keys(useDraftStore.getState().drafts).length > 0) save.triggerSave();
    } });
    return { ...save, mine, setMine };
  });
}
type Hook = ReturnType<typeof open>["result"];

async function type(result: Hook, text: string) {
  act(() => result.current.setMine(form(text)));
  act(() => result.current.triggerSave());
}

it("keeps one copy of a text extended during its save when the entity loads again first", async () => {
  const { result } = open((set) => { set.mine(form("A court of appeal")); set.detail(form("A court")); });
  await type(result, "A court");
  await act(async () => { await result.current.flushToGit(); });
  expect(result.current.mine).toEqual(form("A court of appeal"));
});

it("leaves no draft behind after two saves whose entity loads again first", async () => {
  let text = "First";
  const { result } = open((set) => set.detail(form(text)));
  await type(result, text);
  await act(async () => { await result.current.flushToGit(); });
  text = "Second";
  await type(result, text);
  await act(async () => { await result.current.flushToGit(); });
  expect(result.current.mine).toEqual(form("Second"));
  expect(useDraftStore.getState().drafts).toEqual({});
});

it("still takes in another author's change that arrives during a save", async () => {
  const { result } = open((set) => set.detail(form("Mine", "Theirs")));
  await type(result, "Mine");
  await act(async () => { await result.current.flushToGit(); });
  expect(result.current.mine).toEqual(form("Mine", "Theirs"));
  expect(result.current.isSaving).toBe(false);
});
