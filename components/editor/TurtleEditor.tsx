"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { flushSync } from "react-dom";
import Editor, { OnMount, BeforeMount, loader } from "@monaco-editor/react";
import type { editor, languages } from "monaco-editor";
import { escapeMarkdown, escapeMarkdownLinks, markdownCode, markdownIri } from "@/lib/editor/markdown";
import {
  turtleLanguageConfiguration,
  turtleTokensProvider,
  commonPrefixes,
  commonProperties,
  TURTLE_LANGUAGE_ID,
} from "@/lib/editor/languages/turtle";
import { findIriAtColumn, isInternalIri, readEditorNamespaces } from "@/lib/editor/turtleIris";

// Configure Monaco to load from CDN for faster initial load
loader.config({
  paths: {
    vs: 'https://cdn.jsdelivr.net/npm/monaco-editor@0.45.0/min/vs'
  }
});

export interface TurtleDiagnostic {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
  message: string;
  severity: "error" | "warning" | "info" | "hint";
  /** The lint issue this marker stands for. */
  issueId?: string;
}

export interface TurtleEditorProps {
  /** The Turtle content to display/edit */
  value: string;
  /** Callback when content changes */
  onChange?: (value: string) => void;
  /** Whether the editor is read-only */
  readOnly?: boolean;
  /** Height of the editor (CSS value) */
  height?: string;
  /** Diagnostics to display as markers */
  diagnostics?: TurtleDiagnostic[];
  /** Callback when user clicks on a diagnostic marker */
  onDiagnosticClick?: (diagnostic: TurtleDiagnostic) => void;
  /** Callback when editor is ready */
  onReady?: (editor: editor.IStandaloneCodeEditor) => void;
  /** Callback when clicking on an internal IRI link (prefixed name) */
  onInternalLinkClick?: (iri: string) => void;
  /** Map of full IRI to rdfs:label for hover display */
  iriLabelMap?: Map<string, string>;
  /** Show minimap */
  minimap?: boolean;
  /** Show line numbers */
  lineNumbers?: boolean;
  /** Word wrap mode */
  wordWrap?: "on" | "off" | "wordWrapColumn" | "bounded";
  /** Font size in pixels */
  fontSize?: number;
  /** Theme override (defaults to system preference) */
  theme?: "light" | "dark";
}

// Track if language is already registered to avoid duplicate registration
let languageRegistered = false;

// Module-level label cache for the hover provider (updated from iriLabelMap prop)
let hoverLabelCache = new Map<string, string>();

/**
 * Monaco-based Turtle/RDF editor with syntax highlighting
 */
