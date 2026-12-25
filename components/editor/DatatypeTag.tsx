import { getLocalName } from "@/lib/utils";

interface DatatypeTagProps {
  /** Full datatype IRI, shown whole in the tooltip */
  datatype: string;
}

/** Names the datatype of a typed literal, such as `date` or `integer`. */
export function DatatypeTag({ datatype }: DatatypeTagProps) {
  return (
    <span
      className="shrink-0 rounded-sm bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300"
      title={datatype}
    >
      <span className="sr-only">Datatype: </span>
      {getLocalName(datatype) || datatype}
    </span>
  );
}
