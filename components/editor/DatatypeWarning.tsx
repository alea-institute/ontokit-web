import { datatypeProblem } from "@/lib/ontology/datatypes";

interface DatatypeWarningProps {
  id?: string;
  value: string;
  datatype?: string;
}

/** Says so when a typed value does not fit its datatype. It warns only: the text saves as typed. */
export function DatatypeWarning({ id, value, datatype }: DatatypeWarningProps) {
  const problem = datatypeProblem(value, datatype);
  if (!datatype) return null;
  // The region stays while the value fits, so a screen reader hears a warning when one appears.
  return (
    <p id={id} role="status" className="mt-1 text-xs text-amber-700 empty:mt-0 dark:text-amber-400">
      {problem}
    </p>
  );
}
