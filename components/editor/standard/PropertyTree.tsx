"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { getLocalName } from "@/lib/utils";
import { getApiErrorMessage, isAccessRefused, projectOntologyApi, type EntitySearchResult } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { EntityTree } from "@/components/editor/shared/EntityTree";
import { ReviewTreePane } from "@/components/editor/shared/ReviewTreePane";
import type { EntityTreeNode } from "@/lib/ontology/types";

interface PropertyTreeProps {
  projectId: string;
  accessToken?: string;
  branch?: string;
  selectedIri: string | null;
  onSelect: (iri: string) => void;
  onNodesLoaded?: (nodes: { iri: string; label: string }[]) => void;
}

interface PropertyGroup {
  label: string;
  type: string;
  items: EntitySearchResult[];
  isExpanded: boolean;
}

/**
 * The property tree. In review mode it shows the properties the draft changes,
 * with the ordinary grouped list (marks on) behind the "Show every property" switch.
 */
export function PropertyTree(props: PropertyTreeProps) {
  return (
    <ReviewTreePane kind="property" selectedIri={props.selectedIri} onSelect={props.onSelect}>
      {(select) => <OrdinaryPropertyTree {...props} onSelect={select} />}
    </ReviewTreePane>
  );
}

function OrdinaryPropertyTree({
  projectId,
  accessToken,
  branch,
  selectedIri,
  onSelect,
  onNodesLoaded,
}: PropertyTreeProps) {
  const [groups, setGroups] = useState<PropertyGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // What the list on screen answers. A refreshed token asks the same thing again,
  // so that load runs behind the list and replaces it only with an answer.
  const shownRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const fetchProperties = async () => {
      const asked = JSON.stringify([projectId, branch, !!accessToken]);
      const isBehind = shownRef.current === asked;
      if (!isBehind) {
        shownRef.current = null;
        setIsLoading(true);
        setError(null);
      }

      try {
        // Search for all properties with a broad query
        const response = await projectOntologyApi.searchEntities(
          projectId,
          "*",
          accessToken,
          branch,
          "property",
        );

        if (cancelled) return;
        shownRef.current = asked;

        // Group properties by their declared OWL subtype as exposed by the
        // backend. Falls back to "Other" when property_kind is missing — that
        // covers both unusual rdf:type combinations (e.g. plain rdf:Property)
        // and older backends that don't yet populate the field.
        const objectProps: EntitySearchResult[] = [];
        const dataProps: EntitySearchResult[] = [];
        const annotationProps: EntitySearchResult[] = [];
        const otherProps: EntitySearchResult[] = [];

        for (const prop of response.results) {
          switch (prop.property_kind) {
            case "object":
              objectProps.push(prop);
              break;
            case "data":
              dataProps.push(prop);
              break;
            case "annotation":
              annotationProps.push(prop);
              break;
            default:
              otherProps.push(prop);
          }
        }

        const newGroups: PropertyGroup[] = [];
        if (objectProps.length > 0) {
          newGroups.push({ label: "Object Properties", type: "object", items: objectProps, isExpanded: true });
        }
        if (dataProps.length > 0) {
          newGroups.push({ label: "Data Properties", type: "data", items: dataProps, isExpanded: true });
        }
        if (annotationProps.length > 0) {
          newGroups.push({ label: "Annotation Properties", type: "annotation", items: annotationProps, isExpanded: true });
        }
        if (otherProps.length > 0) {
          newGroups.push({ label: "Other Properties", type: "other", items: otherProps, isExpanded: true });
        }

        // A reload behind the list leaves collapsed groups collapsed.
        setGroups((shown) => newGroups.map((group) => ({
          ...group,
          isExpanded: (isBehind ? shown.find(({ type }) => type === group.type)?.isExpanded : undefined) ?? true,
        })));

        // Notify parent of all loaded property nodes (for BranchNavigator)
        if (onNodesLoaded) {
          const allNodes = response.results.map((prop) => ({
            iri: prop.iri,
            label: prop.label || getLocalName(prop.iri),
          }));
          onNodesLoaded(allNodes);
        }
      } catch (err) {
        if (!cancelled && (!isBehind || isAccessRefused(err))) {
          shownRef.current = null;
          setError(getApiErrorMessage(err, "Failed to load properties"));
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    fetchProperties();
    return () => { cancelled = true; };
  }, [projectId, accessToken, branch, onNodesLoaded, attempt]);

  // Convert PropertyGroup[] to EntityTreeNode[]
  const entityNodes = useMemo((): EntityTreeNode[] => {
    return groups.map((group) => ({
      iri: `__group__${group.type}`,
      label: group.label,
      children: group.items.map((prop) => ({
        iri: prop.iri,
        label: prop.label || getLocalName(prop.iri),
        children: [],
        isExpanded: false,
        isLoading: false,
        hasChildren: false,
        entityType: "property" as const,
        deprecated: prop.deprecated,
      })),
      isExpanded: group.isExpanded,
      isLoading: false,
      hasChildren: group.items.length > 0,
      isGroupHeader: true,
    }));
  }, [groups]);

  const handleExpand = (iri: string) => {
    setGroups((prev) =>
      prev.map((g) =>
        `__group__${g.type}` === iri ? { ...g, isExpanded: true } : g,
      ),
    );
  };

  const handleCollapse = (iri: string) => {
    setGroups((prev) =>
      prev.map((g) =>
        `__group__${g.type}` === iri ? { ...g, isExpanded: false } : g,
      ),
    );
  };

  if (isLoading) {
    return (
      <div className="flex h-32 items-center justify-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary-200 border-t-primary-600" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4">
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-center dark:border-red-900/50 dark:bg-red-900/20">
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>
          <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (groups.length === 0) {
    return (
      <div className="p-4 text-center">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          No properties found in this ontology
        </p>
      </div>
    );
  }

  return (
    <EntityTree
      nodes={entityNodes}
      label="Properties"
      enableKeyboardNav
      selectedIri={selectedIri}
      onSelect={onSelect}
      onExpand={handleExpand}
      onCollapse={handleCollapse}
    />
  );
}
