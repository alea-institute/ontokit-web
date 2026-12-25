"use client";

import { useEffect, useMemo, useState } from "react";
import { projectOntologyApi } from "@/lib/api/client";
import type { SiblingEntry } from "@/lib/graph/lineage";

const MAX_PARENTS = 8;

interface UseGraphSiblingsOptions {
  projectId: string;
  /** The focus class's direct parents. */
  parentIris: string[];
  accessToken?: string;
  branch?: string;
}

/**
 * Children of the focus class's parents, returned in parent order as each
 * request succeeds. The list includes the focus, which `buildGraphView` filters out.
 */
export function useGraphSiblings({ projectId, parentIris, accessToken, branch }: UseGraphSiblingsOptions): SiblingEntry[] {
  const parentsKey = parentIris.slice(0, MAX_PARENTS).join("\n");
  const request = useMemo(
    () => ({ projectId, accessToken, branch, parentsKey }),
    [projectId, accessToken, branch, parentsKey],
  );
  const [loaded, setLoaded] = useState<{ request: typeof request; entries: SiblingEntry[] }>();

  useEffect(() => {
    const { projectId, accessToken, branch, parentsKey } = request;
    if (!parentsKey) return;
    let cancelled = false;
    const entriesByParent: SiblingEntry[][] = [];

    parentsKey.split("\n").forEach(async (parent, index) => {
      const response = await projectOntologyApi.getClassChildren(projectId, parent, accessToken, branch)
        .catch(() => undefined);
      if (cancelled || !response) return;

      entriesByParent[index] = (response.nodes ?? []).map(node => ({
        id: node.iri,
        label: node.label,
        parentId: parent,
        childCount: node.child_count,
        deprecated: node.deprecated,
      }));
      setLoaded({ request, entries: entriesByParent.flat() });
    });

    return () => { cancelled = true; };
  }, [request]);

  return loaded?.request === request ? loaded.entries : EMPTY;
}

const EMPTY: SiblingEntry[] = [];
