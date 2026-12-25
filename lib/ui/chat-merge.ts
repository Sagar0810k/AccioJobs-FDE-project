export type MergeableChatMessage = {
  id: string;
  sender: string;
  body: string;
  created_at: string;
  clientId?: string;
  client_id?: string | null;
  pending?: boolean;
  failed?: boolean;
};

function isLocalMessage(m: MergeableChatMessage): boolean {
  return m.id.startsWith("local_");
}

function compareMessages(a: MergeableChatMessage, b: MergeableChatMessage): number {
  const na = Number(a.id);
  const nb = Number(b.id);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return a.created_at.localeCompare(b.created_at);
}

function messageClientId(m: MergeableChatMessage): string | null {
  return m.client_id ?? m.clientId ?? null;
}

/**
 * Merges incremental server messages into the current list without losing local
 * pending/failed messages. A local message is removed once the server confirms a
 * message with the same client_id (or id).
 */
export function mergeServerMessages<T extends MergeableChatMessage>(prev: T[], incoming: T[]): T[] {
  const confirmed = new Map<string, T>();
  for (const m of prev) {
    if (!isLocalMessage(m)) confirmed.set(m.id, m);
  }
  for (const m of incoming) {
    if (!isLocalMessage(m)) confirmed.set(m.id, m);
  }

  const incomingClientIds = new Set<string>();
  for (const m of incoming) {
    const cid = messageClientId(m);
    if (cid) incomingClientIds.add(cid);
  }

  const local = prev.filter((m) => {
    if (!isLocalMessage(m)) return false;
    const cid = messageClientId(m);
    return !(cid && incomingClientIds.has(cid));
  });

  const confirmedList = [...confirmed.values()].sort(compareMessages);
  return [...confirmedList, ...local];
}
