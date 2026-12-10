import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getClassChildren = vi.fn();
vi.mock("@/lib/api/client", () => ({
  projectOntologyApi: { getClassChildren: (...args: unknown[]) => getClassChildren(...args) },
}));

import { useGraphSiblings } from "@/lib/hooks/useGraphSiblings";

const tree = (...names: string[]) => ({ nodes: names.map(name => ({ iri: name, label: name, child_count: 1, deprecated: false })), total_classes: names.length });

function deferredTree() {
  let resolve!: (value: ReturnType<typeof tree>) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<ReturnType<typeof tree>>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe("useGraphSiblings", () => {
  beforeEach(() => { getClassChildren.mockReset(); });

  it("asks nothing when the focus has no parents", () => {
    const { result } = renderHook(() => useGraphSiblings({ projectId: "p", parentIris: [] }));
    expect(result.current).toEqual([]);
    expect(getClassChildren).not.toHaveBeenCalled();
  });

  it("lists each parent's children with the parent they came from", async () => {
    getClassChildren.mockImplementation(async (_project: string, parent: string) => parent === "Mammal" ? tree("Dog", "Cat") : tree("Dog", "Hamster"));
    const { result } = renderHook(() => useGraphSiblings({ projectId: "p", parentIris: ["Mammal", "Pet"], accessToken: "t", branch: "b" }));
    await waitFor(() => expect(result.current).toHaveLength(4));
    expect(result.current).toContainEqual({ id: "Cat", label: "Cat", parentId: "Mammal", childCount: 1, deprecated: false });
    expect(result.current).toContainEqual(expect.objectContaining({ id: "Hamster", parentId: "Pet" }));
    expect(getClassChildren).toHaveBeenCalledWith("p", "Mammal", "t", "b");
  });

  it("publishes the second parent while the first is pending and then groups children in parent order", async () => {
    const mammal = deferredTree();
    const pet = deferredTree();
    getClassChildren.mockReturnValueOnce(mammal.promise).mockReturnValueOnce(pet.promise);
    const { result } = renderHook(() => useGraphSiblings({ projectId: "p", parentIris: ["Mammal", "Pet"] }));
    expect(getClassChildren).toHaveBeenCalledTimes(2);

    await act(async () => { pet.resolve(tree("Hamster", "Ferret")); });
    expect(result.current.map(({ id, parentId }) => [id, parentId])).toEqual([
      ["Hamster", "Pet"],
      ["Ferret", "Pet"],
    ]);

    await act(async () => { mammal.resolve(tree("Cat", "Dog")); });
    expect(result.current.map(({ id, parentId }) => [id, parentId])).toEqual([
      ["Cat", "Mammal"],
      ["Dog", "Mammal"],
      ["Hamster", "Pet"],
      ["Ferret", "Pet"],
    ]);
  });

  it("keeps the siblings it could load when one parent's request fails", async () => {
    const mammal = deferredTree();
    const pet = deferredTree();
    getClassChildren.mockReturnValueOnce(mammal.promise).mockReturnValueOnce(pet.promise);
    const { result } = renderHook(() => useGraphSiblings({
      projectId: "p",
      parentIris: ["Mammal", "Pet"],
    }));

    await act(async () => { mammal.resolve(tree("Cat")); });
    const visible = [
      { id: "Cat", label: "Cat", parentId: "Mammal", childCount: 1, deprecated: false },
    ];
    expect(result.current).toEqual(visible);

    await act(async () => { pet.reject(new Error("down")); });
    expect(result.current).toEqual(visible);
  });

  it("requests only the first eight parents", () => {
    const parents = Array.from({ length: 10 }, (_, index) => `Parent ${index}`);
    getClassChildren.mockReturnValue(deferredTree().promise);
    renderHook(() => useGraphSiblings({ projectId: "p", parentIris: parents }));

    expect(getClassChildren.mock.calls.map(([, parent]) => parent)).toEqual(parents.slice(0, 8));
  });

  it.each([
    { change: "focus parents", parentIris: ["Pet"], branch: "main" },
    { change: "branch", parentIris: ["Mammal"], branch: "draft" },
  ])("ignores a late response after changing $change", async ({ parentIris, branch }) => {
    const previous = deferredTree();
    const current = deferredTree();
    getClassChildren.mockReturnValueOnce(previous.promise).mockReturnValueOnce(current.promise);
    const { result, rerender } = renderHook(
      (props) => useGraphSiblings({ projectId: "p", ...props }),
      { initialProps: { parentIris: ["Mammal"], branch: "main" } },
    );

    rerender({ parentIris, branch });
    expect(getClassChildren).toHaveBeenLastCalledWith("p", parentIris[0], undefined, branch);
    await act(async () => { current.resolve(tree("Current sibling")); });
    await act(async () => { previous.resolve(tree("Old sibling")); });
    expect(result.current.map(({ id, parentId }) => [id, parentId])).toEqual([
      ["Current sibling", parentIris[0]],
    ]);
  });

  it("drops the previous focus's siblings as soon as the parents change", async () => {
    getClassChildren.mockResolvedValue(tree("Cat"));
    const { result, rerender } = renderHook(({ parents }) => useGraphSiblings({ projectId: "p", parentIris: parents }), { initialProps: { parents: ["Mammal"] } });
    await waitFor(() => expect(result.current).toHaveLength(1));
    getClassChildren.mockReturnValue(new Promise(() => {}));
    rerender({ parents: ["Pet"] });
    expect(result.current).toEqual([]);
  });
});
