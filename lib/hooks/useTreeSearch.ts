"use client";

import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { projectOntologyApi, type EntitySearchResult } from "@/lib/api/client";

interface UseTreeSearchOptions {
  projectId: string;
  accessToken?: string;
  branch?: string;
  onSearchSelect: (iri: string) => void;
}

interface UseTreeSearchReturn {
  showSearch: boolean;
  searchQuery: string;
  searchResults: EntitySearchResult[] | null;
  isSearching: boolean;
  /** The latest search did not finish; `searchResults` is empty but says nothing. */
  searchFailed: boolean;
  retrySearch: () => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  toggleSearch: () => void;
  closeSearch: () => void;
  setSearchQuery: (query: string) => void;
  handleSearchSelect: (iri: string) => void;
}

const pendingSearchResults: EntitySearchResult[] = [];

export function useTreeSearch({
  projectId,
  accessToken,
  branch,
  onSearchSelect,
}: UseTreeSearchOptions): UseTreeSearchReturn {
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  const searchContext = useMemo(() => {
    const query = searchQuery.trim();
    return showSearch && query ? { projectId, query, accessToken, branch } : null;
  }, [showSearch, searchQuery, projectId, accessToken, branch]);
  const [settledSearch, setSettledSearch] = useState<{
    context: NonNullable<typeof searchContext>;
    results: EntitySearchResult[];
    failed: boolean;
  } | null>(null);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const activeResults =
    settledSearch?.context === searchContext ? settledSearch.results : null;
  const isSearching = searchContext !== null && activeResults === null;

  const toggleSearch = useCallback(() => {
    setShowSearch((prev) => {
      if (!prev) {
        setTimeout(() => searchInputRef.current?.focus(), 0);
      } else {
        setSearchQuery("");
        setSettledSearch(null);
      }
      return !prev;
    });
  }, []);

  const closeSearch = useCallback(() => {
    setShowSearch(false);
    setSearchQuery("");
    setSettledSearch(null);
  }, []);

  const handleSearchSelect = useCallback(
    (iri: string) => {
      onSearchSelect(iri);
      closeSearch();
    },
    [onSearchSelect, closeSearch],
  );

  // Debounced search
  useEffect(() => {
    if (!searchContext) return;
    const { projectId, query, accessToken, branch } = searchContext;
    let isCurrent = true;
    const timer = setTimeout(async () => {
      let results: EntitySearchResult[] = [];
      let failed = false;
      try {
        const response = await projectOntologyApi.searchEntities(
          projectId,
          query,
          accessToken,
          branch,
        );
        results = response.results;
      } catch {
        failed = true;
      }
      if (isCurrent) setSettledSearch({ context: searchContext, results, failed });
    }, 300);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [searchContext, searchAttempt]);

  const retrySearch = useCallback(() => {
    setSettledSearch(null);
    setSearchAttempt((attempt) => attempt + 1);
    searchInputRef.current?.focus();
  }, []);

  return {
    showSearch,
    searchQuery,
    searchResults: isSearching ? pendingSearchResults : activeResults,
    isSearching,
    searchFailed: activeResults !== null && !!settledSearch?.failed,
    retrySearch,
    searchInputRef,
    toggleSearch,
    closeSearch,
    setSearchQuery,
    handleSearchSelect,
  };
}
