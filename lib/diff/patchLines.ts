export type PatchLineKind = "added" | "removed" | "hunk" | "plain";

export interface PatchLine {
  text: string;
  kind: PatchLineKind;
}

const HUNK_HEADER = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

/**
 * Classify each line of a unified diff.
 *
 * A removed line whose text starts with `--` reads `---`, just like a file
 * header, so the prefix alone cannot tell them apart. The hunk header can: it
 * counts the lines that follow, and inside those the first character decides.
 */
export function classifyPatch(patch: string): PatchLine[] {
  let oldLeft = 0;
  let newLeft = 0;

  return patch.split("\n").map((text) => {
    // Hunk lines open with a space, `+`, `-` or `\`, so `@@` always starts a hunk.
    const hunk = text.match(HUNK_HEADER);
    if (hunk) {
      oldLeft = Number(hunk[1] ?? 1);
      newLeft = Number(hunk[2] ?? 1);
      return { text, kind: "hunk" };
    }
    if (text.startsWith("@@")) return { text, kind: "hunk" };

    const inHunk = oldLeft > 0 || newLeft > 0;
    if (!inHunk && /^(?:---|\+\+\+) /.test(text)) return { text, kind: "plain" };
    if (text.startsWith("+")) {
      newLeft--;
      return { text, kind: "added" };
    }
    if (text.startsWith("-")) {
      oldLeft--;
      return { text, kind: "removed" };
    }
    if (!text.startsWith("\\")) {
      oldLeft--;
      newLeft--;
    }
    return { text, kind: "plain" };
  });
}
