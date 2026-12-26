import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { ClassDetailPanel } from "@/components/editor/ClassDetailPanel";
import { ToastProvider } from "@/lib/context/ToastContext";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { projectOntologyApi, type OWLClassDetail } from "@/lib/api/client";
import { lintApi } from "@/lib/api/lint";
import { useDraftStore } from "@/lib/stores/draftStore";
import { llmHookHarness } from "@/__tests__/fixtures/llm-hook-harness";

vi.mock("@/lib/hooks/useTranslationConfig", () => ({ useTranslationConfig: () => ({}) }));
vi.mock("@/lib/hooks/useTranslationState", () => ({ useTranslationState: () => ({}) }));

const COURT = "https://example.test/Court";
const detail = (label: string) => ({
  iri: COURT, labels: [{ value: label, lang: "en" }], comments: [], deprecated: false, parent_iris: [], parent_labels: {},
  equivalent_iris: [], disjoint_iris: [], child_count: 0, instance_count: 0, is_defined: true, annotations: [],
}) as unknown as OWLClassDetail;

function deferDetail() {
  let resolve!: (value: OWLClassDetail) => void, reject!: (error: Error) => void;
  vi.spyOn(projectOntologyApi, "getClassDetail").mockReturnValue(new Promise((yes, no) => { resolve = yes; reject = no; }));
  return { resolve: (label: string) => act(async () => resolve(detail(label))), reject: (message: string) => act(async () => reject(new Error(message))) };
}

async function openForm() {
  const first = deferDetail();
  const { wrapper } = llmHookHarness();
  const panel = (refreshKey: number) => (
    <TooltipProvider>
      <ToastProvider>
        <ClassDetailPanel projectId="p" classIri={COURT} branch="main" accessToken="t" canEdit onUpdateClass={vi.fn()} refreshKey={refreshKey} />
      </ToastProvider>
    </TooltipProvider>
  );
  const view = render(panel(0), { wrapper });
  await first.resolve("Court");
  const field = await waitFor(() => screen.getByDisplayValue("Court"));
  return { field: field as HTMLInputElement, refresh: () => view.rerender(panel(1)) };
}

beforeEach(() => {
  localStorage.clear();
  useDraftStore.setState({ drafts: {}, otherDrafts: {}, ownerId: null });
  vi.spyOn(lintApi, "getIssues").mockResolvedValue({ items: [], total: 0, limit: 50, skip: 0 });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], groups: [], events: [], total: 0 }), { headers: { "content-type": "application/json" } })));
});

it("keeps the focus and every key while the class refreshes after a save", async () => {
  const { field, refresh } = await openForm();
  await userEvent.click(field);
  await userEvent.keyboard(" of");
  const again = deferDetail();
  refresh();
  await userEvent.keyboard(" ap");
  await again.resolve("Court");
  await userEvent.keyboard("peal");
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe("Court of appeal");
});

it("keeps what is typed when a refresh fails", async () => {
  const { field, refresh } = await openForm();
  await userEvent.type(field, " of appeal");
  const again = deferDetail();
  refresh();
  await again.reject("Service unavailable");
  expect(field.isConnected).toBe(true);
  expect(field.value).toBe("Court of appeal");
});
