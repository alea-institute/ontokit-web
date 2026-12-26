import type { Ref } from "react";
import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SourceDraft } from "@/components/editor/OntologySourceEditor";
import { cn } from "@/lib/utils";

interface UnsavedSourceBarProps {
  ref?: Ref<HTMLDivElement>;
  draft?: SourceDraft;
  /** The draft holds nothing but entities added with "Add Entity". */
  onlyAdded: boolean;
  onSave: () => void;
}

/**
 * Says that the ontology's text has unsaved changes, and saves them. It stays
 * mounted while empty so that it can announce them, and take the focus that
 * its button gives up once they are saved.
 */
export function UnsavedSourceBar({ ref, draft, onlyAdded, onSave }: UnsavedSourceBarProps) {
  const unsaved = !!draft && draft.content !== draft.baseContent;
  return (
    <div
      ref={ref}
      role="status"
      tabIndex={-1}
      data-testid="unsaved-source-bar"
      className={cn(
        "shrink-0 outline-hidden",
        unsaved && "flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-900/10 dark:text-amber-200",
      )}
    >
      {unsaved && (
        <>
          <span>{onlyAdded ? "What you added is not saved yet." : "Your changes in Source are not saved yet."}</span>
          <Button size="sm" onClick={onSave} className="gap-1 max-md:min-h-11">
            <Save aria-hidden="true" className="h-4 w-4" />
            {onlyAdded ? "Save additions" : "Save Source changes"}
          </Button>
        </>
      )}
    </div>
  );
}
