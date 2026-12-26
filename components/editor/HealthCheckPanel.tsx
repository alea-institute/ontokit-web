"use client";

import { NotificationSocketManager } from "@/lib/api/notificationSocket";

import { useState, useEffect, useCallback, useId, useRef } from "react";
import {
  XCircle,
  AlertTriangle,
  Info,
  RefreshCw,
  X,
  ExternalLink,
  CheckCircle2,
  Clock,
  Loader2,
  ShieldCheck,
  Copy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError, getApiErrorMessage } from "@/lib/api/client";
import {
  lintApi,
  createLintWebSocket,
  type LintIssue,
  type LintIssueType,
  type LintSummary,
  type LintWebSocketMessage,
  type SubjectType,
} from "@/lib/api/lint";
import {
  qualityApi,
  createQualityWebSocket,
  type QualityWebSocketMessage,
} from "@/lib/api/quality";
import type { ConsistencyIssue, DuplicateCluster, QualityJobPendingResponse, QualityRunInfo } from "@/lib/ontology/qualityTypes";
import Link from "next/link";
import { cn, formatDateTime, getLocalName } from "@/lib/utils";

interface HealthCheckPanelProps {
  projectId: string;
  accessToken?: string;
  branch?: string;
  isOpen: boolean;
  onClose: () => void;
  onNavigateToClass?: (iri: string, subjectType?: string) => void;
  /** Whether the current user can trigger a lint run (requires admin/manager role) */
  canRunLint?: boolean;
}

const HEALTH_TABS = ["lint", "consistency", "duplicates"] as const;
type HealthTab = (typeof HEALTH_TABS)[number];
type IssueFilter = "all" | "error" | "warning" | "info";

const issueIcons = {
  error: <XCircle className="h-4 w-4 text-red-500" />,
  warning: <AlertTriangle className="h-4 w-4 text-amber-500" />,
  info: <Info className="h-4 w-4 text-blue-500" />,
};

const issueColors = {
  error: "border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-900/10",
  warning: "border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-900/10",
  info: "border-blue-200 bg-blue-50 dark:border-blue-900/50 dark:bg-blue-900/10",
};

const JOB_STILL_RUNNING = new Set(["pending", "queued", "running"]);

/** The finished result, or null while the job runs. A job that ended without one throws its reason. */
function finishedJob<T extends object>(result: T | QualityJobPendingResponse, failure: string): T | null {
  if (!("status" in result)) return result;
  const job = result as QualityJobPendingResponse;
  if (JOB_STILL_RUNNING.has(job.status)) return null;
  throw new Error(job.error || failure);
}

/** What the server has said about the last check. Only a loaded result may read "no issues". */
type ResultState = "unknown" | "never-checked" | "loaded";

/** A 404 means no check has run yet, which is not a failure. */
const neverChecked = (err: unknown) => err instanceof ApiError && err.status === 404;
/** A stored answer with no findings and no check time is the server's blank, not a clean result. */
const hasRun = (result: { checked_at?: string | null }, found: unknown[]) => found.length > 0 || !!result.checked_at;

interface LastCheck {
  result: ResultState;
  running: boolean;
  failed: boolean;
  /** The ontology has changed since the check behind the findings on screen. */
  stale: boolean;
}
const NOTHING_KNOWN: LastCheck = { result: "unknown", running: false, failed: false, stale: false };
const NEVER_CHECKED: LastCheck = { ...NOTHING_KNOWN, result: "never-checked" };

/** Reads a stored answer. An older server names no run, so its check time and findings decide. */
function readLastCheck(answer: QualityRunInfo & { checked_at?: string | null }, found: unknown[], justRan: boolean): LastCheck {
  const ran = answer.last_run === "finished" || hasRun(answer, found) || (justRan && !answer.last_run);
  return {
    result: ran ? "loaded" : "never-checked",
    running: answer.last_run === "running",
    failed: answer.last_run === "failed",
    stale: ran && answer.is_current === false,
  };
}
/** The server names a later run than the failure on screen. */
const supersedesFailure = (answer: QualityRunInfo) => answer.last_run === "finished" || answer.last_run === "running";

/** Longer than this panel polls for its own checks. */
const UNREPORTED_CHECK_MS = 120_000;
const UNREPORTED_CHECK = "A check started elsewhere did not report back. Run a new one to see the current state.";
const RUNNING_CHECK_POLL_MS = 5_000;

/** Asks again about a check the server says is running, since its end message can be lost. */
function useRunningCheck(running: boolean, ask: (isActive: () => boolean) => void, giveUp: () => void) {
  useEffect(() => {
    if (!running) return;
    let active = true;
    const poll = setInterval(() => ask(() => active), RUNNING_CHECK_POLL_MS);
    const limit = setTimeout(giveUp, UNREPORTED_CHECK_MS);
    return () => {
      active = false;
      clearInterval(poll);
      clearTimeout(limit);
    };
  }, [running, ask, giveUp]);
}

