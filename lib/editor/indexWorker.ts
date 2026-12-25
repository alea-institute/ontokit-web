// Web Worker for building IRI index from Turtle content
// This runs in a separate thread to avoid blocking the main UI

import { iterateSubjectLines, type IriPosition } from "@/lib/editor/turtleIris";
import { parseObjectTerm } from "@/lib/ontology/turtleBlockParser";

export type { IriPosition };

export interface IndexWorkerMessage {
  type: 'index';
  content: string;
  issues: Array<{ id: string; subject_iri: string | null; rule_id: string; message: string; issue_type: string }>;
}

export interface IndexWorkerResult {
  type: 'result';
  positions: Array<[string, IriPosition]>; // Issue ID to position (for lint diagnostics)
  iriIndex: Array<[string, IriPosition]>; // Full IRI to position index (for "View in Source")
  iriLabels: Array<[string, string]>; // Full IRI to rdfs:label (best-guess from source)
  diagnostics: Array<{
    issueId: string;
    startLineNumber: number;
    startColumn: number;
    endLineNumber: number;
    endColumn: number;
    message: string;
    severity: string;
  }>;
  stats: {
    linesProcessed: number;
    irisIndexed: number;
    localNamesIndexed: number;
    issuesMatched: number;
    timeMs: number;
  };
}

// An rdfs:label and its whole string, in any quoting that closes on the same line
const LABEL_LITERAL =
  /(?:rdfs:label|<http:\/\/www\.w3\.org\/2000\/01\/rdf-schema#label>)\s*("""(?:[^"\\]|\\.|"(?!""))*"""|'''(?:[^'\\]|\\.|'(?!''))*'''|"(?!"")(?:[^"\\]|\\.)*"|'(?!'')(?:[^'\\]|\\.)*')/;

// Build IRI index and label map from content
// Only indexes IRIs in SUBJECT position (definitions)
// This ensures we find where entities are defined, not where they're referenced
function buildIriIndex(content: string): { index: Map<string, IriPosition>; labels: Map<string, string> } {
  const index = new Map<string, IriPosition>();
  const labels = new Map<string, string>();
  let currentSubjectIri: string | null = null;

  for (const { text, inLiteral, subject } of iterateSubjectLines(content)) {
    if (subject !== undefined) {
      currentSubjectIri = subject?.iri ?? null;
      if (subject && !index.has(subject.iri)) index.set(subject.iri, subject.position);
    }

    // Extract rdfs:label from any line in the current subject block
    const trimmed = text.trim();
    if (currentSubjectIri && !inLiteral && !trimmed.startsWith("#") && !labels.has(currentSubjectIri)) {
      const labelMatch = trimmed.match(LABEL_LITERAL);
      if (labelMatch) {
        labels.set(currentSubjectIri, String(parseObjectTerm(labelMatch[1], {}).value));
      }
    }
  }

  return { index, labels };
}

// Try to find an IRI in the index with flexible matching
function findIriInIndex(
  iri: string,
  index: Map<string, IriPosition>,
  localNameIndex: Map<string, IriPosition>
): IriPosition | null {
  // 1. Exact match
  if (index.has(iri)) {
    return index.get(iri)!;
  }

  // 2. Try without trailing slash/hash differences
  const normalized = iri.replace(/[/#]$/, '');
  if (index.has(normalized)) {
    return index.get(normalized)!;
  }

  // 3. Try matching by local name (fragment or last path segment)
  const localName = iri.includes('#')
    ? iri.split('#').pop()
    : iri.split('/').pop();

  if (localName && localNameIndex.has(localName)) {
    return localNameIndex.get(localName)!;
  }

  return null;
}

// Worker message handler
self.onmessage = (event: MessageEvent<IndexWorkerMessage>) => {
  const startTime = performance.now();
  const { content, issues } = event.data;

  // Build the index
  try {
    const { index: iriIndex, labels: iriLabels } = buildIriIndex(content);

  // Also build a local name index for fallback matching
  const localNameIndex = new Map<string, IriPosition>();
  for (const [iri, pos] of iriIndex) {
    const localName = iri.includes('#')
      ? iri.split('#').pop()
      : iri.split('/').pop();
    if (localName && !localNameIndex.has(localName)) {
      localNameIndex.set(localName, pos);
    }
  }

  // Match issues to positions
  const positions: Array<[string, IriPosition]> = [];
  const diagnostics: IndexWorkerResult['diagnostics'] = [];
  let issuesMatched = 0;
  const unmatchedIris: string[] = [];

  for (const issue of issues) {
    if (!issue.subject_iri) continue;

    const pos = findIriInIndex(issue.subject_iri, iriIndex, localNameIndex);
    if (pos) {
      issuesMatched++;
      positions.push([issue.id, pos]);
      diagnostics.push({
        issueId: issue.id,
        startLineNumber: pos.line,
        startColumn: pos.col,
        endLineNumber: pos.line,
        endColumn: pos.col + pos.len,
        message: `[${issue.rule_id}] ${issue.message}`,
        severity: issue.issue_type,
      });
    } else {
      unmatchedIris.push(issue.subject_iri);
      // Still add the diagnostic but without position
      diagnostics.push({
        issueId: issue.id,
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: 1,
        endColumn: 1,
        message: `[${issue.rule_id}] ${issue.message}`,
        severity: issue.issue_type,
      });
    }
  }

  const endTime = performance.now();

  // Log debugging info
  if (unmatchedIris.length > 0) {
    console.log("[IndexWorker] %d unmatched IRIs. Examples:", unmatchedIris.length, unmatchedIris.slice(0, 5));

    // Log what's in the index that might be similar
    const sampleIri = unmatchedIris[0];
    if (sampleIri) {
      const localName = sampleIri.split('/').pop() || sampleIri.split('#').pop();
      console.log(`[IndexWorker] Looking for local name "${localName}" in index...`);

      // Check if local name exists in any indexed IRI
      for (const [iri] of iriIndex) {
        if (iri.includes(localName || '')) {
          console.log(`[IndexWorker] Found similar in index: ${iri}`);
          break;
        }
      }
    }
  }

  const result: IndexWorkerResult = {
    type: 'result',
    positions,
    iriIndex: Array.from(iriIndex.entries()), // Full IRI index for "View in Source"
    iriLabels: Array.from(iriLabels.entries()), // Full IRI to rdfs:label
    diagnostics,
    stats: {
      linesProcessed: content.split("\n").length,
      irisIndexed: iriIndex.size,
      localNamesIndexed: localNameIndex.size,
      issuesMatched,
      timeMs: Math.round(endTime - startTime),
    },
  };

  self.postMessage(result);
  } catch (error) {
    console.error('[IndexWorker] Error during indexing:', error);
    // Send empty result on error
    self.postMessage({
      type: 'result',
      positions: [],
      iriIndex: [],
      iriLabels: [],
      diagnostics: [],
      stats: {
        linesProcessed: 0,
        irisIndexed: 0,
        localNamesIndexed: 0,
        issuesMatched: 0,
        timeMs: 0,
      },
    } as IndexWorkerResult);
  }
};

export {};
