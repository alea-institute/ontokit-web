/**
 * How many classes the open ontology has. Shows nothing at zero: the count is
 * also zero while the list loads and after it fails, and the list itself says when it is empty.
 */
export function ClassCount({ total, className }: { total: number; className?: string }) {
  if (total === 0) return null;
  return <span className={className}>{total} {total === 1 ? "class" : "classes"}</span>;
}
