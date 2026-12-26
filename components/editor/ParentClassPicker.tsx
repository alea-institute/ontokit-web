"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { Search, X, Sparkles } from "lucide-react";
import { cn, getLocalName } from "@/lib/utils";
import { SearchFailure } from "@/components/editor/shared/SearchFailure";
import { ApiError, projectOntologyApi, type EntitySearchResult } from "@/lib/api/client";
import { embeddingsApi, type RankedCandidate } from "@/lib/api/embeddings";
import { findBelow, shareLookups } from "@/lib/ontology/superclasses";

interface ParentClassPickerProps {
  projectId: string;
  accessToken?: string;
  branch?: string;
  /** IRIs already selected as parents (to exclude from results) */
  excludeIris: string[];
  /** IRI of the current class, which ranks the results and rules out its own subclasses */
  contextIri?: string;
  /** Classes that will move under the chosen parent, which rules out their subclasses. Keep the array stable. */
  movedIris?: string[];
  onSelect: (iri: string, label: string) => void;
  onClose: () => void;
}

const NONE: string[] = [];

export function ParentClassPicker({
  projectId,
  accessToken,
  branch,
  excludeIris,
  contextIri,
  movedIris = NONE,
  onSelect,
  onClose,
}: ParentClassPickerProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<EntitySearchResult[]>([]);
  // Why a result cannot be chosen, by IRI.
  const [unavailable, setUnavailable] = useState<Map<string, "below" | "unknown">>(new Map());
  const [suggestions, setSuggestions] = useState<RankedCandidate[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Focus input on mount
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Close on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [onClose]);

  // Kept while the picker is open, so that the next search asks only about classes it has not met.
  const lookups = useMemo(() => shareLookups((iri) =>
    projectOntologyApi.getClassDetail(projectId, iri, accessToken, branch).catch((error) => {
      // A class from another ontology has no detail here, so no parents to follow.
      if (error instanceof ApiError && error.status === 404) return { parent_iris: [], child_count: 0 };
      throw error;
    })), [projectId, accessToken, branch]);
  const childLists = useMemo(() => shareLookups((iri) =>
    projectOntologyApi.getClassChildren(projectId, iri, accessToken, branch).then(({ nodes }) => nodes)), [projectId, accessToken, branch]);

  // Debounced search
  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setIsSearching(false);
      setSearchFailed(false);
      return;
    }
    let cancelled = false;
    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const response = await projectOntologyApi.searchEntities(
          projectId,
          query.trim(),
          accessToken,
          branch,
          "class",
        );
        if (cancelled) return;
        // Filter out already-selected parents
        const excludeSet = new Set(excludeIris);
        const found = response.results.filter((r) => !excludeSet.has(r.iri));
        const below = new Set<string>();
        const unknown = new Set<string>();
        for (const moved of contextIri ? [contextIri, ...movedIris] : movedIris) {
          const checked = await findBelow(moved, found.map((r) => r.iri), (iri) =>
            cancelled ? Promise.reject(new Error("Search replaced")) : lookups.lookUp(iri), childLists.lookUp);
          for (const iri of checked.below) below.add(iri);
          for (const iri of checked.unknown) unknown.add(iri);
        }
        if (cancelled) return;
        // With no result checked, there is nothing to offer.
        if (found.length > 0 && unknown.size === found.length) throw new Error("No result could be checked");
        setUnavailable(new Map([...[...unknown].map((iri) => [iri, "unknown"] as const), ...[...below].map((iri) => [iri, "below"] as const)]));
        setResults(found);
        setSearchFailed(false);
      } catch {
        if (cancelled) return;
        setResults([]);
        setSearchFailed(true);
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); lookups.dropWaiting(); childLists.dropWaiting(); };
  }, [query, projectId, accessToken, branch, contextIri, movedIris, excludeIris, searchAttempt, lookups, childLists]);

  const retrySearch = () => {
    setSearchAttempt((attempt) => attempt + 1);
    containerRef.current?.querySelector("input")?.focus();
  };

  // Fetch smart suggestions when results change and we have a context IRI
  useEffect(() => {
    const candidates = results.map((r) => r.iri).filter((iri) => !unavailable.has(iri));
    if (!contextIri || candidates.length === 0 || !accessToken) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const rankResults = async () => {
      try {
        const ranked = await embeddingsApi.rankSuggestions(
          projectId,
          {
            context_iri: contextIri,
            candidates,
            relationship: "parent",
          },
          accessToken
        );
        if (!cancelled) {
          setSuggestions(ranked.slice(0, 3));
        }
      } catch {
        // Ranking unavailable — no suggestions shown
      }
    };
    rankResults();
    return () => { cancelled = true; };
  }, [results, unavailable, contextIri, projectId, accessToken]);

  const handleSelect = useCallback(
    (result: EntitySearchResult) => {
      onSelect(result.iri, result.label || getLocalName(result.iri));
      onClose();
    },
    [onSelect, onClose],
  );

  return (
    <div
      ref={containerRef}
      className="rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-600 dark:bg-slate-700"
    >
      <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-600">
        <Search className="h-4 w-4 text-slate-400" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
          }}
          placeholder="Search for a class..."
          className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden dark:text-white dark:placeholder:text-slate-500"
        />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close class picker"
          className="rounded-sm p-0.5 hover:bg-slate-100 dark:hover:bg-slate-600"
        >
          <X className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
        </button>
      </div>

      <div className="max-h-48 overflow-y-auto">
        {isSearching ? (
          <div className="flex items-center justify-center py-4">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary-200 border-t-primary-600" />
          </div>
        ) : results.length > 0 ? (
          <div className="py-1">
            {suggestions.length > 0 && (
              <>
                <div className="flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-medium text-slate-500 uppercase tracking-wider">
                  <Sparkles className="h-3 w-3 text-amber-500" />
                  Suggested
                </div>
                {suggestions.map((s) => (
                  <button
                    key={`suggested-${s.iri}`}
                    onClick={() => {
                      onSelect(s.iri, s.label || getLocalName(s.iri));
                      onClose();
                    }}
                    className={cn(
                      "flex w-full items-center gap-2 px-3 py-2 text-left text-sm",
                      "bg-amber-50/50 hover:bg-amber-50 dark:bg-amber-900/10 dark:hover:bg-amber-900/20",
                    )}
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-owl-class/10 border border-owl-class/50">
                      <span className="text-[9px] font-bold text-owl-class">C</span>
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-slate-900 dark:text-white">
                        {s.label || getLocalName(s.iri)}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                      {Math.round(s.score * 100)}%
                    </span>
                  </button>
                ))}
                <div className="mx-3 my-1 border-t border-slate-200 dark:border-slate-600" />
              </>
            )}
            {results.map((result) => (
              <button
                key={result.iri}
                onClick={() => handleSelect(result)}
                disabled={unavailable.has(result.iri)}
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-2 text-left text-sm",
                  "enabled:hover:bg-slate-50 disabled:cursor-not-allowed dark:enabled:hover:bg-slate-600",
                )}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-owl-class/10 border border-owl-class/50">
                  <span className="text-[9px] font-bold text-owl-class">C</span>
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate font-medium", unavailable.has(result.iri) ? "text-slate-500 dark:text-slate-400" : "text-slate-900 dark:text-white")}>
                    {result.label || getLocalName(result.iri)}
                  </p>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {result.iri}
                  </p>
                  {unavailable.has(result.iri) && (
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {unavailable.get(result.iri) === "unknown" ? "Could not check where this class sits"
                        : movedIris.length > 0 ? "Sits below a class being moved, so it cannot be the new parent"
                        : "Sits below this class, so it cannot be its parent"}
                    </p>
                  )}
                </div>
              </button>
            ))}
            {[...unavailable.values()].includes("unknown") && (
              <SearchFailure message="Some classes could not be checked." onRetry={retrySearch} />
            )}
          </div>
        ) : searchFailed ? (
          <SearchFailure onRetry={retrySearch} />
        ) : query.trim() ? (
          <p className="py-4 text-center text-sm text-slate-500 dark:text-slate-400">
            No classes found
          </p>
        ) : (
          <p className="py-4 text-center text-sm text-slate-500 dark:text-slate-400">
            Type to search for classes
          </p>
        )}
      </div>
    </div>
  );
}
