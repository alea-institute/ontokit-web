/**
 * Quality-related type definitions for ontology consistency checks and cross-references
 */

export type ConsistencySeverity = "error" | "warning" | "info";

export type ConsistencyRuleId =
  | "orphan_class"
  | "cycle_detect"
  | "unused_property"
  | "missing_label"
  | "missing_comment"
  | "orphan_individual"
  | "empty_domain"
  | "empty_range"
  | "duplicate_label"
  | "deprecated_parent"
  | "dangling_ref"
  | "multi_root";

export interface ConsistencyIssue {
  rule_id: ConsistencyRuleId;
  severity: ConsistencySeverity;
  entity_iri: string;
  entity_type: string;
  message: string;
  details?: Record<string, unknown>;
}

/** What a branch's quality answer says about its last check. An older server sends none of this. */
export interface QualityRunInfo {
  last_run?: "none" | "running" | "failed" | "finished" | null;
  /** False once the ontology has changed since the check behind this answer. */
  is_current?: boolean | null;
  /** The commit the check read. */
  commit_hash?: string | null;
}

export interface ConsistencyCheckResult extends QualityRunInfo {
  project_id: string;
  branch: string;
  issues: ConsistencyIssue[];
  /** Blank when no check has run yet. */
  checked_at?: string | null;
  duration_ms: number;
}

export type ReferenceContext =
  | "parent_iris"
  | "domain_iris"
  | "range_iris"
  | "type_iris"
  | "equivalent_iris"
  | "disjoint_iris"
  | "some_values_from"
  | "annotation_value"
  | "see_also"
  | "inverse_of";

export interface CrossReference {
  source_iri: string;
  source_type: string;
  source_label?: string;
  reference_context: ReferenceContext;
}

export interface CrossReferenceGroup {
  context: ReferenceContext;
  context_label: string;
  references: CrossReference[];
}

export interface CrossReferencesResponse {
  target_iri: string;
  total: number;
  groups: CrossReferenceGroup[];
}

export interface DuplicateCluster {
  entities: Array<{
    iri: string;
    label: string;
    entity_type: string;
  }>;
  similarity: number;
}

export interface DuplicateDetectionResult extends QualityRunInfo {
  clusters: DuplicateCluster[];
  threshold: number;
  /** Blank when no check has run yet. */
  checked_at?: string | null;
}

/** A quality job that has not produced a result: still queued, or ended without one. */
export interface QualityJobPendingResponse {
  job_id: string;
  status: "pending" | "queued" | "running" | "failed" | "not_found";
  error?: string | null;
}
