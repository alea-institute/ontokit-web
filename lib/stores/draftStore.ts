import { create } from "zustand";
import { persist, createJSONStorage, type PersistStorage } from "zustand/middleware";
import type { LocalizedString, AnnotationUpdate } from "@/lib/api/client";
import type { RelationshipGroup } from "@/components/editor/standard/RelationshipSection";
import type { PropertyType, PropertyAssertion } from "@/lib/ontology/entityDetailExtractors";

/** Class draft entry (backward-compatible: drafts without entityType are treated as class) */
export interface DraftEntry {
  entityType?: "class";
  labels: LocalizedString[];
  comments: LocalizedString[];
  parentIris: string[];
  parentLabels: Record<string, string>;
  annotations: AnnotationUpdate[];
  relationships: RelationshipGroup[];
  /** The form as loaded before these edits. Drafts saved by older versions lack it. */
  base?: object;
  updatedAt: number;
}

/** Property draft entry */
export interface PropertyDraftEntry {
  entityType: "property";
  propertyType: PropertyType;
  labels: LocalizedString[];
  comments: LocalizedString[];
  definitions: LocalizedString[];
  domainIris: string[];
  rangeIris: string[];
  parentIris: string[];
  inverseOf: string | null;
  characteristics: string[];
  annotations: AnnotationUpdate[];
  relationships: RelationshipGroup[];
  deprecated: boolean;
  equivalentIris: string[];
  disjointIris: string[];
  /** The form as loaded before these edits. Drafts saved by older versions lack it. */
  base?: object;
  updatedAt: number;
}

/** Individual draft entry */
export interface IndividualDraftEntry {
  entityType: "individual";
  labels: LocalizedString[];
  comments: LocalizedString[];
  definitions: LocalizedString[];
  typeIris: string[];
  sameAsIris: string[];
  differentFromIris: string[];
  objectPropertyAssertions: PropertyAssertion[];
  dataPropertyAssertions: PropertyAssertion[];
  annotations: AnnotationUpdate[];
  relationships: RelationshipGroup[];
  deprecated: boolean;
  /** The form as loaded before these edits. Drafts saved by older versions lack it. */
  base?: object;
  updatedAt: number;
}

export type AnyDraftEntry = DraftEntry | PropertyDraftEntry | IndividualDraftEntry;

/** Composite key: "projectId:branch:classIri" */
export function draftKey(projectId: string, branch: string, classIri: string): string {
  return `${projectId}:${branch}:${classIri}`;
}

type Drafts = Record<string, AnyDraftEntry>;

/** Holds the drafts written while nobody is signed in. No account has an empty id. */
const SIGNED_OUT = "";

interface DraftState {
  /** The account whose drafts are open, or null while signed out. */
  ownerId: string | null;
  /** That account's drafts. */
  drafts: Drafts;
  /** Everyone else's drafts on this browser, by account. They wait here until their author returns. */
  otherDrafts: Record<string, Drafts>;
  setOwner: (ownerId: string | null) => void;
  setDraft: (key: string, data: AnyDraftEntry) => void;
  clearDraft: (key: string) => void;
  getDraft: (key: string) => AnyDraftEntry | undefined;
  hasDraft: (key: string) => boolean;
  getDraftIris: (projectId: string, branch: string) => string[];
  clearAllDrafts: (projectId: string, branch: string) => void;
}

function allDrafts({ ownerId, drafts, otherDrafts }: Pick<DraftState, "ownerId" | "drafts" | "otherDrafts">): Record<string, Drafts> {
  return { ...otherDrafts, [ownerId ?? SIGNED_OUT]: drafts };
}

function openDrafts(ownerId: string | null, all: Record<string, Drafts>) {
  const { [ownerId ?? SIGNED_OUT]: drafts = {}, ...otherDrafts } = all;
  return { ownerId, drafts, otherDrafts };
}

type StoredDrafts = Pick<DraftState, "drafts" | "otherDrafts">;

/**
 * Each tab holds its own copy of the drafts, and several tabs share one stored
 * copy. A tab writes only the drafts it changed, so that it does not erase one
 * that another tab stored after this tab last read them.
 */
