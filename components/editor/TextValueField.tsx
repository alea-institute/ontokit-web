"use client";

import { useState, type FocusEventHandler, type KeyboardEventHandler, type Ref } from "react";

interface TextValueFieldProps {
  value: string;
  onValueChange: (value: string) => void;
  /** For text such as a label: one line, unless the text already has more. */
  oneLine?: boolean;
  id?: string;
  rows?: number;
  placeholder?: string;
  disabled?: boolean;
  className: string;
  onBlur?: FocusEventHandler<HTMLElement>;
  onKeyDown?: KeyboardEventHandler<HTMLElement>;
  "aria-label"?: string;
  "aria-describedby"?: string;
  ref?: Ref<HTMLTextAreaElement>;
}

/**
 * A field for text from the ontology. A one-line `<input>` drops line breaks from
 * the text it is given, and the next edit would save the text without them. A
 * field never changes its kind while in use, which would drop the focus.
 */
export function TextValueField({ value, onValueChange, oneLine = false, rows, className, ref, ...props }: TextValueFieldProps) {
  const [hasLines, setHasLines] = useState(false);
  if (!hasLines && /[\r\n]/.test(value)) setHasLines(true);

  // Each text reads in its own direction, so Arabic or Hebrew keeps its punctuation in place.
  const shared = { ...props, value, dir: "auto", className: `min-w-0 flex-1 ${className}` };
  if (oneLine && !hasLines) {
    return <input type="text" {...shared} onChange={(event) => onValueChange(event.target.value)} />;
  }

  // The browser turns every line break into "\n". Put back the kind this text uses.
  const usesCrlf = value.includes("\r\n") && !/(?:^|[^\r])\n/.test(value);
  return (
    <textarea
      {...shared}
      ref={ref}
      rows={rows ?? (value.length > 80 || value.includes("\n") ? 2 : 1)}
      onChange={(event) => onValueChange(usesCrlf ? event.target.value.replace(/\n/g, "\r\n") : event.target.value)}
      className={`field-sizing-content max-h-80 resize-y ${shared.className}`}
    />
  );
}
