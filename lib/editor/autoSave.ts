import type { ClassUpdatePayload, OWLClassDetail } from "@/lib/api/client";

export type SaveOrigin = "auto" | "manual";

export const AUTO_SAVE_TEACHING_TOAST = {
  title: "Auto-save is on",
  description:
    "Your changes were saved when you navigated away. You can show a manual Save button in User Settings.",
} as const;

/** What a class form was built on, for a save that must check whether the class changed since. */
export interface ClassFormBase {
  /** When the form's class was requested, on the `performance.now()` clock. */
  loadedAt: number;
  /** The author's changes, applied to the class as it is now. */
  rebase: (detail: OWLClassDetail) => ClassUpdatePayload;
}

export type UpdateClassHandler = (classIri: string, data: ClassUpdatePayload, base?: ClassFormBase) => Promise<void>;
