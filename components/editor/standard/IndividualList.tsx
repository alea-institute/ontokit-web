"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { getLocalName } from "@/lib/utils";
import { getApiErrorMessage, isAccessRefused, projectOntologyApi, type EntitySearchResult } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { EntityTree } from "@/components/editor/shared/EntityTree";
import { ReviewIndividualPane } from "@/components/editor/shared/ReviewTreePane";
import type { EntityTreeNode } from "@/lib/ontology/types";

interface IndividualListProps {
  projectId: string;
  accessToken?: string;
  branch?: string;
  selectedIri: string | null;
  onSelect: (iri: string) => void;
}

/**
 * The individuals list. In review mode it shows the individuals the draft
 * changes, with the full list (marks on) behind the "Show every individual" switch.
 */
export function IndividualList(props: IndividualListProps) {
  return (
    <ReviewIndividualPane selectedIri={props.selectedIri} onSelect={props.onSelect}>
      {(select) => <OrdinaryIndividualList {...props} onSelect={select} />}
    </ReviewIndividualPane>
  );
}

function OrdinaryIndividualList({
  projectId,
  accessToken,
  branch,
  selectedIri,
  onSelect,
}: IndividualListProps) {
  const [individuals, setIndividuals] = useState<EntitySearchResult[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // What the list on screen answers. A refreshed token asks the same thing again,
  // so that load runs behind the list and replaces it only with an answer.
  const shownRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const fetchIndividuals = async () => {
      const asked = JSON.stringify([projectId, branch, !!accessToken]);
      const isBehind = shownRef.current === asked;
      if (!isBehind) {
        shownRef.current = null;
        setIsLoading(true);
        setError(null);
      }

      try {
        const response = await projectOntologyApi.searchEntities(
          projectId,
          "*",
          accessToken,
          branch,
          "individual",
        );

        if (cancelled) return;
        shownRef.current = asked;
        setIndividuals(response.results);
      } catch (err) {
        if (!cancelled && (!isBehind || isAccessRefused(err))) {
          shownRef.current = null;
          setError(getApiErrorMessage(err, "Failed to load individuals"));
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    fetchIndividuals();
    return () => { cancelled = true; };
  }, [projectId, accessToken, branch, attempt]);

  // Convert individuals to EntityTreeNode[] (flat list)
  const entityNodes = useMemo((): EntityTreeNode[] => {
    return individuals.map((ind) => ({
      iri: ind.iri,
      label: ind.label || getLocalName(ind.iri),
      children: [],
      isExpanded: false,
      isLoading: false,
      hasChildren: false,
      entityType: "individual" as const,
      deprecated: ind.deprecated,
    }));
  }, [individuals]);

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

  if (individuals.length === 0) {
    return (
      <div className="p-4 text-center">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          No individuals found in this ontology
        </p>
      </div>
    );
  }

  return (
    <EntityTree
      nodes={entityNodes}
      label="Individuals"
      enableKeyboardNav
      selectedIri={selectedIri}
      onSelect={onSelect}
      onExpand={() => {}}
      onCollapse={() => {}}
    />
  );
}
