import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useFormRefresh } from "@/lib/hooks/useFormRefresh";

const form = (...comments: string[]) => ({ comments: comments.map((value) => ({ value, lang: "en" })) });
type Form = ReturnType<typeof form>;

function open(loaded: Form, mine: Form) {
  const [loadedRef, savedRef] = [{ current: null as object | null }, { current: null as object | null }];
  const apply = vi.fn();
  const { rerender } = renderHook((detail: Form) => useFormRefresh({ detail, isEditing: true, loadedRef, savedRef, form: mine, toForm: (from: Form) => from, apply }), { initialProps: loaded });
  return { loadedRef, savedRef, apply, refresh: rerender };
}

it("moves a waiting draft to the saved form, and takes nothing in twice", () => {
  const { loadedRef, savedRef, apply, refresh } = open(form(), form("A court of appeal"));
  savedRef.current = form("A court");
  refresh(form("A court"));
  expect(apply).toHaveBeenCalledExactlyOnceWith({});
  expect(loadedRef.current).toEqual(form("A court"));
  expect(savedRef.current).toBeNull();
});

it("still takes in what someone else added since the save", () => {
  const { savedRef, apply, refresh } = open(form(), form("A court of appeal"));
  savedRef.current = form("A court");
  refresh(form("A court", "Theirs"));
  expect(apply).toHaveBeenCalledExactlyOnceWith(form("A court of appeal", "Theirs"));
});

it("keeps the save in mind when an answer from before it arrives", () => {
  const { savedRef, apply, refresh } = open(form(), form("A court"));
  savedRef.current = form("A court");
  refresh(form());
  expect(apply).not.toHaveBeenCalled();
  expect(savedRef.current).toEqual(form("A court"));
});
