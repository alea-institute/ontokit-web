"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Plus, ChevronDown, ChevronRight } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  type EntityType,
  type IriSuffixPattern,
  labelToLocalName,
  uuidToBase62,
} from "@/lib/ontology/iriGeneration";
import { TrustExplainerPanel, type TrustGate } from "@/components/editor/TrustExplainer";

// ── Types ────────────────────────────────────────────────────────────

export interface NewEntityInfo {
  iri: string;
  label: string;
  entityType: EntityType;
  parentIri?: string;
}

interface AddEntityDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (entity: NewEntityInfo) => void;
  /**
   * Why no new entity can take this IRI, or null. A reason keeps the dialog
   * open: a second block under a used IRI would merge the two entities.
   */
  checkIri?: (iri: string) => string | null;
  iriPattern: IriSuffixPattern;
  nextNumeric?: number;
  /** `nextNumeric` written as the ontology writes its names, such as `GO_0000043`. */
  nextNumericName?: string;
  ontologyNamespace: string;
  parentIri?: string;
  /** Human-readable label for the parent entity (shown in dialog description) */
  parentLabel?: string;
  /**
   * Trust-ladder state for entity minting (R8, AE2). When `locked`, the form
   * stays visible but Create is disabled and the explainer says how trust is
   * earned — the action is explained, never hidden. Omit it entirely on
   * surfaces where the ladder does not apply.
   */
  trustGate?: TrustGate;
}

// ── Constants ────────────────────────────────────────────────────────

const ENTITY_TYPE_OPTIONS: { value: EntityType; label: string }[] = [
  { value: "class", label: "Class" },
  { value: "objectProperty", label: "Object Property" },
  { value: "dataProperty", label: "Data Property" },
  { value: "annotationProperty", label: "Annotation Property" },
  { value: "individual", label: "Individual" },
];

// ── Component ────────────────────────────────────────────────────────

