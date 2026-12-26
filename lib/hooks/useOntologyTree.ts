"use client";

import { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { projectOntologyApi, type OWLClassTreeNode as ApiTreeNode } from "@/lib/api/client";
import type { ClassTreeNode } from "@/lib/ontology/types";
import type { DragMode } from "@/lib/hooks/useTreeDragDrop";

interface UseOntologyTreeOptions {
  projectId: string;
  accessToken?: string;
  /** Who is signed in. When this value changes, the tree reloads from scratch. */
  userId?: string;
  /** When this value changes, the tree reloads from scratch */
  branchKey?: string;
  /** True until `branchKey` is known. The tree waits, because the branch would start it over. */
  isBranchPending?: boolean;
}

interface ReparentSnapshot {
  previousNodes: ClassTreeNode[];
}

interface UseOntologyTreeReturn {
  nodes: ClassTreeNode[];
  totalClasses: number;
  isLoading: boolean;
  error: string | null;
  selectedIri: string | null;
  loadRootClasses: () => Promise<void>;
  expandNode: (iri: string) => Promise<void>;
  collapseNode: (iri: string) => void;
  selectNode: (iri: string) => void;
  navigateToNode: (iri: string) => Promise<void>;
  /** Optimistically insert a new node into the tree (before the save round-trips to the API) */
  /** Adds a node before the next fetch. Pass `select: false` to leave the selection where it is. */
  addOptimisticNode: (iri: string, label: string, parentIri?: string, options?: { select?: boolean }) => void;
  /** Optimistically remove a node from the tree by IRI */
  removeOptimisticNode: (iri: string) => void;
  /** Update a node's label in-place without affecting tree expansion state */
  updateNodeLabel: (iri: string, newLabel: string) => void;
  /** Collapse all expanded nodes */
  collapseAll: () => void;
  /** Collapse one level: collapse leaf-expanded nodes (expanded with no expanded children) */
  collapseOneLevel: () => void;
  /** Expand one level deeper (visible unexpanded nodes) */
  expandOneLevel: () => Promise<void>;
  /** Expand all nodes fully (loops until tree is fully expanded) */
  expandAllFully: () => Promise<void>;
  /** Whether any visible node can still be expanded */
  hasExpandableNodes: boolean;
  /** Whether any node is currently expanded */
  hasExpandedNodes: boolean;
  /** Whether expandAllFully is currently running */
  isExpandingAll: boolean;
  /** Optimistically move a node from one parent to another. Returns snapshot for rollback. */
  reparentOptimistic: (iri: string, oldParentIri: string | null, newParentIri: string | null, mode?: DragMode) => ReparentSnapshot;
  /** Rollback a reparent using the snapshot */
  rollbackReparent: (snapshot: ReparentSnapshot) => void;
}

/**
 * Convert API tree node to internal tree node format
 */
function apiNodeToTreeNode(apiNode: ApiTreeNode): ClassTreeNode {
  return {
    iri: apiNode.iri,
    label: apiNode.label,
    children: [],
    isExpanded: false,
    isLoading: false,
    hasChildren: apiNode.child_count > 0,
  };
}

/**
 * Update a node in the tree (recursive)
 */
function findNodeInTree(nodes: ClassTreeNode[], iri: string): ClassTreeNode | undefined {
  for (const node of nodes) {
    if (node.iri === iri) return node;
    const match = findNodeInTree(node.children, iri);
    if (match) return match;
  }
  return undefined;
}

function updateNodeInTree(
  nodes: ClassTreeNode[],
  iri: string,
  updater: (node: ClassTreeNode) => ClassTreeNode
): ClassTreeNode[] {
  return nodes.map((node) => {
    if (node.iri === iri) {
      return updater(node);
    }
    if (node.children.length > 0) {
      return {
        ...node,
        children: updateNodeInTree(node.children, iri, updater),
      };
    }
    return node;
  });
}

/**
 * Hook for managing ontology tree state with lazy-loading
 */
export function useOntologyTree({
  projectId,
  accessToken,
  userId,
  branchKey,
  isBranchPending = false,
}: UseOntologyTreeOptions): UseOntologyTreeReturn {
  const [nodes, setNodes] = useState<ClassTreeNode[]>([]);
  const nodesRef = useRef<ClassTreeNode[]>([]);
  // Keep ref in sync with state
  nodesRef.current = nodes;
  const [totalClasses, setTotalClasses] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedIri, setSelectedIri] = useState<string | null>(null);
  const scopeRef = useRef(0);
  const rootRequestRef = useRef(0);
  const navigationRef = useRef(0);
  const [isExpandingAll, setIsExpandingAll] = useState(false);

  // A session refresh replaces the token every so often, usually as the reader
  // returns to the tab. That is the same reader looking at the same tree, so only
  // signing in, signing out, or signing in as someone else counts as a change;
  // requests read the newest token here.
  const isSignedIn = !!accessToken;
  const accessTokenRef = useRef(accessToken);
  useLayoutEffect(() => { accessTokenRef.current = accessToken; }, [accessToken]);

  // Save handlers may keep a tree callback across a branch switch.
  const treeScope = useMemo(
    () => ({ projectId, isSignedIn, userId, branchKey }),
    [projectId, isSignedIn, userId, branchKey],
  );
  const activeTreeScope = useRef<typeof treeScope | null>(null);
  useLayoutEffect(() => {
    activeTreeScope.current = treeScope;
    return () => { activeTreeScope.current = null; };
  }, [treeScope]);

  // Send a request with the newest token. If it fails after a refresh has already
  // replaced that token, the refusal says nothing about the new one, so ask again.
  const withNewestToken = useCallback(async <T,>(request: (token?: string) => Promise<T>): Promise<T> => {
    for (;;) {
      const token = accessTokenRef.current;
      try {
        return await request(token);
      } catch (err) {
        const replaced = accessTokenRef.current && accessTokenRef.current !== token;
        if (!replaced || activeTreeScope.current !== treeScope) throw err;
      }
    }
  }, [treeScope]);

  // Reset tree state when the project, the branch, or the reader changes
  useEffect(() => {
    const scope = ++scopeRef.current;
    setNodes([]);
    setTotalClasses(0);
    setSelectedIri(null);
    setError(null);
    setIsLoading(false);
    setIsExpandingAll(false);
    return () => { scopeRef.current = scope + 1; };
  }, [treeScope]);

  /**
   * Load root classes
   */
  const loadRootClasses = useCallback(async () => {
    if (!treeScope.projectId) return;
    const scope = scopeRef.current;
    const request = ++rootRequestRef.current;
    const isCurrent = () => scope === scopeRef.current && request === rootRequestRef.current;

    setIsLoading(true);
    setError(null);

    try {
      const response = await withNewestToken((token) => projectOntologyApi.getRootClasses(treeScope.projectId, token, treeScope.branchKey));
      if (!isCurrent()) return;
      setNodes(response.nodes.map(apiNodeToTreeNode));
      setTotalClasses(response.total_classes);
    } catch (err) {
      if (!isCurrent()) return;
      const message = err instanceof Error ? err.message : "Failed to load ontology tree";
      setError(message);
    } finally {
      if (isCurrent()) setIsLoading(false);
    }
  }, [treeScope, withNewestToken]);

  /**
   * Expand a node and load its children
   */
  const expandNode = useCallback(
    async (iri: string) => {
      const scope = scopeRef.current;
      // Mark node as loading
      setNodes((prev) =>
        updateNodeInTree(prev, iri, (node) => ({
          ...node,
          isLoading: true,
        }))
      );

      try {
        const response = await withNewestToken((token) => projectOntologyApi.getClassChildren(treeScope.projectId, iri, token, treeScope.branchKey));
        if (scope !== scopeRef.current) return;
        const children = response.nodes.map(apiNodeToTreeNode);

        // Update node with children
        setNodes((prev) =>
          updateNodeInTree(prev, iri, (node) => ({
            ...node,
            children,
            isExpanded: true,
            isLoading: false,
          }))
        );
      } catch (err) {
        if (scope !== scopeRef.current) return;
        // Mark as not loading on error
        setNodes((prev) =>
          updateNodeInTree(prev, iri, (node) => ({
            ...node,
            isLoading: false,
          }))
        );
        console.error("Failed to expand node:", err);
      }
    },
    [treeScope, withNewestToken]
  );

  /**
   * Collapse a node
   */
  const collapseNode = useCallback((iri: string) => {
    setNodes((prev) =>
      updateNodeInTree(prev, iri, (node) => ({
        ...node,
        isExpanded: false,
      }))
    );
  }, []);

  /**
   * Select a node
   */
  const selectNode = useCallback((iri: string) => {
    navigationRef.current++;
    setSelectedIri(iri);
  }, []);

  /**
   * Navigate to a node by expanding its ancestors and selecting it
   */
  const navigateToNode = useCallback(
    async (iri: string) => {
      const scope = scopeRef.current;
      const navigation = ++navigationRef.current;
      const isCurrent = () => scope === scopeRef.current && navigation === navigationRef.current;
      try {
        // Fetch the ancestor path
        const response = await withNewestToken((token) => projectOntologyApi.getClassAncestors(treeScope.projectId, iri, token, treeScope.branchKey));
        if (!isCurrent()) return;
        const ancestorNodes = response.nodes;

        // Expand each ancestor in sequence
        // We always expand to ensure children are loaded, even if already expanded
        for (const ancestor of ancestorNodes) {
          await expandNode(ancestor.iri);
          if (!isCurrent()) return;
        }

        // Select the target node
        setSelectedIri(iri);
      } catch (err) {
        if (!isCurrent()) return;
        console.error("Failed to navigate to node:", err);
        // Still try to select the node even if navigation failed
        setSelectedIri(iri);
      }
    },
    [treeScope, withNewestToken, expandNode]
  );

  /** Fetch a class's children and keep any the server does not list yet. */
  const loadMissingChildren = useCallback((parentIri: string) => {
    void withNewestToken((token) => projectOntologyApi.getClassChildren(treeScope.projectId, parentIri, token, treeScope.branchKey)).then((response) => {
      if (activeTreeScope.current !== treeScope) return;
      const fetched = response.nodes.map(apiNodeToTreeNode);
      const fetchedIris = new Set(fetched.map((child) => child.iri));
      setNodes((prev) =>
        updateNodeInTree(prev, parentIri, (parent) => ({
          ...parent,
          children: [...fetched, ...parent.children.filter((child) => !fetchedIris.has(child.iri))],
        }))
      );
    }).catch((err) => {
      console.error("Failed to load existing children:", err);
    });
  }, [treeScope, withNewestToken]);

  /**
   * Optimistically add a new node to the tree.
   * If parentIri is given, the node is inserted as a child (parent is expanded).
   * Otherwise it is appended to the root list.
   */
  const addOptimisticNode = useCallback(
    (iri: string, label: string, parentIri?: string, options?: { select?: boolean }) => {
      if (activeTreeScope.current !== treeScope) return;
      const newNode: ClassTreeNode = {
        iri,
        label,
        children: [],
        isExpanded: false,
        isLoading: false,
        hasChildren: false,
      };

      if (parentIri) {
        const parent = findNodeInTree(nodesRef.current, parentIri);
        const parentUnloaded = !!parent && parent.hasChildren && parent.children.length === 0;
        // Insert as a child of the parent and expand the parent
        setNodes((prev) =>
          updateNodeInTree(prev, parentIri, (parent) => ({
            ...parent,
            children: parent.children.some((child) => child.iri === iri) ? parent.children : [...parent.children, newNode],
            hasChildren: true,
            isExpanded: true,
          }))
        );
        // Expanding a parent whose children were never fetched would show the
        // new node alone, so fetch the rest and keep nodes the server lacks.
        if (parentUnloaded) {
          loadMissingChildren(parentIri);
        }
      } else {
        // Append to root list
        setNodes((prev) => [...prev, newNode]);
      }

      setTotalClasses((prev) => prev + 1);
      if (options?.select !== false) setSelectedIri(iri);
    },
    [treeScope, loadMissingChildren]
  );

  /**
   * Optimistically remove a node from the tree by IRI.
   * Clears selection if the removed node was selected.
   */
  const removeOptimisticNode = useCallback(
    (iri: string) => {
      const filterNodes = (items: ClassTreeNode[]): ClassTreeNode[] =>
        items
          .filter((node) => node.iri !== iri)
          .map((node) =>
            node.children.length > 0
              ? { ...node, children: filterNodes(node.children) }
              : node
          );

      setNodes((prev) => filterNodes(prev));
      setTotalClasses((prev) => Math.max(0, prev - 1));
      setSelectedIri((prev) => (prev === iri ? null : prev));
    },
    []
  );

  /**
   * Update a node's label in-place without affecting tree expansion state.
   */
  const updateNodeLabel = useCallback(
    (iri: string, newLabel: string) => {
      setNodes((prev) =>
        updateNodeInTree(prev, iri, (node) => ({
          ...node,
          label: newLabel,
        }))
      );
    },
    []
  );

  /**
   * Collapse all expanded nodes in the tree.
   */
  const collapseAll = useCallback(() => {
    const collapseTree = (items: ClassTreeNode[]): ClassTreeNode[] =>
      items.map((node) => ({
        ...node,
        isExpanded: false,
        children: node.children.length > 0 ? collapseTree(node.children) : node.children,
      }));
    setNodes((prev) => collapseTree(prev));
  }, []);

  /**
   * Collapse one level: collapses "leaf-expanded" nodes (expanded with no expanded children).
   * This is the inverse of expandOneLevel — it peels back the expansion frontier.
   */
  const collapseOneLevel = useCallback(() => {
    setNodes((prev) => {
      const collapse = (items: ClassTreeNode[]): ClassTreeNode[] =>
        items.map((node) => {
          if (!node.isExpanded) return node;
          const hasExpandedChild = node.children.some((c) => c.isExpanded);
          if (!hasExpandedChild) return { ...node, isExpanded: false };
          return { ...node, children: collapse(node.children) };
        });
      return collapse(prev);
    });
  }, []);

  /**
   * Collect all visible unexpanded nodes that have children.
   */
  const collectUnexpanded = useCallback((items: ClassTreeNode[]): string[] => {
    const result: string[] = [];
    for (const node of items) {
      if ((node.hasChildren || node.children.length > 0) && !node.isExpanded) {
        result.push(node.iri);
      }
      if (node.isExpanded && node.children.length > 0) {
        result.push(...collectUnexpanded(node.children));
      }
    }
    return result;
  }, []);

  /**
   * Expand one level deeper (visible unexpanded nodes).
   */
  const expandOneLevel = useCallback(async () => {
    const irisToExpand = collectUnexpanded(nodes);
    await Promise.all(irisToExpand.map((iri) => expandNode(iri)));
  }, [nodes, expandNode, collectUnexpanded]);

  /**
   * Expand all nodes fully by looping expansion rounds until the tree is fully expanded.
   * Caps at MAX_ROUNDS rounds or MAX_NODES visible nodes to avoid runaway expansion.
   */
  const expandAllFully = useCallback(async () => {
    const scope = scopeRef.current;
    const MAX_ROUNDS = 20;
    const MAX_NODES = 500;
    setIsExpandingAll(true);
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        // Peek at latest state via setNodes functional updater
        const frontier = await new Promise<string[]>((resolve) => {
          setNodes((currentNodes) => {
            const countVisible = (items: ClassTreeNode[]): number => {
              let count = items.length;
              for (const node of items) {
                if (node.isExpanded && node.children.length > 0) {
                  count += countVisible(node.children);
                }
              }
              return count;
            };
            if (countVisible(currentNodes) >= MAX_NODES) {
              resolve([]);
              return currentNodes;
            }
            resolve(collectUnexpanded(currentNodes));
            return currentNodes; // no-op — same reference, no re-render
          });
        });
        if (scope !== scopeRef.current || frontier.length === 0) break;
        await Promise.all(frontier.map((iri) => expandNode(iri)));
        if (scope !== scopeRef.current) break;
      }
    } finally {
      if (scope === scopeRef.current) setIsExpandingAll(false);
    }
  }, [expandNode, collectUnexpanded]);

  // Computed booleans for disabled state
  const hasExpandableNodes = useMemo(() => {
    const check = (items: ClassTreeNode[]): boolean => {
      for (const node of items) {
        if ((node.hasChildren || node.children.length > 0) && !node.isExpanded) return true;
        if (node.isExpanded && node.children.length > 0 && check(node.children)) return true;
      }
      return false;
    };
    return check(nodes);
  }, [nodes]);

  const hasExpandedNodes = useMemo(() => {
    return nodes.some((node) => node.isExpanded);
  }, [nodes]);

  /**
   * Optimistically reparent a node, leaving the rows the class keeps: "add"
   * keeps its old parent, and a move keeps every parent but the one it left.
   * Returns a snapshot that can be used to rollback.
   */
  const reparentOptimistic = useCallback(
    (iri: string, oldParentIri: string | null, newParentIri: string | null, mode: DragMode = "move"): ReparentSnapshot => {
      // Capture snapshot synchronously before React processes the updater
      const snapshot: ReparentSnapshot = { previousNodes: nodesRef.current };
      const target = newParentIri ? findNodeInTree(nodesRef.current, newParentIri) : undefined;

      setNodes((prev) => {

        // Find the node to move (deep clone its subtree)
        const findAndClone = (items: ClassTreeNode[]): ClassTreeNode | null => {
          for (const node of items) {
            if (node.iri === iri) return { ...node };
            if (node.children.length > 0) {
              const found = findAndClone(node.children);
              if (found) return found;
            }
          }
          return null;
        };

        const movingNode = findAndClone(prev);
        if (!movingNode) return prev;

        // Step 1: Remove the rows the class loses. A root class loses its root
        // row by gaining a parent, and a class made a root loses every other row.
        const losesRow = (parentIri: string | null) =>
          newParentIri === null || (parentIri === oldParentIri && (mode === "move" || parentIri === null));
        const removeFromTree = (items: ClassTreeNode[], parentIri: string | null = null): ClassTreeNode[] =>
          (losesRow(parentIri) ? items.filter((n) => n.iri !== iri) : items).map((n) => {
            if (n.children.length === 0) return n;
            const children = removeFromTree(n.children, n.iri);
            const lostChild = n.children.length !== children.length;
            return { ...n, children, hasChildren: children.length > 0 || (n.hasChildren && !lostChild) };
          });

        let result = removeFromTree(prev);

        // Step 2: Insert under new parent (or root)
        if (newParentIri) {
          result = updateNodeInTree(result, newParentIri, (parent) => ({
            ...parent,
            children: parent.children.some((child) => child.iri === iri) ? parent.children : [...parent.children, movingNode],
            hasChildren: true,
            isExpanded: true,
          }));
        } else {
          // Add to root
          result = [...result, movingNode];
        }

        return result;
      });

      // The target may be collapsed with children nobody has loaded yet.
      if (target?.hasChildren && target.children.length === 0) loadMissingChildren(target.iri);

      return snapshot;
    },
    [loadMissingChildren],
  );

  /**
   * Rollback a reparent using the snapshot.
   */
  const rollbackReparent = useCallback((snapshot: ReparentSnapshot) => {
    setNodes(snapshot.previousNodes);
  }, []);

  // Load root classes on mount
  useEffect(() => {
    if (!isBranchPending) loadRootClasses();
  }, [loadRootClasses, isBranchPending]);

  // A load refused for an expired token gets another try once a new one arrives.
  // When the refusal arrives after the new token, withNewestToken has already retried.
  const loadFailedRef = useRef(false);
  loadFailedRef.current = error !== null;
  useEffect(() => {
    if (accessToken && loadFailedRef.current) loadRootClasses();
  }, [accessToken, loadRootClasses]);

  return {
    nodes,
    totalClasses,
    isLoading: isLoading || isBranchPending,
    error,
    selectedIri,
    loadRootClasses,
    expandNode,
    collapseNode,
    selectNode,
    navigateToNode,
    addOptimisticNode,
    removeOptimisticNode,
    updateNodeLabel,
    collapseAll,
    collapseOneLevel,
    expandOneLevel,
    expandAllFully,
    hasExpandableNodes,
    hasExpandedNodes,
    isExpandingAll,
    reparentOptimistic,
    rollbackReparent,
  };
}
