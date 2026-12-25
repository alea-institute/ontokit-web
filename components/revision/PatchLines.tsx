import { classifyPatch, type PatchLineKind } from "@/lib/diff/patchLines";
import { cn } from "@/lib/utils";

const KIND_CLASSES: Record<PatchLineKind, string> = {
  added: "bg-green-50 text-green-800 dark:bg-green-900/20 dark:text-green-300",
  removed: "bg-red-50 text-red-800 dark:bg-red-900/20 dark:text-red-300",
  hunk: "bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300",
  plain: "text-slate-700 dark:text-slate-300",
};

/** The lines of a unified diff, tinted by whether each was added or removed. */
export function PatchLines({ patch }: { patch: string }) {
  // Every line is as wide as the longest one, so its tint holds while the diff scrolls sideways.
  return (
    <div className="w-max min-w-full">
      {classifyPatch(patch).map(({ text, kind }, idx) => (
        <div key={idx} className={cn("px-4 py-0.5 font-mono whitespace-pre", KIND_CLASSES[kind])}>
          {text || " "}
        </div>
      ))}
    </div>
  );
}