function sharedStorage(): PersistStorage<StoredDrafts> | undefined {
  const stored = createJSONStorage<StoredDrafts>(() => localStorage);
  if (!stored) return undefined;
  let known: Record<string, Drafts> = {};
  const byAccount = (state: Partial<StoredDrafts> | undefined) =>
    allDrafts({ ownerId: null, drafts: state?.drafts ?? {}, otherDrafts: state?.otherDrafts ?? {} });

  /** The stored copy, or null when there is none or it cannot be read. */
  const readStored = (name: string) => {
    try {
      return stored.getItem(name) as { state?: StoredDrafts } | null;
    } catch {
      return null;
    }
  };

  return {
    getItem: (name) => {
      const value = stored.getItem(name) as ReturnType<PersistStorage<StoredDrafts>["getItem"]> & { state?: StoredDrafts } | null;
      known = byAccount(value?.state);
      return value;
    },
    setItem: (name, value) => {
      const mine = byAccount(value.state);
      const copy = readStored(name);
      const theirs = byAccount(copy?.state);
      // With no copy to add to, such as after the browser cleared it, write every draft of this tab.
      const written = copy ? known : {};
      for (const account of new Set([...Object.keys(written), ...Object.keys(mine)])) {
        const [before = {}, now = {}] = [written[account], mine[account]];
        const kept = { ...theirs[account] };
        for (const key of new Set([...Object.keys(before), ...Object.keys(now)])) {
          if (before[key] === now[key]) continue;
          // Another tab stored a newer text, as while this one could not write.
          if (kept[key]?.updatedAt > (now[key] ?? before[key]).updatedAt) continue;
          if (now[key]) kept[key] = now[key];
          else delete kept[key];
        }
        theirs[account] = kept;
      }
      const { drafts, otherDrafts } = openDrafts(null, theirs);
      stored.setItem(name, { ...value, state: { drafts, otherDrafts } });
      // Only now: a write that fails, as in a full storage, leaves its drafts for the next one.
      known = mine;
    },
    removeItem: (name) => {
      known = {};
      return stored.removeItem(name);
    },
  };
}

export const useDraftStore = create<DraftState>()(
  persist(
    (set, get) => ({
      ownerId: null,
      drafts: {},
      otherDrafts: {},

      setOwner: (ownerId) =>
        set((state) => (state.ownerId === ownerId ? state : openDrafts(ownerId, allDrafts(state)))),

      setDraft: (key, data) =>
        set((state) => ({
          drafts: { ...state.drafts, [key]: data },
        })),

      clearDraft: (key) =>
        set((state) => {
          const { [key]: _, ...rest } = state.drafts;
          return { drafts: rest };
        }),

      getDraft: (key) => get().drafts[key],

      hasDraft: (key) => key in get().drafts,

      getDraftIris: (projectId, branch) => {
        const prefix = `${projectId}:${branch}:`;
        return Object.keys(get().drafts)
          .filter((k) => k.startsWith(prefix))
          .map((k) => k.slice(prefix.length));
      },

      clearAllDrafts: (projectId, branch) =>
        set((state) => {
          const prefix = `${projectId}:${branch}:`;
          const remaining: Record<string, AnyDraftEntry> = {};
          for (const [k, v] of Object.entries(state.drafts)) {
            if (!k.startsWith(prefix)) remaining[k] = v;
          }
          return { drafts: remaining };
        }),
    }),
    {
      name: "ontokit-drafts",
      storage: sharedStorage(),
      // The owner is not kept: a reload shows an account's drafts only once its session is known.
      partialize: (state) => {
        const { drafts, otherDrafts } = openDrafts(null, allDrafts(state));
        return { drafts, otherDrafts };
      },
      merge: (persisted, current) => {
        const kept = persisted as Partial<DraftState> | undefined;
        return {
          ...current,
          ...openDrafts(current.ownerId, allDrafts({ ownerId: null, drafts: kept?.drafts ?? {}, otherDrafts: kept?.otherDrafts ?? {} })),
        };
      },
    },
  ),
);