export function TurtleEditor({
  value,
  onChange,
  readOnly = false,
  height = "400px",
  diagnostics = [],
  onDiagnosticClick,
  onReady,
  onInternalLinkClick,
  iriLabelMap,
  minimap = false,
  lineNumbers = true,
  wordWrap = "on",
  fontSize = 14,
  theme,
}: TurtleEditorProps) {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof import("monaco-editor") | null>(null);
  const [isReady, setIsReady] = useState(false);
  const onInternalLinkClickRef = useRef(onInternalLinkClick);
  const diagnosticClickRef = useRef({ diagnostics, onDiagnosticClick });
  useEffect(() => {
    diagnosticClickRef.current = { diagnostics, onDiagnosticClick };
  }, [diagnostics, onDiagnosticClick]);

  // Keep ref updated
  useEffect(() => {
    onInternalLinkClickRef.current = onInternalLinkClick;
  }, [onInternalLinkClick]);

  // Keep module-level label cache in sync with prop
  useEffect(() => {
    hoverLabelCache = iriLabelMap ?? new Map();
  }, [iriLabelMap]);

  // Detect system theme if not overridden
  const [systemTheme, setSystemTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    if (typeof window !== "undefined") {
      const isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      setSystemTheme(isDark ? "dark" : "light");

      const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      const handler = (e: MediaQueryListEvent) => {
        setSystemTheme(e.matches ? "dark" : "light");
      };
      mediaQuery.addEventListener("change", handler);
      return () => mediaQuery.removeEventListener("change", handler);
    }
  }, []);

  const effectiveTheme = theme || systemTheme;

  // Register Turtle language before editor mounts
  const handleBeforeMount: BeforeMount = useCallback((monaco) => {
    if (languageRegistered) return;

    // Register the Turtle language
    monaco.languages.register({
      id: TURTLE_LANGUAGE_ID,
      extensions: [".ttl", ".turtle", ".n3"],
      aliases: ["Turtle", "turtle", "ttl", "N3"],
      mimetypes: ["text/turtle", "application/x-turtle"],
    });

    // Set language configuration
    monaco.languages.setLanguageConfiguration(
      TURTLE_LANGUAGE_ID,
      turtleLanguageConfiguration as languages.LanguageConfiguration
    );

    // Set monarch tokenizer
    monaco.languages.setMonarchTokensProvider(
      TURTLE_LANGUAGE_ID,
      turtleTokensProvider as languages.IMonarchLanguage
    );

    // Register completion provider
    monaco.languages.registerCompletionItemProvider(TURTLE_LANGUAGE_ID, {
      provideCompletionItems: (model: editor.ITextModel, position: { lineNumber: number; column: number }) => {
        const word = model.getWordUntilPosition(position);
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };

        const suggestions: languages.CompletionItem[] = [
          // Prefix suggestions
          ...commonPrefixes.map((p) => ({
            label: `@prefix ${p.prefix}:`,
            kind: monaco.languages.CompletionItemKind.Snippet,
            insertText: `@prefix ${p.prefix}: <${p.namespace}> .`,
            insertTextRules:
              monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            detail: p.namespace,
            range,
          })),
          // Property suggestions
          ...commonProperties.map((p) => ({
            label: p.label,
            kind: monaco.languages.CompletionItemKind.Property,
            insertText: p.label,
            detail: p.detail,
            range,
          })),
          // Common type shortcuts
          {
            label: "owl:Class",
            kind: monaco.languages.CompletionItemKind.Class,
            insertText: "owl:Class",
            detail: "OWL Class declaration",
            range,
          },
          {
            label: "owl:ObjectProperty",
            kind: monaco.languages.CompletionItemKind.Property,
            insertText: "owl:ObjectProperty",
            detail: "OWL Object Property",
            range,
          },
          {
            label: "owl:DatatypeProperty",
            kind: monaco.languages.CompletionItemKind.Property,
            insertText: "owl:DatatypeProperty",
            detail: "OWL Datatype Property",
            range,
          },
        ];

        return { suggestions };
      },
    });

    // Register hover provider for IRIs
    monaco.languages.registerHoverProvider(TURTLE_LANGUAGE_ID, {
      provideHover: (model: editor.ITextModel, position: { lineNumber: number; column: number }) => {
        const token = findIriAtColumn(
          model.getLineContent(position.lineNumber),
          position.column,
          readEditorNamespaces(model.getValue()),
        );
        if (!token) return null;

        const label = hoverLabelCache.get(token.iri);
        return {
          range: {
            startLineNumber: position.lineNumber,
            endLineNumber: position.lineNumber,
            startColumn: token.startColumn,
            endColumn: token.endColumn,
          },
          contents: [
            { value: `**${token.kind === "prefixed" ? escapeMarkdownLinks(token.text) : markdownIri(token.text)}**` },
            ...(label ? [{ value: `Label: ${escapeMarkdown(label)}` }] : []),
            ...(token.kind === "absolute" ? [] : [{ value: `Full IRI: ${markdownCode(token.iri)}` }]),
            { value: token.isInternal ? `*Ctrl+Click to navigate to class*` : `*Ctrl+Click to open in browser*` },
          ],
        };
      },
    });

    // Register link provider for external URLs only
    // Internal links are handled via Ctrl+Click in handleMount
    monaco.languages.registerLinkProvider(TURTLE_LANGUAGE_ID, {
      provideLinks: (model: editor.ITextModel) => {
        const links: languages.ILink[] = [];
        const lineCount = model.getLineCount();

        const namespaces = readEditorNamespaces(model.getValue());

        for (let lineNum = 1; lineNum <= lineCount; lineNum++) {
          const lineContent = model.getLineContent(lineNum);

          // Find full IRIs <http://...> or <https://...>
          const iriMatches = lineContent.matchAll(/<(https?:\/\/[^>\s]+)>/g);
          for (const match of iriMatches) {
            const url = match[1];
            // Skip internal IRIs — these are handled by Ctrl+Click → tree navigation
            if (isInternalIri(url, namespaces)) continue;

            let hostname: string;
            try {
              hostname = new URL(url).hostname;
            } catch {
              continue;
            }

            const startCol = match.index! + 2; // After '<'
            const endCol = startCol + url.length;
            links.push({
              range: {
                startLineNumber: lineNum,
                startColumn: startCol,
                endLineNumber: lineNum,
                endColumn: endCol,
              },
              url: url,
              tooltip: `Ctrl+Click to open ${hostname}`,
            });
          }
        }

        return { links };
      },
    });

    languageRegistered = true;
  }, []);

  // Handle editor mount
  const handleMount: OnMount = useCallback(
    (editor, monaco) => {
      editorRef.current = editor;
      monacoRef.current = monaco;
      setIsReady(true);
      onReady?.(editor);

      const model = editor.getModel();

      // Handle Ctrl+Click for links (relative IRIs and prefixed names)
      editor.onMouseDown((e) => {
        // Check for Ctrl+Click (or Cmd+Click on Mac)
        if ((e.event.ctrlKey || e.event.metaKey) && model) {
          const position = e.target.position;
          if (position) {
            const token = findIriAtColumn(
              model.getLineContent(position.lineNumber),
              position.column,
              readEditorNamespaces(model.getValue()),
            );
            if (token) {
              e.event.preventDefault();
              e.event.stopPropagation();

              if (token.isInternal && onInternalLinkClickRef.current) {
                onInternalLinkClickRef.current(token.iri);
              } else if (token.iri.startsWith('http://') || token.iri.startsWith('https://')) {
                window.open(token.iri, '_blank', 'noopener,noreferrer');
              }
              return;
            }
          }
        }

        // Handle diagnostic gutter click
        const { diagnostics, onDiagnosticClick } = diagnosticClickRef.current;
        if (onDiagnosticClick && e.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN) {
          const lineNumber = e.target.position?.lineNumber;
          if (lineNumber) {
            const diagnostic = diagnostics.find(
              (d) =>
                d.startLineNumber <= lineNumber &&
                d.endLineNumber >= lineNumber
            );
            if (diagnostic) {
              onDiagnosticClick(diagnostic);
            }
          }
        }
      });
    },
    [onReady]
  );

  // Update diagnostics as markers (deferred to not block rendering)
  useEffect(() => {
    if (!isReady || !editorRef.current || !monacoRef.current) return;

    const monaco = monacoRef.current;
    const model = editorRef.current.getModel();
    if (!model) return;

    // Defer marker updates to avoid blocking the main thread
    const timeoutId = setTimeout(() => {
      if (model.isDisposed()) return;

      // Cap the number of markers to prevent UI freezing with large ontologies.
      // Prioritize by severity: errors first, then warnings, then info/hints.
      const MAX_MARKERS = 200;
      const severityOrder: Record<string, number> = {
        error: 0,
        warning: 1,
        info: 2,
        hint: 3,
      };
      const sortedDiagnostics =
        diagnostics.length > MAX_MARKERS
          ? [...diagnostics]
              .sort(
                (a, b) =>
                  (severityOrder[a.severity] ?? 3) -
                  (severityOrder[b.severity] ?? 3)
              )
              .slice(0, MAX_MARKERS)
          : diagnostics;

      const markers: editor.IMarkerData[] = sortedDiagnostics.map((d) => ({
        startLineNumber: d.startLineNumber,
        startColumn: d.startColumn,
        endLineNumber: d.endLineNumber,
        endColumn: d.endColumn,
        message: d.message,
        severity:
          d.severity === "error"
            ? monaco.MarkerSeverity.Error
            : d.severity === "warning"
            ? monaco.MarkerSeverity.Warning
            : d.severity === "hint"
            ? monaco.MarkerSeverity.Hint
            : monaco.MarkerSeverity.Info,
      }));

      monaco.editor.setModelMarkers(model, "turtle-linter", markers);
    }, 100);

    return () => {
      clearTimeout(timeoutId);
      if (model && !model.isDisposed()) {
        monaco.editor.setModelMarkers(model, "turtle-linter", []);
      }
    };
  }, [diagnostics, isReady]);

  // Monaco's wrapper writes `value` back a moment after each render, over anything
  // typed since. Rendering at once leaves no moment in which a key could be lost.
  const handleChange = useCallback(
    (newValue: string | undefined) => {
      if (newValue !== undefined) {
        flushSync(() => onChange?.(newValue));
      }
    },
    [onChange]
  );

  return (
    <div className="turtle-editor-container" style={{ height }}>
      <Editor
        height="100%"
        defaultLanguage={TURTLE_LANGUAGE_ID}
        value={value}
        onChange={handleChange}
        beforeMount={handleBeforeMount}
        onMount={handleMount}
        theme={effectiveTheme === "dark" ? "vs-dark" : "vs"}
        options={{
          readOnly,
          minimap: { enabled: minimap },
          lineNumbers: lineNumbers ? "on" : "off",
          wordWrap,
          fontSize,
          scrollBeyondLastLine: false,
          automaticLayout: true,
          tabSize: 2,
          insertSpaces: true,
          // Monaco would ask to strip U+2028 and U+2029 from every literal in the file.
          unusualLineTerminators: "off",
          padding: { top: 8, bottom: 8 },
          // Performance optimizations
          folding: false,
          foldingStrategy: "indentation",
          renderWhitespace: "none",
          bracketPairColorization: { enabled: false },
          guides: {
            bracketPairs: false,
            indentation: false,
          },
          renderLineHighlight: "none",
          occurrencesHighlight: "off",
          selectionHighlight: false,
          links: true, // Enable clickable links
          colorDecorators: false,
          smoothScrolling: false,
          cursorBlinking: "solid",
          cursorSmoothCaretAnimation: "off",
          // Large file handling
          largeFileOptimizations: true,
          maxTokenizationLineLength: 5000,
          // Suggestions (keep minimal for performance)
          quickSuggestions: false,
          suggestOnTriggerCharacters: false,
          acceptSuggestionOnCommitCharacter: false,
          parameterHints: { enabled: false },
          hover: { enabled: "on", delay: 500 },
        }}
        loading={
          <div className="flex h-full items-center justify-center bg-slate-50 dark:bg-slate-900">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary-200 border-t-primary-600" />
          </div>
        }
      />
    </div>
  );
}

export default TurtleEditor;
