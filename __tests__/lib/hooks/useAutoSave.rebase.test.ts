import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { OWLClassDetail } from "@/lib/api/client";
import type { ClassFormBase } from "@/lib/editor/autoSave";
import { useAutoSave, type EditState } from "@/lib/hooks/useAutoSave";
import { draftKey, useDraftStore } from "@/lib/stores/draftStore";

const COURT = "https://example.test/Court";
const detail = (extra: Partial<OWLClassDetail>): OWLClassDetail => ({
  iri: COURT, labels: [{ value: "Court", lang: "en" }], comments: [], parent_iris: [], parent_labels: {}, annotations: [],
  deprecated: false, equivalent_iris: [], disjoint_iris: [], child_count: 0, instance_count: 0, is_defined: true, ...extra,
});
const toForm = (from: OWLClassDetail): EditState => ({
  labels: from.labels, comments: from.comments, parentIris: from.parent_iris, parentLabels: {}, annotations: [], relationships: [],
});

beforeEach(() => useDraftStore.setState({ drafts: {} }));

it("applies the author's changes to the class as it is now, and keeps the rest of it", async () => {
  const loaded = detail({});
  const onUpdateClass = vi.fn(async (_iri: string, _data: unknown, _base?: ClassFormBase) => {});
  const { result } = renderHook(() => useAutoSave({
    projectId: "p", branch: "main", classIri: COURT, classDetail: loaded, detailLoadedAt: 5, toForm, canEdit: true, onUpdateClass,
  }));
  act(() => useDraftStore.getState().setDraft(draftKey("p", "main", COURT), {
    ...toForm(loaded), labels: [{ value: "Tribunal", lang: "en" }], base: toForm(loaded), updatedAt: 1,
  }));
  await act(async () => { await result.current.flushToGit("manual"); });

  const base = onUpdateClass.mock.calls[0][2]!;
  expect(base.loadedAt).toBe(5);
  expect(base.rebase(detail({ comments: [{ value: "Theirs.", lang: "en" }], parent_iris: ["https://example.test/Body"], deprecated: true }))).toMatchObject({
    labels: [{ value: "Tribunal", lang: "en" }],
    comments: [{ value: "Theirs.", lang: "en" }],
    parent_iris: ["https://example.test/Body"],
    deprecated: true,
  });
});

it("builds a second save on the first one", async () => {
  const [said, extended] = [[{ value: "A court.", lang: "en" }], [{ value: "A court of appeal.", lang: "en" }]];
  const loaded = detail({});
  let finishFirst!: () => void;
  const onUpdateClass = vi.fn((_iri: string, _data: unknown, _base?: ClassFormBase) => new Promise<void>((resolve) => { finishFirst = resolve; }));
  const savedFormRef = { current: null };
  const { result } = renderHook(() => useAutoSave({
    projectId: "p", branch: "main", classIri: COURT, classDetail: loaded, detailLoadedAt: 5, savedFormRef, toForm, canEdit: true, onUpdateClass,
  }));
  const write = (comments: typeof said) => useDraftStore.getState().setDraft(draftKey("p", "main", COURT), { ...toForm(loaded), comments, base: toForm(loaded), updatedAt: 1 });
  act(() => write(said));
  let first!: Promise<boolean>;
  act(() => { first = result.current.flushToGit("manual"); });
  act(() => write(extended));
  await act(async () => { finishFirst(); await first; });
  act(() => { void result.current.flushToGit("manual"); });

  const { rebase } = onUpdateClass.mock.calls[1][2]!;
  // The class holds the first save, and someone else's parent.
  expect(rebase(detail({ comments: said, parent_iris: ["https://example.test/Body"] }))).toMatchObject({ comments: extended, parent_iris: ["https://example.test/Body"] });
  // An answer from before the first save takes nothing away.
  expect(rebase(loaded)).toMatchObject({ comments: extended });
  await act(async () => { finishFirst(); });
  expect(savedFormRef.current).toMatchObject({ comments: extended });
  // Cancel puts the loaded form back, which builds on no save.
  act(() => result.current.discardDraft());
  expect(savedFormRef.current).toBeNull();
});