export function HealthCheckPanel({
  projectId,
  accessToken,
  branch,
  canRunLint = false,
  isOpen,
  onClose,
  onNavigateToClass,
}: HealthCheckPanelProps) {
  const [activeTab, setActiveTab] = useState<HealthTab>("lint");
  const tabsId = useId();
  const [summary, setSummary] = useState<LintSummary | null>(null);
  const [issues, setIssues] = useState<LintIssue[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [dismissError, setDismissError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<IssueFilter>("all");

  // Consistency check state
  const [consistencyIssues, setConsistencyIssues] = useState<ConsistencyIssue[]>([]);
  const [isCheckingConsistency, setIsCheckingConsistency] = useState(false);
  const [consistencyError, setConsistencyError] = useState<string | null>(null);
  const [consistencyCheck, setConsistencyCheck] = useState<LastCheck>(NOTHING_KNOWN);
  // Apart from a failed run: the next load settles this, but not why a run failed.
  const [consistencyLoadError, setConsistencyLoadError] = useState<string | null>(null);

  // Duplicate detection state
  const [duplicateClusters, setDuplicateClusters] = useState<DuplicateCluster[]>([]);
  const [isDetectingDuplicates, setIsDetectingDuplicates] = useState(false);
  const [duplicatesError, setDuplicatesError] = useState<string | null>(null);
  const [duplicatesCheck, setDuplicatesCheck] = useState<LastCheck>(NOTHING_KNOWN);
  const [duplicatesLoadError, setDuplicatesLoadError] = useState<string | null>(null);

  // Loading flags for cached data fetches (distinct from the check/detect flags
  // so the tab switches immediately and the button stays enabled)
  const [isLoadingCachedConsistency, setIsLoadingCachedConsistency] = useState(false);
  const [isLoadingCachedDuplicates, setIsLoadingCachedDuplicates] = useState(false);

  // Lint config hint (level name + rule count)
  const [lintConfigHint, setLintConfigHint] = useState<string | null>(null);

  // Clear lint results
  const [isClearing, setIsClearing] = useState(false);

  const scopeRef = useRef(0);
  const lintRequestRef = useRef(0);
  const consistencyRequestRef = useRef(0);
  const duplicatesRequestRef = useRef(0);
  // Checks this panel started end by polling; those started elsewhere only by a message.
  const ownChecksRef = useRef({ consistency: false, duplicates: false });
  // One per announced check, own ones included: the socket announces those too.
  const endTimersRef = useRef<Partial<Record<"consistency" | "duplicates", ReturnType<typeof setTimeout>>>>({});
  const checkEnded = useCallback((kind: "consistency" | "duplicates") => {
    clearTimeout(endTimersRef.current[kind]);
    delete endTimersRef.current[kind];
    ownChecksRef.current[kind] = false;
  }, []);

  // Invalidate all work when its project, branch, credentials or panel changes.
  useEffect(() => {
    const scope = ++scopeRef.current;
    setSummary(null);
    setIssues([]);
    setError(null);
    setDismissError(null);
    setIsRunning(false);
    setIsClearing(false);
    setConsistencyIssues([]);
    setConsistencyCheck(NOTHING_KNOWN);
    setConsistencyLoadError(null);
    setConsistencyError(null);
    setDuplicateClusters([]);
    setDuplicatesCheck(NOTHING_KNOWN);
    setDuplicatesLoadError(null);
    setDuplicatesError(null);
    setIsCheckingConsistency(false);
    setIsDetectingDuplicates(false);
    ownChecksRef.current = { consistency: false, duplicates: false };
    setIsLoadingCachedConsistency(false);
    setIsLoadingCachedDuplicates(false);
    return () => { scopeRef.current = scope + 1; };
  }, [projectId, branch, accessToken, isOpen]);

  const showConsistencyResult = useCallback((answer: QualityRunInfo & { issues: ConsistencyIssue[] }, justRan = false) => {
    setConsistencyIssues(answer.issues);
    setConsistencyCheck(readLastCheck(answer, answer.issues, justRan));
    if (supersedesFailure(answer)) setConsistencyError(null);
    setConsistencyLoadError(null);
  }, []);
  const showDuplicatesResult = useCallback((answer: QualityRunInfo & { clusters: DuplicateCluster[] }, justRan = false) => {
    setDuplicateClusters(answer.clusters);
    setDuplicatesCheck(readLastCheck(answer, answer.clusters, justRan));
    if (supersedesFailure(answer)) setDuplicatesError(null);
    setDuplicatesLoadError(null);
  }, []);

  // A poll that fails says nothing; the next one asks again.
  const askConsistency = useCallback((isActive: () => boolean) => {
    const request = consistencyRequestRef.current;
    qualityApi.getConsistencyIssues(projectId, accessToken, branch)
      .then((r) => { if (isActive() && request === consistencyRequestRef.current) showConsistencyResult(r); })
      .catch(() => {});
  }, [projectId, accessToken, branch, showConsistencyResult]);
  const giveUpConsistency = useCallback(() => {
    setConsistencyCheck((check) => ({ ...check, running: false }));
    setConsistencyError(UNREPORTED_CHECK);
  }, []);
  useRunningCheck(consistencyCheck.running, askConsistency, giveUpConsistency);
  const askDuplicates = useCallback((isActive: () => boolean) => {
    const request = duplicatesRequestRef.current;
    qualityApi.getLatestDuplicates(projectId, accessToken, branch)
      .then((r) => { if (isActive() && request === duplicatesRequestRef.current) showDuplicatesResult(r); })
      .catch(() => {});
  }, [projectId, accessToken, branch, showDuplicatesResult]);
  const giveUpDuplicates = useCallback(() => {
    setDuplicatesCheck((check) => ({ ...check, running: false }));
    setDuplicatesError(UNREPORTED_CHECK);
  }, []);
  useRunningCheck(duplicatesCheck.running, askDuplicates, giveUpDuplicates);

  // Fetch lint status and issues
  const fetchData = useCallback(async (issueFilter?: IssueFilter, background = false) => {
    if (!isOpen) return;

    const scope = scopeRef.current;
    const request = ++lintRequestRef.current;
    const isCurrent = () => scope === scopeRef.current && request === lintRequestRef.current;
    if (!background) setIsLoading(true);
    setError(null);

    try {
      // Build issue fetch options based on filter
      const issueOptions: { issue_type?: LintIssueType; limit: number } = { limit: 500 };
      const activeFilter = issueFilter ?? filter;
      if (activeFilter !== "all") {
        issueOptions.issue_type = activeFilter as LintIssueType;
      }

      const [summaryData, issuesData] = await Promise.all([
        lintApi.getStatus(projectId, accessToken),
        lintApi.getIssues(projectId, accessToken, issueOptions),
      ]);

      if (!isCurrent()) return;
      setSummary(summaryData);
      setIssues(issuesData.items);

      // Check if a run is in progress
      if (
        summaryData.last_run?.status === "pending" ||
        summaryData.last_run?.status === "running"
      ) {
        setIsRunning(true);
      } else {
        setIsRunning(false);
      }
    } catch (err) {
      if (!isCurrent()) return;
      const message = getApiErrorMessage(err, "Failed to load lint data");
      setError(message);
    } finally {
      if (isCurrent()) setIsLoading(false);
    }
  }, [projectId, accessToken, isOpen, filter]);

  // Stable ref for fetchData so the WebSocket effect can call it without re-running
  const fetchDataRef = useRef(fetchData);
  useEffect(() => { fetchDataRef.current = fetchData; }, [fetchData]);

  // Fetch lint config hint (level name + rule count)
  useEffect(() => {
    setLintConfigHint(null);
    if (!isOpen || !accessToken) return;
    let cancelled = false;
    (async () => {
      try {
        const [config, levels] = await Promise.all([
          lintApi.getLintConfig(projectId, accessToken),
          lintApi.getLevels(),
        ]);
        if (cancelled) return;
        if (config.lint_level != null) {
          const level = levels.levels.find((l) => l.level === config.lint_level);
          if (level) {
            setLintConfigHint(`Level ${level.level} — ${level.name} (${level.rule_ids.length} rules)`);
          } else {
            setLintConfigHint(`Level ${config.lint_level} (${config.effective_rules.length} rules)`);
          }
        } else if (config.enabled_rules) {
          setLintConfigHint(`Custom (${config.enabled_rules.length} rules)`);
        } else {
          // No explicit config — backend's effective_rules is the authoritative
          // count of what the linter will actually run for this project.
          setLintConfigHint(`All rules (${config.effective_rules.length})`);
        }
      } catch (err) {
        // Hint is non-critical UI, but the failure must be observable.
        console.error("Failed to fetch lint config hint:", err);
      }
    })();
    return () => { cancelled = true; };
  }, [isOpen, projectId, accessToken]);

  // Initial load
  useEffect(() => {
    if (isOpen) {
      fetchData();
    }
  }, [isOpen, fetchData, branch]);

  // WebSocket for real-time updates
  useEffect(() => {
    if (!isOpen || !accessToken) return;

    // Track if this effect is still active (handles React Strict Mode double-invoke)
    let isActive = true;

    const handleMessage = (message: LintWebSocketMessage) => {
      if (!isActive) return;
      if (message.type === "lint_started") {
        setIsRunning(true);
      } else if (message.type === "lint_complete" || message.type === "lint_failed") {
        setIsRunning(false);
        fetchDataRef.current();
      }
    };

    const manager = new NotificationSocketManager<LintWebSocketMessage>(
      (message, error, close, open) => createLintWebSocket(projectId, message, error, close, accessToken, open),
      handleMessage,
      () => { if (isActive) void fetchDataRef.current(); },
      () => { if (isActive) { setIsRunning(false); setError("Lint WebSocket connection failed"); } },
      () => { if (isActive) setIsRunning(false); },
    );
    const timeoutId = setTimeout(() => manager.connect(), 100);
    // Poll while open as well: lint pubsub notifications are not a replay log.
    const recoveryTimer = setInterval(() => { if (isActive) void fetchDataRef.current(undefined, true); }, 15_000);
    return () => {
      isActive = false;
      clearTimeout(timeoutId);
      clearInterval(recoveryTimer);
      manager.disconnect();
    };
  }, [isOpen, projectId, accessToken, branch]);

  const handleClearResults = async () => {
    if (!accessToken) return;
    setIsClearing(true);
    const scope = scopeRef.current;
    try {
      await lintApi.clearResults(projectId, accessToken);
      if (scope !== scopeRef.current) return;
      setSummary((prev) => prev ? {
        ...prev,
        last_run: null,
        error_count: 0,
        warning_count: 0,
        info_count: 0,
        total_issues: 0,
      } : null);
      setIssues([]);
    } catch (err) {
      if (scope !== scopeRef.current) return;
      setError(getApiErrorMessage(err, "Failed to clear results"));
    } finally {
      if (scope === scopeRef.current) setIsClearing(false);
    }
  };

  // Trigger a new lint run
  const handleRunLint = async () => {
    if (!accessToken) {
      setError("Authentication required to run lint");
      return;
    }

    setIsRunning(true);
    setError(null);

    const scope = scopeRef.current;
    try {
      await lintApi.triggerLint(projectId, accessToken);
      // The WebSocket will notify us when it's complete
    } catch (err) {
      if (scope !== scopeRef.current) return;
      const message = getApiErrorMessage(err, "Failed to start lint");
      setError(message);
      setIsRunning(false);
    }
  };

  // Trigger consistency check as a background job.
  // Socket events provide fast updates; polling recovers missed completion.
  const handleRunConsistencyCheck = async () => {
    if (!accessToken) return;
    setIsCheckingConsistency(true);
    ownChecksRef.current.consistency = true;
    setConsistencyCheck((check) => ({ ...check, running: false, failed: false }));
    setConsistencyError(null);
    setConsistencyLoadError(null);
    const scope = scopeRef.current;
    const request = ++consistencyRequestRef.current;
    const isCurrent = () => scope === scopeRef.current && request === consistencyRequestRef.current;

    let jobId: string;
    try {
      ({ job_id: jobId } = await qualityApi.triggerConsistencyCheck(
        projectId,
        accessToken,
        branch
      ));
    } catch (err) {
      if (!isCurrent()) return;
      setConsistencyError(getApiErrorMessage(err, "Consistency check failed"));
      setIsCheckingConsistency(false);
      checkEnded("consistency");
      return;
    }

    if (!isCurrent()) return;

    // Reconcile by job ID even while connected: notifications can be missed.
    try {
      let delay = 1000;
      const maxDelay = 5000;
      const maxAttempts = 20;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (!isCurrent()) return;
        await new Promise((r) => setTimeout(r, delay));
        if (!isCurrent()) return;
        const result = await qualityApi.getConsistencyJobResult(
          projectId,
          jobId,
          accessToken
        );
        if (!isCurrent()) return;
        const completed = finishedJob(result, "Consistency check failed");
        if (!completed) {
          delay = Math.min(delay * 1.5, maxDelay);
          continue;
        }
        showConsistencyResult(completed, true);
        setIsCheckingConsistency(false);
        checkEnded("consistency");
        consistencyRequestRef.current++;
        return;
      }
      setConsistencyError("Consistency check timed out — try again later");
    } catch (err) {
      if (isCurrent()) {
        setConsistencyError(getApiErrorMessage(err, "Consistency check failed"));
      }
    } finally {
      if (isCurrent()) {
        checkEnded("consistency");
        setIsCheckingConsistency(false);
      }
    }
  };

  // Trigger duplicate detection as a background job.
  // Progress events are supplemented by authenticated job-result polling.
  const handleDetectDuplicates = async () => {
    if (!accessToken) return;
    setIsDetectingDuplicates(true);
    ownChecksRef.current.duplicates = true;
    setDuplicatesCheck((check) => ({ ...check, running: false, failed: false }));
    setDuplicatesError(null);
    setDuplicatesLoadError(null);
    const scope = scopeRef.current;
    const request = ++duplicatesRequestRef.current;
    const isCurrent = () => scope === scopeRef.current && request === duplicatesRequestRef.current;

    let jobId: string;
    try {
      ({ job_id: jobId } = await qualityApi.triggerDuplicateDetection(
        projectId,
        accessToken,
        branch
      ));
    } catch (err) {
      if (!isCurrent()) return;
      setDuplicatesError(getApiErrorMessage(err, "Duplicate detection failed"));
      setIsDetectingDuplicates(false);
      checkEnded("duplicates");
      return;
    }

    if (!isCurrent()) return;

    // Reconcile by job ID even while connected: notifications can be missed.
    try {
      let delay = 1000;
      const maxDelay = 5000;
      const maxAttempts = 20;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (!isCurrent()) return;
        await new Promise((r) => setTimeout(r, delay));
        if (!isCurrent()) return;
        const result = await qualityApi.getDuplicateJobResult(
          projectId,
          jobId,
          accessToken
        );
        if (!isCurrent()) return;
        const completed = finishedJob(result, "Duplicate detection failed");
        if (!completed) {
          delay = Math.min(delay * 1.5, maxDelay);
          continue;
        }
        showDuplicatesResult(completed, true);
        setIsDetectingDuplicates(false);
        checkEnded("duplicates");
        duplicatesRequestRef.current++;
        return;
      }
      setDuplicatesError("Duplicate detection timed out — try again later");
    } catch (err) {
      if (isCurrent()) {
        setDuplicatesError(getApiErrorMessage(err, "Duplicate detection failed"));
      }
    } finally {
      if (isCurrent()) {
        checkEnded("duplicates");
        setIsDetectingDuplicates(false);
      }
    }
  };

  // Load cached data when tab changes.
  // Use requestAnimationFrame so the tab switch paints before the loading
  // state is set, preventing the UI from appearing frozen.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const consistencyRequest = consistencyRequestRef.current;
    const duplicatesRequest = duplicatesRequestRef.current;
    if (activeTab === "consistency") {
      requestAnimationFrame(() => {
        if (cancelled) return;
        setIsLoadingCachedConsistency(true);
        qualityApi.getConsistencyIssues(projectId, accessToken, branch)
          .then((r) => { if (!cancelled && consistencyRequest === consistencyRequestRef.current) showConsistencyResult(r); })
          .catch((err) => {
            console.error("Failed to load cached consistency issues", { projectId, err });
            if (cancelled || consistencyRequest !== consistencyRequestRef.current) return;
            if (neverChecked(err)) {
              setConsistencyCheck(NEVER_CHECKED);
              setConsistencyLoadError(null);
            } else setConsistencyLoadError((current) => current ?? `Could not load the last consistency check. ${getApiErrorMessage(err, "")}`.trim());
          })
          .finally(() => { if (!cancelled) setIsLoadingCachedConsistency(false); });
      });
    }
    if (activeTab === "duplicates") {
      requestAnimationFrame(() => {
        if (cancelled) return;
        setIsLoadingCachedDuplicates(true);
        qualityApi.getLatestDuplicates(projectId, accessToken, branch)
          .then((r) => { if (!cancelled && duplicatesRequest === duplicatesRequestRef.current) showDuplicatesResult(r); })
          .catch((err) => {
            console.error("Failed to load cached duplicates", { projectId, err });
            if (cancelled || duplicatesRequest !== duplicatesRequestRef.current) return;
            if (neverChecked(err)) {
              setDuplicatesCheck(NEVER_CHECKED);
              setDuplicatesLoadError(null);
            } else setDuplicatesLoadError((current) => current ?? `Could not load the last duplicate check. ${getApiErrorMessage(err, "")}`.trim());
          })
          .finally(() => { if (!cancelled) setIsLoadingCachedDuplicates(false); });
      });
    }
    return () => { cancelled = true; };
  }, [activeTab, projectId, branch, accessToken, isOpen, showConsistencyResult, showDuplicatesResult]);

  // Quality WebSocket for real-time consistency / duplicates updates
  useEffect(() => {
    if (!isOpen || !accessToken) return;

    let isActive = true;

    const resolvedBranch = branch ?? "main";

    // A check started elsewhere can lose its end message; it must not hold the panel.
    const timers = endTimersRef.current;
    const release = (kind: "consistency" | "duplicates") => {
      clearTimeout(timers[kind]);
      if (!timers[kind] || ownChecksRef.current[kind]) return false;
      delete timers[kind];
      if (kind === "consistency") setIsCheckingConsistency(false);
      else setIsDetectingDuplicates(false);
      return true;
    };
    const awaitEnd = (kind: "consistency" | "duplicates") => {
      clearTimeout(timers[kind]);
      timers[kind] = setTimeout(() => {
        if (!release(kind)) return;
        const setCheckError = kind === "consistency" ? setConsistencyError : setDuplicatesError;
        setCheckError(UNREPORTED_CHECK);
      }, UNREPORTED_CHECK_MS);
    };

    const handleQualityMessage = (message: QualityWebSocketMessage) => {
      if (!isActive) return;
      // Ignore events for other branches (backend filters by project, not branch)
      if (message.branch !== resolvedBranch) return;

      if (message.type === "consistency_started") {
        setIsCheckingConsistency(true);
        awaitEnd("consistency");
      } else if (message.type === "consistency_complete") {
        checkEnded("consistency");
        // A new run replaces the last one's failure. Loading an older result does not.
        setConsistencyError(null);
        setConsistencyLoadError(null);
        const request = ++consistencyRequestRef.current;
        const isCurrent = () => isActive && request === consistencyRequestRef.current;

        qualityApi.getConsistencyIssues(projectId, accessToken, branch)
          .then((r) => { if (isCurrent()) showConsistencyResult(r, true); })
          .catch((err) => {
            if (!isCurrent()) return;
            setConsistencyCheck((check) => ({ ...check, running: false, failed: false }));
            setConsistencyLoadError(getApiErrorMessage(err, "Failed to load consistency results"));
          })
          .finally(() => { if (isCurrent()) setIsCheckingConsistency(false); });
      } else if (message.type === "consistency_failed") {
        checkEnded("consistency");
        consistencyRequestRef.current++;
        setConsistencyCheck((check) => ({ ...check, running: false }));
        setIsCheckingConsistency(false);
        setConsistencyError(message.error ?? "Consistency check failed");
      } else if (message.type === "duplicates_started") {
        setIsDetectingDuplicates(true);
        awaitEnd("duplicates");
      } else if (message.type === "duplicates_complete") {
        checkEnded("duplicates");
        setDuplicatesError(null);
        setDuplicatesLoadError(null);
        const request = ++duplicatesRequestRef.current;
        const isCurrent = () => isActive && request === duplicatesRequestRef.current;

        qualityApi.getLatestDuplicates(projectId, accessToken, branch)
          .then((r) => { if (isCurrent()) showDuplicatesResult(r, true); })
          .catch((err) => {
            if (!isCurrent()) return;
            setDuplicatesCheck((check) => ({ ...check, running: false, failed: false }));
            setDuplicatesLoadError(getApiErrorMessage(err, "Failed to load duplicate results"));
          })
          .finally(() => { if (isCurrent()) setIsDetectingDuplicates(false); });
      } else if (message.type === "duplicates_failed") {
        checkEnded("duplicates");
        duplicatesRequestRef.current++;
        setDuplicatesCheck((check) => ({ ...check, running: false }));
        setIsDetectingDuplicates(false);
        setDuplicatesError(message.error ?? "Duplicate detection failed");
      }
    };

    let opened = false;
    const manager = new NotificationSocketManager<QualityWebSocketMessage>(
      (message, error, close, open) => createQualityWebSocket(projectId, message, error, close, accessToken, open),
      handleQualityMessage,
      () => {
        if (!isActive) return;
        // Reload cached findings after a reconnect, including updates from other clients.
        if (opened) {
          const consistencyRequest = consistencyRequestRef.current;
          const duplicatesRequest = duplicatesRequestRef.current;
          qualityApi.getConsistencyIssues(projectId, accessToken, branch)
            .then(r => { if (isActive && consistencyRequest === consistencyRequestRef.current) showConsistencyResult(r); })
            .catch((err) => { if (isActive && consistencyRequest === consistencyRequestRef.current && !neverChecked(err)) setConsistencyLoadError("Failed to recover consistency results"); });
          qualityApi.getLatestDuplicates(projectId, accessToken, branch)
            .then(r => { if (isActive && duplicatesRequest === duplicatesRequestRef.current) showDuplicatesResult(r); })
            .catch((err) => { if (isActive && duplicatesRequest === duplicatesRequestRef.current && !neverChecked(err)) setDuplicatesLoadError("Failed to recover duplicate results"); });
        }
        opened = true;
      },
      undefined,
      () => {
        if (!isActive) return;
        release("consistency");
        release("duplicates");
      },
    );
    const timeoutId = setTimeout(() => manager.connect(), 100);

    return () => {
      isActive = false;
      clearTimeout(timeoutId);
      clearTimeout(timers.consistency);
      clearTimeout(timers.duplicates);
      delete timers.consistency;
      delete timers.duplicates;
      manager.disconnect();
    };
  }, [isOpen, projectId, accessToken, branch, checkEnded, showConsistencyResult, showDuplicatesResult]);

  // Dismiss an issue
  const handleDismissIssue = async (issueId: string) => {
    if (!accessToken) return;

    const scope = scopeRef.current;
    try {
      await lintApi.dismissIssue(projectId, issueId, accessToken);
      if (scope !== scopeRef.current) return;
      setDismissError(null);
      // Remove from local state
      setIssues((prev) => prev.filter((i) => i.id !== issueId));
      // Update counts
      if (summary) {
        const issue = issues.find((i) => i.id === issueId);
        if (issue) {
          setSummary((prev) =>
            prev
              ? {
                  ...prev,
                  total_issues: prev.total_issues - 1,
                  error_count:
                    issue.issue_type === "error" ? prev.error_count - 1 : prev.error_count,
                  warning_count:
                    issue.issue_type === "warning"
                      ? prev.warning_count - 1
                      : prev.warning_count,
                  info_count:
                    issue.issue_type === "info" ? prev.info_count - 1 : prev.info_count,
                }
              : null
          );
        }
      }
    } catch (err) {
      if (scope !== scopeRef.current) return;
      console.error("Failed to dismiss issue:", err);
      setDismissError(`Could not dismiss the issue. ${getApiErrorMessage(err, "")}`.trim());
    }
  };

  // Handle filter change - update filter and fetch matching issues
  const handleFilterChange = useCallback((newFilter: IssueFilter) => {
    setFilter(newFilter);
    fetchData(newFilter);
  }, [fetchData]);

  // Issues are now pre-filtered by the API, no client-side filtering needed
  const filteredIssues = issues;

  // Arrow keys move between the tabs; the tab a key lands on opens.
  const handleTabKey = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const at = HEALTH_TABS.indexOf(activeTab);
    const last = HEALTH_TABS.length - 1;
    const next = { ArrowRight: at === last ? 0 : at + 1, ArrowLeft: at === 0 ? last : at - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActiveTab(HEALTH_TABS[next]);
    document.getElementById(`${tabsId}-${HEALTH_TABS[next]}`)?.focus();
  };

  if (!isOpen) return null;

  const consistencyBusy = isCheckingConsistency || consistencyCheck.running;
  const duplicatesBusy = isDetectingDuplicates || duplicatesCheck.running;
  const failedCheck = (check: LastCheck, busy: boolean, name: string, found: number) => check.failed && !busy
    ? `The last ${name} check failed. ${found > 0 ? "These results come from an earlier check." : "Run a new one to see the current state."}`
    : null;
  const consistencyProblem = consistencyError ?? consistencyLoadError ?? failedCheck(consistencyCheck, consistencyBusy, "consistency", consistencyIssues.length);
  const duplicatesProblem = duplicatesError ?? duplicatesLoadError ?? failedCheck(duplicatesCheck, duplicatesBusy, "duplicate", duplicateClusters.length);

  return (
    <div className="flex h-full flex-col border-l border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      {/* Header */}
      <div className="border-b border-slate-200 dark:border-slate-700">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Health Check
            </h2>
            {isRunning && (
              <span className="flex items-center gap-1 rounded-full bg-primary-100 px-2 py-0.5 text-xs text-primary-700 dark:bg-primary-900/30 dark:text-primary-400">
                <Loader2 className="h-3 w-3 animate-spin" />
                Running
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {activeTab === "lint" && (
              // Only offer Clear when there's actually something to clear.
              // A completed run with zero issues should re-prompt Run Lint.
              summary?.last_run?.status === "completed" && !isRunning && summary.total_issues > 0 ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleClearResults}
                  disabled={isClearing || !accessToken || !canRunLint}
                  className="gap-1"
                >
                  <X className="h-4 w-4" />
                  {isClearing ? "Clearing..." : "Clear"}
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleRunLint}
                  disabled={isRunning || !accessToken || !canRunLint}
                  className="gap-1"
                >
                  <RefreshCw className={cn("h-4 w-4", isRunning && "animate-spin")} />
                  {isRunning ? "Running..." : "Run Lint"}
                </Button>
              )
            )}
            {activeTab === "consistency" && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleRunConsistencyCheck}
                disabled={consistencyBusy || !accessToken}
                className="gap-1"
              >
                <ShieldCheck className={cn("h-4 w-4", consistencyBusy && "animate-spin")} />
                {consistencyBusy ? "Checking..." : "Run Check"}
              </Button>
            )}
            {activeTab === "duplicates" && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleDetectDuplicates}
                disabled={duplicatesBusy || !accessToken}
                className="gap-1"
              >
                <Copy className={cn("h-4 w-4", duplicatesBusy && "animate-spin")} />
                {duplicatesBusy ? "Detecting..." : "Find Duplicates"}
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={onClose} className="h-8 w-8 p-0" aria-label="Close">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
        {/* Tabs */}
        <div role="tablist" aria-label="Health checks" className="flex px-4">
          {HEALTH_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              id={`${tabsId}-${tab}`}
              aria-selected={activeTab === tab}
              aria-controls={activeTab === tab ? `${tabsId}-panel` : undefined}
              tabIndex={activeTab === tab ? 0 : -1}
              onClick={() => setActiveTab(tab)}
              onKeyDown={handleTabKey}
              className={cn(
                "border-b-2 px-3 py-1.5 text-xs font-medium transition-colors",
                activeTab === tab
                  ? "border-primary-500 text-primary-600 dark:text-primary-400"
                  : "border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300"
              )}
            >
              {tab === "lint" ? "Lint" : tab === "consistency" ? "Consistency" : "Duplicates"}
            </button>
          ))}
        </div>
      </div>

      {/* One panel for whichever tab is open; the tab names it. */}
      <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${activeTab}`} className="flex min-h-0 flex-1 flex-col">
      {/* Lint Tab */}
      {activeTab === "lint" && (
      <>
      {/* Summary */}
      {summary && (
        <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-700">
          <div className="grid grid-cols-4 gap-2">
            <SummaryCard
              label="Errors"
              count={summary.error_count}
              color="red"
              active={filter === "error"}
              onClick={() => handleFilterChange(filter === "error" ? "all" : "error")}
            />
            <SummaryCard
              label="Warnings"
              count={summary.warning_count}
              color="amber"
              active={filter === "warning"}
              onClick={() => handleFilterChange(filter === "warning" ? "all" : "warning")}
            />
            <SummaryCard
              label="Info"
              count={summary.info_count}
              color="blue"
              active={filter === "info"}
              onClick={() => handleFilterChange(filter === "info" ? "all" : "info")}
            />
            <SummaryCard
              label="Total"
              count={summary.total_issues}
              color="slate"
              active={filter === "all"}
              onClick={() => handleFilterChange("all")}
            />
          </div>
          <div className="mt-2 space-y-0.5">
            {summary.last_run && (
              <div className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                <Clock className="h-3 w-3" />
                Last run: {formatDateTime(summary.last_run.started_at)}
                {summary.last_run.status === "completed" && (
                  <CheckCircle2 className="ml-1 h-3 w-3 text-green-500" />
                )}
                {summary.last_run.status === "failed" && (
                  <XCircle className="ml-1 h-3 w-3 text-red-500" />
                )}
              </div>
            )}
            {lintConfigHint && (
              <div className="flex items-center gap-1 text-xs text-slate-400 dark:text-slate-500">
                <Info className="h-3 w-3" />
                {lintConfigHint}
                <span className="mx-0.5">&mdash;</span>
                <Link
                  href={`/projects/${projectId}/settings#lint-config`}
                  className="text-primary-600 hover:underline dark:text-primary-400"
                >
                  configure
                </Link>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Error message */}
      {error && (
        <div role="alert" className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-400">
          <span className="min-w-0">{error}</span>
          {!summary && (
            <Button size="sm" variant="outline" onClick={() => fetchData()}>
              Try again
            </Button>
          )}
        </div>
      )}

      {dismissError && (
        <div role="alert" className="mx-4 mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-400">
          {dismissError}
        </div>
      )}

      {/* Loading */}
      {isLoading && (
        <div role="status" aria-label="Loading issues" className="flex flex-1 items-center justify-center p-8">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary-200 border-t-primary-600" />
        </div>
      )}

      {/* No issues (only after a completed run) */}
      {!isLoading && summary?.last_run?.status === "completed" && summary.total_issues === 0 && (
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
          <CheckCircle2 className="h-12 w-12 text-green-500" />
          <p className="mt-4 text-sm font-medium text-slate-700 dark:text-slate-300">
            No issues found
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Your ontology looks healthy!
          </p>
        </div>
      )}

      {/* No run yet */}
      {!isLoading && summary && !summary.last_run && (
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
          <Info className="h-12 w-12 text-slate-300 dark:text-slate-600" />
          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
            No lint run yet
          </p>
          <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
            Click &ldquo;Run Lint&rdquo; to check your ontology
          </p>
        </div>
      )}

      {/* The chosen severity has none */}
      {!isLoading && !error && filter !== "all" && filteredIssues.length === 0 && !!summary?.total_issues && (
        <p role="status" className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          {{ error: "No errors", warning: "No warnings", info: "No info issues" }[filter]}
        </p>
      )}

      {/* Issues list */}
      {!isLoading && filteredIssues.length > 0 && (
        <div className="flex-1 overflow-y-auto p-4">
          <div className="space-y-2">
            {filteredIssues.map((issue) => (
              <IssueCard
                key={issue.id}
                issue={issue}
                onNavigate={onNavigateToClass}
                onDismiss={accessToken ? () => handleDismissIssue(issue.id) : undefined}
              />
            ))}
          </div>
        </div>
      )}
      </>
      )}

      {/* Consistency Tab */}
      {activeTab === "consistency" && (
        <div className="flex-1 overflow-y-auto p-4">
          {consistencyProblem && (
            <div role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-400">
              {consistencyProblem}
            </div>
          )}
          {(consistencyBusy || isLoadingCachedConsistency || (consistencyCheck.result === "unknown" && !consistencyProblem)) && (
            <div role="status" className="flex flex-col items-center justify-center gap-3 py-8">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary-200 border-t-primary-600" />
              {consistencyBusy
                ? <p className="text-sm text-slate-600 dark:text-slate-400">A consistency check is running.</p>
                : <span className="sr-only">Loading the last check</span>}
            </div>
          )}
          {!consistencyBusy && !isLoadingCachedConsistency && !consistencyProblem && consistencyCheck.result !== "unknown" && consistencyIssues.length === 0 && (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <ShieldCheck className={cn("h-12 w-12", consistencyCheck.result === "loaded" && !consistencyCheck.stale ? "text-green-500" : "text-slate-400")} />
              <p className="mt-4 text-sm font-medium text-slate-700 dark:text-slate-300">
                {consistencyCheck.result === "loaded" ? "No consistency issues" : "Not checked yet"}
              </p>
              {consistencyCheck.stale && <ChangedSinceCheck className="mt-3" />}
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Run a consistency check to validate your ontology structure.
              </p>
            </div>
          )}
          {consistencyIssues.length > 0 && consistencyCheck.stale && <ChangedSinceCheck className="mb-3" />}
          {consistencyIssues.length > 0 && (
            <div className="space-y-2">
              {consistencyIssues.map((issue, idx) => (
                <div
                  key={`${issue.rule_id}-${issue.entity_iri}-${idx}`}
                  className={cn(
                    "rounded-lg border p-3",
                    issue.severity === "error" && "border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-900/10",
                    issue.severity === "warning" && "border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-900/10",
                    issue.severity === "info" && "border-blue-200 bg-blue-50 dark:border-blue-900/50 dark:bg-blue-900/10"
                  )}
                >
                  <div className="flex items-start gap-2">
                    {issue.severity === "error" && <XCircle className="h-4 w-4 shrink-0 text-red-500" />}
                    {issue.severity === "warning" && <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />}
                    {issue.severity === "info" && <Info className="h-4 w-4 shrink-0 text-blue-500" />}
                    <div className="min-w-0 flex-1">
                      <span className="rounded-sm bg-slate-200/50 px-1.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-700/50 dark:text-slate-400">
                        {issue.rule_id}
                      </span>
                      <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                        {issue.message}
                      </p>
                      {issue.entity_iri && (
                        <button
                          onClick={() => onNavigateToClass?.(issue.entity_iri, issue.entity_type)}
                          className="mt-1 text-xs text-primary-600 hover:underline dark:text-primary-400"
                        >
                          {getLocalName(issue.entity_iri)}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Duplicates Tab */}
      {activeTab === "duplicates" && (
        <div className="flex-1 overflow-y-auto p-4">
          {duplicatesProblem && (
            <div role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-400">
              {duplicatesProblem}
            </div>
          )}
          {(duplicatesBusy || isLoadingCachedDuplicates || (duplicatesCheck.result === "unknown" && !duplicatesProblem)) && (
            <div role="status" className="flex flex-col items-center justify-center gap-3 py-8">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary-200 border-t-primary-600" />
              {duplicatesBusy
                ? <p className="text-sm text-slate-600 dark:text-slate-400">A duplicate check is running.</p>
                : <span className="sr-only">Loading the last check</span>}
            </div>
          )}
          {!duplicatesBusy && !isLoadingCachedDuplicates && !duplicatesProblem && duplicatesCheck.result !== "unknown" && duplicateClusters.length === 0 && (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              {duplicatesCheck.result === "loaded"
                ? <CheckCircle2 className={cn("h-12 w-12", duplicatesCheck.stale ? "text-slate-400" : "text-green-500")} />
                : <Copy className="h-12 w-12 text-slate-400" />}
              <p className="mt-4 text-sm font-medium text-slate-700 dark:text-slate-300">
                {duplicatesCheck.result === "loaded" ? "No duplicates detected" : "Not checked for duplicates yet"}
              </p>
              {duplicatesCheck.stale && <ChangedSinceCheck className="mt-3" />}
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Click &ldquo;Find Duplicates&rdquo; to scan for near-duplicate entities.
              </p>
            </div>
          )}
          {duplicateClusters.length > 0 && duplicatesCheck.stale && <ChangedSinceCheck className="mb-3" />}
          {duplicateClusters.length > 0 && (
            <div className="space-y-3">
              {duplicateClusters.map((cluster, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/50 dark:bg-amber-900/10"
                >
                  <div className="mb-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                    {Math.round(cluster.similarity * 100)}% similar
                  </div>
                  <div className="space-y-1">
                    {cluster.entities.map((entity) => (
                      <button
                        key={entity.iri}
                        onClick={() => onNavigateToClass?.(entity.iri, entity.entity_type)}
                        className="flex w-full items-center gap-2 text-left text-sm text-primary-600 hover:underline dark:text-primary-400"
                      >
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-owl-class/10 border border-owl-class/50">
                          <span className="text-[8px] font-bold text-owl-class">
                            {entity.entity_type === "class" ? "C" : entity.entity_type === "property" ? "P" : "I"}
                          </span>
                        </span>
                        {entity.label || getLocalName(entity.iri)}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      </div>
    </div>
  );
}

function ChangedSinceCheck({ className }: { className?: string }) {
  return (
    <p role="status" className={cn("flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-left text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-900/10 dark:text-amber-200", className)}>
      <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
      The ontology has changed since this check.
    </p>
  );
}

interface SummaryCardProps {
  label: string;
  count: number;
  color: "red" | "amber" | "blue" | "slate";
  active?: boolean;
  onClick?: () => void;
}

function SummaryCard({ label, count, color, active, onClick }: SummaryCardProps) {
  const colorClasses = {
    red: "text-red-600 dark:text-red-400",
    amber: "text-amber-600 dark:text-amber-400",
    blue: "text-blue-600 dark:text-blue-400",
    slate: "text-slate-600 dark:text-slate-400",
  };

  const bgClasses = {
    red: "bg-red-50 dark:bg-red-900/20",
    amber: "bg-amber-50 dark:bg-amber-900/20",
    blue: "bg-blue-50 dark:bg-blue-900/20",
    slate: "bg-slate-50 dark:bg-slate-800",
  };

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={!!active}
      className={cn(
        "rounded-lg p-2 text-center transition-all",
        bgClasses[color],
        active && "ring-2 ring-primary-500 ring-offset-1"
      )}
    >
      <p className={cn("text-lg font-semibold", colorClasses[color])}>{count}</p>
      <p className="text-[10px] text-slate-500 dark:text-slate-400">{label}</p>
    </button>
  );
}

interface IssueCardProps {
  issue: LintIssue;
  onNavigate?: (iri: string, subjectType?: string) => void;
  onDismiss?: () => void;
}

const SUBJECT_TYPE_BADGE: Record<SubjectType, { letter: string; colorClass: string }> = {
  class: { letter: "C", colorClass: "text-owl-class bg-owl-class/10 border-owl-class/50" },
  property: { letter: "P", colorClass: "text-emerald-600 bg-emerald-100/50 border-emerald-500/50 dark:text-emerald-400 dark:bg-emerald-900/20 dark:border-emerald-400/50" },
  individual: { letter: "I", colorClass: "text-violet-600 bg-violet-100/50 border-violet-500/50 dark:text-violet-400 dark:bg-violet-900/20 dark:border-violet-400/50" },
  other: { letter: "?", colorClass: "text-slate-500 bg-slate-100/50 border-slate-400/50 dark:text-slate-400 dark:bg-slate-700/50 dark:border-slate-500/50" },
};

function resolveBadgeKey(subjectType: SubjectType | null): SubjectType {
  if (subjectType === null) return "other";
  if (subjectType in SUBJECT_TYPE_BADGE) return subjectType;
  // Unknown SubjectType from backend (schema drift) — surface for observability.
  console.error("Unknown lint issue subject_type:", subjectType);
  return "other";
}

function IssueCard({ issue, onNavigate, onDismiss }: IssueCardProps) {
  // Resolved once so the subject button and the related-entity buttons agree
  // on the entity type when navigating. duplicate-label and similar rules
  // emit `duplicate_iris` for entities of the same kind as `subject_type`.
  const subjectTypeKey = resolveBadgeKey(issue.subject_type);
  const subjectBadge = SUBJECT_TYPE_BADGE[subjectTypeKey];
  return (
    <div
      className={cn(
        "rounded-lg border p-3",
        issueColors[issue.issue_type]
      )}
    >
      <div className="flex items-start gap-2">
        {issueIcons[issue.issue_type]}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="rounded-sm bg-slate-200/50 px-1.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-700/50 dark:text-slate-400">
              {issue.rule_id}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
            {issue.message}
          </p>
          {issue.subject_iri && (
            <button
              onClick={() => onNavigate?.(issue.subject_iri!, subjectTypeKey)}
              className="mt-2 flex items-center gap-1 text-xs text-primary-600 hover:text-primary-700 hover:underline dark:text-primary-400"
              title={issue.subject_iri}
            >
              <span
                aria-label={`subject type: ${subjectTypeKey}`}
                data-testid={`subject-type-badge-${subjectTypeKey}`}
                className={cn("flex h-4 w-4 items-center justify-center rounded-full border", subjectBadge.colorClass)}
              >
                <span className="text-[8px] font-bold">{subjectBadge.letter}</span>
              </span>
              {getLocalName(issue.subject_iri)}
              <ExternalLink className="h-3 w-3 opacity-50" />
            </button>
          )}
          {/* Related entities from issue details */}
          {issue.details?.duplicate_iris && issue.details.duplicate_iris.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
              <span>Also:</span>
              {issue.details.duplicate_iris.slice(0, 3).map((iri) => (
                <button
                  key={iri}
                  onClick={() => onNavigate?.(iri, subjectTypeKey)}
                  className="text-primary-600 hover:text-primary-700 hover:underline dark:text-primary-400"
                  title={iri}
                >
                  {getLocalName(iri)}
                </button>
              ))}
              {issue.details.duplicate_iris.length > 3 && (
                <span>+{issue.details.duplicate_iris.length - 3} more</span>
              )}
            </div>
          )}
          {/* Conflicting values from label-per-language */}
          {issue.details?.labels && issue.details.labels.length > 1 && (
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span>Values: </span>
              {issue.details.labels.map((label, i) => (
                <span key={i}>
                  {i > 0 && ", "}
                  <span className="font-mono text-slate-600 dark:text-slate-300">&ldquo;{label}&rdquo;</span>
                </span>
              ))}
            </div>
          )}
        </div>
        {onDismiss && (
          <button
            onClick={onDismiss}
            className="rounded-sm p-1 text-slate-400 hover:bg-slate-200/50 hover:text-slate-600 dark:hover:bg-slate-700/50 dark:hover:text-slate-300"
            title="Dismiss issue"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
