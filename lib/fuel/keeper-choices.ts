export interface KeeperChoice {
  id: string;
  name: string;
}

/**
 * Splits a depot's current keepers into those still selectable (present in the
 * candidate list) and stale ones (terminated, suspended, anonymized). Stale
 * keepers are shown greyed out and dropped on save; their ids are never sent.
 * Pure: safe to import from client components.
 */
export function splitKeeperChoices(
  candidates: KeeperChoice[],
  keeperPersonIds: string[],
  keeperNames: string[]
): { checkedIds: string[]; stale: KeeperChoice[] } {
  const candidateIds = new Set(candidates.map((c) => c.id));
  const checkedIds: string[] = [];
  const stale: KeeperChoice[] = [];
  keeperPersonIds.forEach((id, i) => {
    if (candidateIds.has(id)) checkedIds.push(id);
    else stale.push({ id, name: keeperNames[i] || "(ไม่ทราบชื่อ)" });
  });
  return { checkedIds, stale };
}