export function AddEntityDialog({
  open,
  onOpenChange,
  onConfirm,
  checkIri,
  iriPattern,
  nextNumeric,
  nextNumericName = String(nextNumeric ?? 1),
  ontologyNamespace,
  parentIri,
  parentLabel,
  trustGate,
}: AddEntityDialogProps) {
  const mintingLocked = trustGate?.locked === true;
  const [label, setLabel] = useState("");
  const [entityType, setEntityType] = useState<EntityType>("class");
  const [iri, setIri] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  // A refusal is about one IRI, so it shows only while that IRI stands.
  const [refusal, setRefusal] = useState<{ iri: string; reason: string } | null>(null);
  const iriError = refusal?.iri === iri.trim() ? refusal.reason : null;
  const inputRef = useRef<HTMLInputElement>(null);
  const [iriManuallyEdited, setIriManuallyEdited] = useState(false);
  // Subclass creation locks the type to Class, including when the parent
  // arrives after the dialog opened; derive it rather than syncing state.
  const effectiveEntityType: EntityType = parentIri ? "class" : entityType;

  // UUID local name, generated once per dialog session. Only the namespace
  // half of a UUID IRI follows the ontologyNamespace prop.
  const uuidLocalNameRef = useRef("");
  // Tracks the previous `open` value so the form resets only on the
  // closed -> open transition, never when derived props (namespace, IRI
  // pattern, next numeric id, parent) arrive or change while it is open.
  const wasOpenRef = useRef(false);

  // Generate IRI based on current state
  const generateIri = useCallback(
    (currentLabel: string) => {
      switch (iriPattern) {
        case "named":
          if (currentLabel.trim()) {
            // A label with no Latin letters or digits falls back to this
            // session's UUID local name rather than the bare namespace.
            return ontologyNamespace + (labelToLocalName(currentLabel) || uuidLocalNameRef.current);
          }
          return ontologyNamespace + "...";
        case "numeric":
          return ontologyNamespace + nextNumericName;
        case "uuid":
        default:
          return ontologyNamespace + uuidLocalNameRef.current;
      }
    },
    [iriPattern, nextNumericName, ontologyNamespace],
  );

  // Reset the form only when the dialog opens. The page derives the
  // namespace and IRI pattern asynchronously (after indexing the source), so
  // those props can change while the user is already typing; resetting on
  // them would wipe the user's input.
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setLabel("");
      setEntityType("class");
      setShowAdvanced(false);
      setRefusal(null);
      setIriManuallyEdited(false);
      // Fresh UUID local name for this dialog session
      uuidLocalNameRef.current = uuidToBase62();
      setTimeout(() => inputRef.current?.focus(), 50);
    }
    wasOpenRef.current = open;
  }, [open]);

  // Keep an untouched IRI derived from the label, namespace, pattern and
  // next numeric id. An IRI the user edited by hand is never overwritten.
  useEffect(() => {
    if (!open || iriManuallyEdited) return;
    setIri(generateIri(label));
  }, [label, open, generateIri, iriManuallyEdited]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // Belt and braces: the button is disabled, but Enter-to-submit must honour
    // the same gate or the keyboard path becomes the bypass.
    if (mintingLocked) return;
    const trimmedLabel = label.trim();
    const trimmedIri = iri.trim();
    if (!trimmedLabel || !trimmedIri) return;
    const problem = checkIri?.(trimmedIri) ?? null;
    if (problem) {
      setRefusal({ iri: trimmedIri, reason: problem });
      setShowAdvanced(true);
      return;
    }

    onConfirm({
      iri: trimmedIri,
      label: trimmedLabel,
      entityType: effectiveEntityType,
      parentIri,
    });
    onOpenChange(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const parentDisplayName = parentLabel || (parentIri
    ? parentIri.includes("#")
      ? parentIri.split("#").pop()
      : parentIri.split("/").pop()
    : null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-5 w-5" />
              Add Entity
            </DialogTitle>
            <DialogDescription asChild>
              <p>
                {parentIri ? (
                  <>
                    Create a new subclass of{" "}
                    <span className="inline-flex items-center rounded-full bg-primary-100 px-2 py-0.5 text-xs font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
                      {parentDisplayName}
                    </span>
                  </>
                ) : (
                  "Create a new entity in this ontology"
                )}
              </p>
            </DialogDescription>
          </DialogHeader>

          {/* Trust gate (R8, AE2) — the explanation comes before the form it
              disables, so the reason is read before the dead controls. */}
          {mintingLocked && trustGate && (
            <TrustExplainerPanel gate={trustGate} className="mt-4" />
          )}

          <div className="my-4 space-y-4">
            {/* Label input */}
            <div>
              <label
                htmlFor="entity-label"
                className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
              >
                Label
              </label>
              <input
                ref={inputRef}
                id="entity-label"
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="e.g., Privileged Altar"
                disabled={mintingLocked}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm placeholder:text-slate-400 focus:border-primary-500 focus:outline-hidden focus:ring-1 focus:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100 dark:placeholder:text-slate-500"
                autoComplete="off"
              />
            </div>

            {/* Entity type select */}
            <div>
              <label
                htmlFor="entity-type"
                className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
              >
                Type
              </label>
              <select
                id="entity-type"
                value={effectiveEntityType}
                onChange={(e) => setEntityType(e.target.value as EntityType)}
                disabled={!!parentIri || mintingLocked}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-primary-500 focus:outline-hidden focus:ring-1 focus:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
              >
                {ENTITY_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {parentIri && (
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Type is locked to Class when creating a subclass.
                </p>
              )}
            </div>

            {/* Advanced: IRI */}
            <div>
              <button
                type="button"
                onClick={() => setShowAdvanced(!showAdvanced)}
                className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
              >
                {showAdvanced ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
                Advanced
              </button>
              {showAdvanced && (
                <div className="mt-2">
                  <label
                    htmlFor="entity-iri"
                    className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
                  >
                    IRI
                  </label>
                  <input
                    id="entity-iri"
                    type="text"
                    value={iri}
                    onChange={(e) => {
                      setIriManuallyEdited(true);
                      setIri(e.target.value);
                    }}
                    disabled={mintingLocked}
                    aria-invalid={iriError !== null}
                    aria-describedby={iriError ? "entity-iri-error" : undefined}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs placeholder:text-slate-400 focus:border-primary-500 focus:outline-hidden focus:ring-1 focus:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                  {iriError && (
                    <p id="entity-iri-error" role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {iriError}
                    </p>
                  )}
                  {/* Each hint says where a generated IRI comes from, so none fits one typed by hand. */}
                  {!iriManuallyEdited && (
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {iriPattern === "uuid" && "Auto-generated UUID-based IRI"}
                      {iriPattern === "numeric" && `Sequential numeric IRI (next: ${nextNumericName})`}
                      {iriPattern === "named" && "Derived from label"}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!label.trim() || mintingLocked}>
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
