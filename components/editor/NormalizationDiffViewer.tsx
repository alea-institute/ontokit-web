"use client";

import { useCallback, useRef } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { DiffEditor, type Monaco } from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogOverlay, DialogPortal, useDialogReturnFocus } from "@/components/ui/dialog";
import { registerTurtleLanguage } from "@/lib/editor/languages/turtle";

interface NormalizationDiffViewerProps {
  originalContent: string;
  normalizedContent: string;
  onClose: () => void;
}

export function NormalizationDiffViewer({
  originalContent,
  normalizedContent,
  onClose,
}: NormalizationDiffViewerProps) {
  const editorRef = useRef<editor.IStandaloneDiffEditor | null>(null);
  const isMountedRef = useRef(true);

  // Register turtle language and define custom theme before Monaco mounts
  const handleBeforeMount = useCallback((monaco: Monaco) => {
    registerTurtleLanguage(monaco);

    // Define a custom theme with visible diff colors
    monaco.editor.defineTheme("diff-dark", {
      base: "vs-dark",
      inherit: true,
      rules: [],
      colors: {
        // Diff background colors for inserted/removed lines
        "diffEditor.insertedTextBackground": "#2ea04326",
        "diffEditor.removedTextBackground": "#f8514926",
        // Line highlighting for changed lines
        "diffEditor.insertedLineBackground": "#23863620",
        "diffEditor.removedLineBackground": "#da363320",
        // Border colors for inline changes
        "diffEditor.insertedTextBorder": "#2ea04350",
        "diffEditor.removedTextBorder": "#f8514950",
        // Gutter indicators
        "diffEditorGutter.insertedLineBackground": "#2ea04340",
        "diffEditorGutter.removedLineBackground": "#f8514940",
        // Overview ruler (scrollbar indicators)
        "diffEditorOverview.insertedForeground": "#2ea043",
        "diffEditorOverview.removedForeground": "#f85149",
      },
    });
  }, []);

  // Store editor reference for cleanup
  const handleEditorDidMount = useCallback(
    (editor: editor.IStandaloneDiffEditor) => {
      if (isMountedRef.current) {
        editorRef.current = editor;
      }
    },
    []
  );

  // Handle close with proper cleanup
  const handleClose = useCallback(() => {
    isMountedRef.current = false;
    // Dispose editor before closing to prevent "TextModel got disposed" error
    if (editorRef.current) {
      editorRef.current.dispose();
      editorRef.current = null;
    }
    onClose();
  }, [onClose]);

  const returnFocus = useDialogReturnFocus();

  // Radix Dialog moves focus inside on open, traps Tab while open, and returns
  // focus to the opener on close. The parent mounts this only while open.
  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(open) => {
        if (!open) handleClose();
      }}
    >
      <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        aria-modal="true"
        onOpenAutoFocus={returnFocus.remember}
        onCloseAutoFocus={returnFocus.onCloseAutoFocus}
        // The preview never closed on an outside click; keep it that way.
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          // Escape inside the diff editor belongs to Monaco (find widget,
          // selections); only Escape elsewhere in the dialog closes it.
          if (event.target instanceof Element && event.target.closest(".monaco-editor")) {
            event.preventDefault();
          }
        }}
        className="fixed left-1/2 top-1/2 z-50 flex h-[90vh] w-[95vw] max-w-7xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg bg-white shadow-xl dark:bg-slate-800"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-700">
          <div>
            <DialogPrimitive.Title className="text-lg font-semibold text-slate-900 dark:text-white">
              Normalization Preview
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="text-sm text-slate-500 dark:text-slate-400">
              Review the changes that will be made to your ontology file
            </DialogPrimitive.Description>
          </div>
          <Button variant="ghost" size="sm" onClick={handleClose} aria-label="Close preview">
            <X className="h-5 w-5" aria-hidden="true" />
          </Button>
        </div>

        {/* Labels */}
        <div className="flex border-b border-slate-200 dark:border-slate-700">
          <div className="flex-1 bg-red-50 px-4 py-2 text-center text-sm font-medium text-red-700 dark:bg-red-900/20 dark:text-red-400">
            Original
          </div>
          <div className="flex-1 bg-green-50 px-4 py-2 text-center text-sm font-medium text-green-700 dark:bg-green-900/20 dark:text-green-400">
            Normalized
          </div>
        </div>

        {/* Diff Editor */}
        <div className="flex-1">
          <DiffEditor
            original={originalContent}
            modified={normalizedContent}
            language="turtle"
            theme="diff-dark"
            beforeMount={handleBeforeMount}
            onMount={handleEditorDidMount}
            options={{
              readOnly: true,
              renderSideBySide: true,
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              fontSize: 13,
              lineNumbers: "on",
              wordWrap: "on",
              diffWordWrap: "on",
              renderIndicators: true,
              renderMarginRevertIcon: false,
              scrollbar: {
                vertical: "visible",
                horizontal: "visible",
              },
            }}
          />
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 border-t border-slate-200 px-4 py-3 dark:border-slate-700">
          <p className="flex-1 text-sm text-slate-500 dark:text-slate-400">
            Click &quot;Run Normalization&quot; in settings to apply these changes
          </p>
          <Button variant="outline" onClick={handleClose}>
            Close
          </Button>
        </div>
      </DialogPrimitive.Content>
      </DialogPortal>
    </DialogPrimitive.Root>
  );
}
