import {
  Panel,
  QueryState,
  RecordFacts,
  RelatedNavigation,
  Stack,
  Typography,
} from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { isDefiniteRefusal } from '../lib/api-error.js';
import { queryView } from '../lib/page-state.js';
import {
  relatedGroups,
  relatedPlaces,
  useRelatedRecords,
  type ConnectedKind,
  type RelatedGroup,
} from '../lib/record-connections.js';
import type { RecordLink } from '../lib/record-routes.js';
import { useSession } from '../lib/session.js';

/**
 * The records this one is connected to, or null when there is nothing the
 * person may open.
 */
export function useRelatedList(
  kind: ConnectedKind,
  recordId: string,
): ReactNode {
  const { session } = useSession();
  const related = useRelatedRecords(kind, recordId);
  if (!session?.workspace.organizationId) return null;
  const places = relatedPlaces(kind, recordId, session);
  // Someone who opens the page another way, such as a member, has no list.
  const refused = isDefiniteRefusal(related.error);
  const groups = relatedGroups(kind, related.data?.items ?? [], session);
  if ((related.data || refused) && !groups.length && !places.length)
    return null;
  return (
    <Stack>
      {refused ? null : (
        <QueryState
          state={queryView(related, 'Finding related records.')}
          onRetry={() => void related.refetch()}
        >
          {groups.length ? <RelatedFacts groups={groups} /> : null}
        </QueryState>
      )}
      <Places places={places} />
    </Stack>
  );
}

/** The same list in a panel of its own, for a record page's side rail. */
export function RelatedRecords({
  kind,
  recordId,
}: {
  kind: ConnectedKind;
  recordId: string;
}) {
  const list = useRelatedList(kind, recordId);
  return list ? <Panel title="Related records">{list}</Panel> : null;
}

function RelatedFacts({ groups }: { groups: readonly RelatedGroup[] }) {
  return (
    <RecordFacts
      items={groups.map((group) => ({
        id: group.kind,
        label: group.label,
        value: (
          <Stack gap="compact">
            {group.links.map((link) => (
              <Link key={link.href} to={link.href}>
                {link.label}
              </Link>
            ))}
            {group.more ? (
              <Typography tone="muted">and {group.more} more</Typography>
            ) : null}
          </Stack>
        ),
      }))}
    />
  );
}

function Places({ places }: { places: readonly RecordLink[] }) {
  if (!places.length) return null;
  return (
    <RelatedNavigation label="More about this record" surface="plain">
      {places.map((place) => (
        <Link key={place.href} to={place.href}>
          {place.label}
        </Link>
      ))}
    </RelatedNavigation>
  );
}
