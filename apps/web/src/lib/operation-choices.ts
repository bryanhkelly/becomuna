import { iterateCollection, type Page } from '@becomuna/sdk';

export interface OperationChoice {
  id: string;
  name: string;
}

/**
 * Every operation of the selected organization the person may work in. The
 * workspace itself narrows to the one already chosen, which would leave
 * nothing to switch to.
 */
export function selectableOperations(session: {
  workspace: { organizationId: string | null; operationIds: string[] };
  organizations?: { organizationId: string; operationIds?: string[] }[];
}): string[] {
  return (
    session.organizations?.find(
      (item) => item.organizationId === session.workspace.organizationId,
    )?.operationIds ?? session.workspace.operationIds
  );
}

/** Pages of 99: far above any organization seen, so it only stops a runaway. */
const MAX_PAGES = 50;

/**
 * The operations a person may switch to, by name. Only those the API accepts
 * as this session's workspace are offered; the directory can list more. Reads
 * page after page until every selectable operation has a name. `complete` is
 * false when some still have none, so the switcher can say so.
 */
export async function readOperationChoices(
  selectable: readonly string[],
  load: (cursor: string | null) => Promise<Page<OperationChoice>>,
): Promise<{ items: OperationChoice[]; complete: boolean }> {
  const wanted = new Set(selectable);
  const found = new Map<string, OperationChoice>();
  try {
    await iterateCollection(
      async (cursor) => {
        const page = await load(cursor);
        for (const { id, name } of page.items)
          if (wanted.has(id)) found.set(id, { id, name });
        return found.size === wanted.size
          ? { items: [], nextCursor: null }
          : page;
      },
      { maxPages: MAX_PAGES },
    );
  } catch {
    // What was read stays usable; `complete` says that it is not everything.
  }
  return { items: [...found.values()], complete: found.size === wanted.size };
}
