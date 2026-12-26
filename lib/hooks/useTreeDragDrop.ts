"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import type { DragStartEvent, DragEndEvent, DragOverEvent } from "@dnd-kit/core";
import type { ClassTreeNode } from "@/lib/ontology/types";

/** What a tree row tells drag-and-drop: a class with two parents has a row under each. */
export interface TreeRowDndData {
  iri: string;
  /** The class this row sits beneath, or null at the root. */
  parentIri: string | null;
}

/** The entity behind a dragged row or a drop target. */
function iriOf(item: { id: string | number; data?: { current?: Partial<TreeRowDndData> } }): string {
  return item.data?.current?.iri ?? String(item.id);
}

export type DragMode = "move" | "add";

export interface DragState {
  /** IRI of the node currently being dragged */
  draggedIri: string | null;
  /** Label of the dragged node (for overlay) */
  draggedLabel: string | null;
  /** IRI of the node currently being hovered as drop target */
  dropTargetIri: string | null;
  /** Whether the current drop target is a valid destination */
  isValidDropTarget: boolean;
  /** Whether a drag is currently active */
  isDragActive: boolean;
  /** Current drag mode: move (default) or add (Alt key held) */
  dragMode: DragMode;
}

export interface UndoAction {
  classIri: string;
  classLabel: string;
  oldParentIris: string[];
  newParentIris: string[];
  /** Every parent the class had before the move, including any the tree does not show. */
  allOldParentIris?: string[];
}

/**
 * Give a class new parents. Resolves to all the parents it had before, when
 * known. `restoreParentIris` overrides the other lists with that exact set.
 */
export type ReparentHandler = (
  classIri: string,
  oldParentIris: string[],
  newParentIris: string[],
  mode: DragMode,
  restoreParentIris?: string[],
) => Promise<string[] | void>;

interface UseTreeDragDropOptions {
  nodes: ClassTreeNode[];
  canEdit: boolean;
  editingIri?: string | null;
  expandNode: (iri: string) => void;
  onReparent: ReparentHandler;
  /** Optional screen reader announcement callback */
  onAnnounce?: (message: string) => void;
}

interface UseTreeDragDropReturn {
  dragState: DragState;
  undoAction: UndoAction | null;
  handleDragStart: (event: DragStartEvent) => void;
  handleDragOver: (event: DragOverEvent) => void;
  handleDragEnd: (event: DragEndEvent) => void;
  handleDragCancel: () => void;
  handleUndo: () => void;
  clearUndo: () => void;
  /** Called when pointer enters a droppable node — starts auto-expand timer */
  handleDragEnterNode: (iri: string) => void;
  /** Called when pointer leaves a droppable node — cancels auto-expand timer */
  handleDragLeaveNode: () => void;
}

/**
 * Walk the tree to find a node by IRI.
 */
