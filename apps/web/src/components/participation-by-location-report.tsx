import { Button, Notice, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { locationCounts } from '../lib/participation-by-location.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { RecordList } from './school-operations.js';

/** People at each location for one calendar year. Numbers only, never names. */
export function ParticipationByLocationReport() {
  const { client, session, scopeKey, headers } = useScopedSdk();
  const thisYear = new Date().getUTCFullYear();
  const [year, setYear] = useState(thisYear);
  const organizationId = session?.workspace.organizationId;
  const query = useSdkQuery(
    `${scopeKey}:participation-by-location:${year}`,
    async (signal) => {
      if (!organizationId) throw new Error('Select an organization workspace.');
      return unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/reporting/participation-by-location',
          {
            headers,
            signal,
            params: {
              path: { organizationId },
              query: { start: `${year}-01-01`, end: `${year + 1}-01-01` },
            },
          },
        ),
      );
    },
  );
  return (
    <Stack>
      <div className="action-row">
        <Button variant="outline" onClick={() => setYear(year - 1)}>
          {year - 1}
        </Button>
        <strong>{year}</strong>
        <Button
          variant="outline"
          disabled={year >= thisYear}
          onClick={() => setYear(year + 1)}
        >
          {year + 1}
        </Button>
      </div>
      <Notice tone="info">
        The same person can be in both “joined through this location” and
        “members taking part anywhere”, so do not add the two together.
      </Notice>
      <RecordList
        query={query}
        items={query.data?.items}
        empty="No locations yet."
      >
        {(item) => (
          <div key={item.siteId ?? 'unrecorded'}>
            <h3>{item.siteName ?? 'Location not recorded'}</h3>
            <p>{locationCounts(item)}</p>
          </div>
        )}
      </RecordList>
    </Stack>
  );
}
