import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import type { ContextType, ReactNode } from "react";
import type { Session } from "next-auth";
import { SessionContext } from "next-auth/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DraftSessionGuard } from "@/components/auth/DraftSessionGuard";
import { IndividualDetailPanel } from "@/components/editor/IndividualDetailPanel";
import { PropertyDetailPanel } from "@/components/editor/PropertyDetailPanel";
import { useAutoSave } from "@/lib/hooks/useAutoSave";
import { draftKey, useDraftStore, type DraftEntry } from "@/lib/stores/draftStore";

// The guard, store, panels, and autosave hook all run for real.
vi.mock("@/lib/context/ToastContext", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/lib/hooks/useIriLabels", () => ({ useIriLabels: () => ({}) }));

const NS = "http://example.org/ont#";
const source = `@prefix ex: <${NS}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
ex:p a owl:ObjectProperty ; rdfs:label "Thing"@en .
ex:i a owl:NamedIndividual ; rdfs:label "Thing"@en .
`;

const reset = () => { localStorage.clear(); useDraftStore.setState({ ownerId: null, drafts: {}, otherDrafts: {} }); };
beforeEach(reset);
afterEach(() => { cleanup(); reset(); });

/** One visit by an account: `leave` is a navigation, and "browser closed" is a visit whose save never ran. */
function visit(id: string | null, kind: "property" | "individual", save = vi.fn(async () => {})) {
  const data: Session | null = id ? { user: { id }, accessToken: `${id}-token`, expires: "2099-01-01T00:00:00Z" } : null;
  const form = kind === "property"
    ? <PropertyDetailPanel projectId="p1" branch="main" propertyIri={`${NS}p`} sourceContent={source} canEdit onUpdateProperty={save} />
    : <IndividualDetailPanel projectId="p1" branch="main" individualIri={`${NS}i`} sourceContent={source} canEdit onUpdateIndividual={save} />;
  const page = (content: ReactNode) => (
    <SessionContext.Provider value={{ data, status: data ? "authenticated" : "unauthenticated", update: async () => data } as ContextType<typeof SessionContext>}>
      <DraftSessionGuard /><TooltipProvider>{content}</TooltipProvider>
    </SessionContext.Provider>
  );
  // A form opens only after the session is known: it needs the member's role in the project.
  const view = render(page(null));
  view.rerender(page(form));
  return { save, leave: view.unmount };
}

async function editThatFailsToSave(id: string | null, kind: "property" | "individual") {
  const first = visit(id, kind, vi.fn(async () => { throw new Error("offline"); }));
  const field = await screen.findByDisplayValue("Thing");
  fireEvent.change(field, { target: { value: "Renamed" } });
  fireEvent.blur(field);
  await waitFor(() => expect(Object.keys(useDraftStore.getState().drafts)).toHaveLength(1));
  first.leave();
  await waitFor(() => expect(first.save).toHaveBeenCalledOnce());
}

describe.each(["property", "individual"] as const)("an unsaved %s edit", (kind) => {
  it.each([["another session", "bea"], ["a signed-out visit", null]])("stays out of %s and waits for its author", async (_who, next) => {
    await editThatFailsToSave("ada", kind);

    const other = visit(next, kind);
    await screen.findByDisplayValue("Thing");
    expect(screen.queryByDisplayValue("Renamed")).toBeNull();
    other.leave();
    await Promise.resolve();
    expect(other.save).not.toHaveBeenCalled();

    const back = visit("ada", kind);
    await screen.findByDisplayValue("Renamed");
    back.leave();
    await waitFor(() => expect(back.save).toHaveBeenCalledOnce());
  });

  it("comes back after a reload, once the session is known", async () => {
    await editThatFailsToSave("ada", kind);
    const stored = localStorage.getItem("ontokit-drafts")!;
    useDraftStore.setState({ ownerId: null, drafts: {}, otherDrafts: {} });
    localStorage.setItem("ontokit-drafts", stored);
    await useDraftStore.persist.rehydrate();
    expect(useDraftStore.getState().drafts).toEqual({});

    visit("ada", kind);
    await screen.findByDisplayValue("Renamed");
  });
});

it("gives a class form that opened first its draft once the session is known", () => {
  const draft: DraftEntry = { labels: [{ value: "Renamed", lang: "en" }], comments: [], parentIris: [], parentLabels: {}, annotations: [], relationships: [], updatedAt: 1 };
  useDraftStore.setState({ otherDrafts: { ada: { [draftKey("p1", "main", `${NS}C`)]: draft } } });
  const { result } = renderHook(() => useAutoSave({ projectId: "p1", branch: "main", classIri: `${NS}C`, classDetail: null, canEdit: true }));
  expect(result.current.restoredDraft).toBeNull();
  act(() => useDraftStore.getState().setOwner("ada"));
  expect(result.current.restoredDraft).toEqual(draft);
});
