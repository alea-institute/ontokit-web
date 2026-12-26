import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ClassDetailPanel } from "@/components/editor/ClassDetailPanel";
import { projectOntologyApi, type OWLClassDetail } from "@/lib/api/client";
import { useDraftStore } from "@/lib/stores/draftStore";

vi.mock("@/lib/context/ToastContext", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

const detail = (iri: string) => ({
  iri, labels: [{ value: "Forum", lang: "en" }], comments: [], parent_iris: [], parent_labels: {}, annotations: [],
  deprecated: false, equivalent_iris: [], disjoint_iris: [], child_count: 0, instance_count: 0, is_defined: true,
}) as OWLClassDetail;

beforeEach(() => {
  localStorage.clear(); useDraftStore.setState({ drafts: {} });
  vi.spyOn(projectOntologyApi, "getClassDetail").mockImplementation(async (_project, iri) => detail(iri));
  vi.spyOn(projectOntologyApi, "searchEntities").mockResolvedValue({ results: [{ iri: "http://example.org/ont#Court", label: "Court", entity_type: "class", deprecated: false }], total: 1 });
});
afterEach(cleanup);

it("returns the focus to the button when the parent picker closes", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}><TooltipProvider>
      <ClassDetailPanel projectId="p" branch="main" classIri="http://example.org/ont#Forum" canEdit onUpdateClass={async () => {}} />
    </TooltipProvider></QueryClientProvider>,
  );
  const user = userEvent.setup();
  const addParent = () => screen.getByRole("button", { name: "Add parent" });
  (await screen.findByRole("button", { name: "Add parent" })).focus();
  await user.keyboard("{Enter}");
  expect(document.activeElement).toBe(screen.getByPlaceholderText("Search for a class..."));
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(addParent());

  await user.keyboard("{Enter}Court");
  (await screen.findByRole("button", { name: /Court/ })).focus();
  await user.keyboard("{Enter}");
  await screen.findByTitle("http://example.org/ont#Court");
  await waitFor(() => expect(document.activeElement).toBe(addParent()));

  // A click elsewhere keeps the place it chose.
  await user.click(addParent());
  await user.click(screen.getByDisplayValue("Forum"));
  expect(document.activeElement).toBe(screen.getByDisplayValue("Forum"));
});
