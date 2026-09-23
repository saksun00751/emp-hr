/** Field-level changes between two audit snapshots. Pure. */
export interface AuditChange {
  field: string;
  before: unknown;
  after: unknown;
}

const IGNORED = new Set(["created_at", "created_by", "updated_at", "updated_by"]);

export function diffAuditData(
  oldData: Record<string, unknown> | null,
  newData: Record<string, unknown> | null
): AuditChange[] {
  const keys = new Set([...Object.keys(oldData ?? {}), ...Object.keys(newData ?? {})]);

  return [...keys]
    .filter((key) => !IGNORED.has(key))
    .sort()
    .flatMap((field) => {
      const before = oldData?.[field] ?? null;
      const after = newData?.[field] ?? null;
      return JSON.stringify(before) === JSON.stringify(after) ? [] : [{ field, before, after }];
    });
}
