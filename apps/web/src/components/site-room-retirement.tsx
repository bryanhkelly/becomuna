import { Notice, Panel, Stack } from '@becomuna/brentwood';
import type { SiteLearningSpace } from '@becomuna/brentwood/pages';
import { unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm } from './operation-form.js';

/** The rooms a site still uses, each with the action that retires it. */
export function SiteRoomRetirement({
  organizationId,
  rooms,
  refresh,
}: {
  organizationId: string;
  rooms: readonly SiteLearningSpace[];
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client } = useScopedSdk();
  const inUse = rooms.filter((room) => room.status !== 'retired');
  return (
    <Stack>
      <Notice tone="info">
        A retired room can&apos;t be booked again and can&apos;t be brought
        back. Past classes and records keep it. Move or cancel its upcoming
        bookings first.
      </Notice>
      {inUse.length ? null : <p>Every room at this site is retired.</p>}
      {inUse.map((room) => (
        <Panel key={room.id} title={room.name} description={room.kind}>
          <OperationForm
            compact
            fields={[]}
            submitLabel={`Retire ${room.name}`}
            submitTone="danger"
            successLabel="Room retired."
            refresh={refresh}
            onSubmit={async () =>
              unwrap(
                await client.POST(
                  '/api/v1/organizations/{organizationId}/spaces/{spaceId}/retirement',
                  {
                    headers: { 'x-becomuna-organization': organizationId },
                    params: { path: { organizationId, spaceId: room.id } },
                  },
                ),
              )
            }
          />
        </Panel>
      ))}
    </Stack>
  );
}
