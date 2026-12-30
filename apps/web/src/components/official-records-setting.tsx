import { Notice, Panel, QueryState, Stack } from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from '../lib/api.js';

import { formatDate } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { officialRecordPrograms } from '../lib/official-record-programs.js';
import { ReviewedSwitch } from './reviewed-switch.js';

/**
 * Which of the organization's schools keep official academic records. Other
 * programs keep a learning history without them, so they are not offered it.
 */
export function OfficialRecordsSetting({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const programs = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:official-records`,
    async (signal) => {
      const path = { organizationId };
      const [records, operations] = await Promise.all([
        client.GET('/api/v1/organizations/{organizationId}/official-records', {
          headers,
          signal,
          params: { path },
        }),
        iterateCollection(
          async (cursor) =>
            unwrap(
              await client.GET(
                '/api/v1/organizations/{organizationId}/operations',
                {
                  headers,
                  signal,
                  params: {
                    path,
                    query: { limit: 99, ...(cursor ? { cursor } : {}) },
                  },
                },
              ),
            ),
          { maxPages: 10, signal },
        ),
      ]);
      return officialRecordPrograms(unwrap(records).items, operations.items);
    },
  );
  const items = programs.data;
  return (
    <Panel
      title="Official records"
      description="Lets a program keep official grades and credits, set graduation requirements, and issue transcripts and diplomas. Turning it on also lets registrars read and issue these records."
    >
      <QueryState
        state={queryView(programs, 'Loading official records.')}
        onRetry={() => void programs.refetch()}
      >
        <Stack>
          {items?.length === 0 ? (
            <Notice tone="info">
              Only a program of the type School keeps official records. You have
              none.
            </Notice>
          ) : null}
          {items?.map((program) => (
            <Stack key={program.operationId}>
              <Notice tone={program.enabled ? 'success' : 'info'}>
                <strong>{program.operationName}</strong>.{' '}
                {program.enabled
                  ? `On${
                      program.reviewerName && program.reviewedOn
                        ? `, reviewed by ${program.reviewerName} on ${formatDate(program.reviewedOn)}`
                        : ''
                    }.`
                  : 'Off. Have someone who knows your record-keeping rules review this first.'}
                {program.inUse ? ' Records exist, so this stays on.' : ''}
              </Notice>
              {program.enabled && program.inUse ? null : (
                <ReviewedSwitch
                  name="official records"
                  on={program.enabled}
                  save={async (body) =>
                    unwrap(
                      await client.PUT(
                        '/api/v1/organizations/{organizationId}/official-records/{operationId}',
                        {
                          headers,
                          params: {
                            path: {
                              organizationId,
                              operationId: program.operationId,
                            },
                          },
                          body,
                        },
                      ),
                    )
                  }
                  refresh={programs.refetch}
                />
              )}
            </Stack>
          ))}
        </Stack>
      </QueryState>
    </Panel>
  );
}