function findNode(nodes: ClassTreeNode[], iri: string): ClassTreeNode | null {
  for (const node of nodes) {
    if (node.iri === iri) return node;
    if (node.children.length > 0) {
      const found = findNode(node.children, iri);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Check if `candidateDescendantIri` is a descendant of `ancestorIri` in the tree.
 * Only checks expanded/loaded parts of the tree.
 */
function isDescendantOf(
  nodes: ClassTreeNode[],
  ancestorIri: string,
  candidateDescendantIri: string,
): boolean {
  const ancestorNode = findNode(nodes, ancestorIri);
  if (!ancestorNode) return false;
  return isInSubtree(ancestorNode.children, candidateDescendantIri);
}

function isInSubtree(children: ClassTreeNode[], targetIri: string): boolean {
  for (const child of children) {
    if (child.iri === targetIri) return true;
    if (child.children.length > 0 && isInSubtree(child.children, targetIri)) {
      return true;
    }
  }
  return false;
}

/**
 * Find the parent IRI of a node in the tree. Returns null if it's a root node.
 */
function findParentIri(
  nodes: ClassTreeNode[],
  targetIri: string,
  parentIri: string | null = null,
): string | null {
  for (const node of nodes) {
    if (node.iri === targetIri) return parentIri;
    if (node.children.length > 0) {
      const found = findParentIri(node.children, targetIri, node.iri);
      if (found !== null) return found;
    }
  }
  return null;
}

export function useTreeDragDrop({
  nodes,
  canEdit,
  editingIri,
  expandNode,
  onReparent,
  onAnnounce,
}: UseTreeDragDropOptions): UseTreeDragDropReturn {
  const [dragState, setDragState] = useState<DragState>({
    draggedIri: null,
    draggedLabel: null,
    dropTargetIri: null,
    isValidDropTarget: false,
    isDragActive: false,
    dragMode: "move",
  });

  const [undoAction, setUndoAction] = useState<UndoAction | null>(null);

  // The parent of the dragged row; undefined when the row does not say.
  const draggedParentRef = useRef<string | null | undefined>(undefined);

  // Alt-key tracking for drag mode
  const altKeyRef = useRef(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && dragState.isDragActive) {
        altKeyRef.current = true;
        setDragState((prev) => ({ ...prev, dragMode: "add" }));
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (!e.altKey && altKeyRef.current) {
        altKeyRef.current = false;
        if (dragState.isDragActive) {
          setDragState((prev) => ({ ...prev, dragMode: "move" }));
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [dragState.isDragActive]);

  // Auto-expand timer
  const autoExpandTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoExpandIriRef = useRef<string | null>(null);

  const cancelAutoExpand = useCallback(() => {
    if (autoExpandTimerRef.current) {
      clearTimeout(autoExpandTimerRef.current);
      autoExpandTimerRef.current = null;
    }
    autoExpandIriRef.current = null;
  }, []);

  useEffect(() => cancelAutoExpand, [cancelAutoExpand]);

  const handleDragEnterNode = useCallback(
    (iri: string) => {
      if (!dragState.isDragActive) return;
      cancelAutoExpand();

      const node = findNode(nodes, iri);
      if (node && node.hasChildren && !node.isExpanded) {
        autoExpandIriRef.current = iri;
        autoExpandTimerRef.current = setTimeout(() => {
          expandNode(iri);
          autoExpandTimerRef.current = null;
          autoExpandIriRef.current = null;
        }, 800);
      }
    },
    [dragState.isDragActive, nodes, expandNode, cancelAutoExpand],
  );

  const handleDragLeaveNode = useCallback(() => {
    cancelAutoExpand();
  }, [cancelAutoExpand]);

  /**
   * Validate whether dropping `draggedIri` on `targetIri` is allowed.
   */
  const validateDrop = useCallback(
    (draggedIri: string, targetIri: string | null): boolean => {
      if (!canEdit) return false;
      if (!targetIri) return false;

      // Can't drop on self
      if (draggedIri === targetIri) return false;

      // Can't drop on editing node
      if (editingIri && editingIri === draggedIri) return false;

      // Can't drop on a descendant (would create cycle)
      if (isDescendantOf(nodes, draggedIri, targetIri)) return false;

      // Check if target is already the current parent (in tree structure)
      const currentParent = draggedParentRef.current === undefined
        ? findParentIri(nodes, draggedIri) : draggedParentRef.current;
      if (currentParent === targetIri) return false;

      return true;
    },
    [canEdit, editingIri, nodes],
  );

  const handleDragStart = useCallback(
    (event: DragStartEvent) => {
      if (!canEdit) return;

      const iri = iriOf(event.active);
      const node = findNode(nodes, iri);

      // Don't allow dragging the currently editing node
      if (editingIri && editingIri === iri) return;

      draggedParentRef.current = (event.active.data?.current as TreeRowDndData | undefined)?.parentIri;
      setDragState({
        draggedIri: iri,
        draggedLabel: node?.label ?? iri,
        dropTargetIri: null,
        isValidDropTarget: false,
        isDragActive: true,
        dragMode: altKeyRef.current ? "add" : "move",
      });
    },
    [canEdit, nodes, editingIri],
  );

  const handleDragOver = useCallback(
    (event: DragOverEvent) => {
      const targetIri = event.over ? iriOf(event.over) : null;
      const draggedIri = dragState.draggedIri;
      if (!draggedIri) return;

      const isValid = validateDrop(draggedIri, targetIri);

      setDragState((prev) => ({
        ...prev,
        dropTargetIri: targetIri,
        isValidDropTarget: isValid,
      }));
    },
    [dragState.draggedIri, validateDrop],
  );

  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      cancelAutoExpand();

      const draggedIri = dragState.draggedIri;
      const targetId = event.over ? iriOf(event.over) : null;

      if (!draggedIri || !targetId) {
        setDragState({
          draggedIri: null,
          draggedLabel: null,
          dropTargetIri: null,
          isValidDropTarget: false,
          isDragActive: false,
          dragMode: "move",
        });
        return;
      }

      const isRootDrop = targetId === "root-drop-zone";
      const targetIri = isRootDrop ? null : targetId;

      // Validate
      if (!canEdit || editingIri === draggedIri || (!isRootDrop && !validateDrop(draggedIri, targetIri))) {
        setDragState({
          draggedIri: null,
          draggedLabel: null,
          dropTargetIri: null,
          isValidDropTarget: false,
          isDragActive: false,
          dragMode: "move",
        });
        return;
      }

      // Find current parent in tree
      const currentTreeParent = draggedParentRef.current === undefined
        ? findParentIri(nodes, draggedIri) : draggedParentRef.current;
      const draggedNode = findNode(nodes, draggedIri);
      const mode = dragState.dragMode;

      // For root drops — dropping on current root is a no-op
      if (isRootDrop && currentTreeParent === null) {
        setDragState({
          draggedIri: null,
          draggedLabel: null,
          dropTargetIri: null,
          isValidDropTarget: false,
          isDragActive: false,
          dragMode: "move",
        });
        return;
      }

      // Build old/new parent arrays
      // Note: the actual parent_iris from the class detail may differ from tree parent,
      // so the caller (handleReparentClass) will fetch the full detail first
      const oldParentIris = currentTreeParent ? [currentTreeParent] : [];
      const newParentIris = targetIri ? [targetIri] : [];

      // Reset drag state
      setDragState({
        draggedIri: null,
        draggedLabel: null,
        dropTargetIri: null,
        isValidDropTarget: false,
        isDragActive: false,
        dragMode: "move",
      });

      // Store undo info
      const undoInfo: UndoAction = {
        classIri: draggedIri,
        classLabel: draggedNode?.label ?? draggedIri,
        oldParentIris,
        newParentIris,
      };


      // Execute reparent
      try {
        const allOldParentIris = await onReparent(draggedIri, oldParentIris, newParentIris, mode);
        setUndoAction(allOldParentIris ? { ...undoInfo, allOldParentIris } : undoInfo);
        const targetNode = targetIri ? findNode(nodes, targetIri) : null;
        const targetLabel = targetNode?.label ?? (targetIri ? "root" : "root");
        onAnnounce?.(`Moved ${undoInfo.classLabel} under ${targetLabel}`);
      } catch {
        // Error handled by caller (toast + rollback)
        setUndoAction(null);
      }
    },
    [canEdit, editingIri, dragState.draggedIri, dragState.dragMode, nodes, validateDrop, cancelAutoExpand, onReparent, onAnnounce],
  );

  const handleDragCancel = useCallback(() => {
    cancelAutoExpand();
    setDragState({
      draggedIri: null,
      draggedLabel: null,
      dropTargetIri: null,
      isValidDropTarget: false,
      isDragActive: false,
      dragMode: "move",
    });
  }, [cancelAutoExpand]);

  const handleUndo = useCallback(() => {
    if (!undoAction) return;
    // Undo = reparent back to old parents
    const { classIri, oldParentIris, newParentIris, allOldParentIris } = undoAction;
    setUndoAction(null);
    const undone = allOldParentIris
      ? onReparent(classIri, newParentIris, oldParentIris, "move", allOldParentIris)
      : onReparent(classIri, newParentIris, oldParentIris, "move");
    undone.catch(() => {
      // Undo failed — will be caught by caller's error handling
    });
  }, [undoAction, onReparent]);

  const clearUndo = useCallback(() => {
    setUndoAction(null);
  }, []);

  return {
    dragState,
    undoAction,
    handleDragStart,
    handleDragOver,
    handleDragEnd,
    handleDragCancel,
    handleUndo,
    clearUndo,
    handleDragEnterNode,
    handleDragLeaveNode,
  };
}
