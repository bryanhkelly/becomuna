import { Notice, Panel, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import {
  openDateFields,
  openDatesText,
  readOpenDates,
  type OpenDates,
} from '../lib/registration-dates.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm } from './operation-form.js';

/** When a program takes applications, for staff who enroll. */
export function ApplicationDates({
  deploymentId,
  dates,
  refresh,
}: {
  deploymentId: string;
  dates: OpenDates & { revision: number };
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  // The form starts over from what was saved, so the panel says it was.
  const [saved, setSaved] = useState(false);
  return (
    <Panel
      title="Application dates"
      description="Outside these dates nobody can start or send an application. Applications already sent go on, and you can still send one for somebody."
    >
      <Stack>
        {saved ? (
          <Notice tone="success" announcement="polite">
            Dates saved.
          </Notice>
        ) : null}
        <p>
          {openDatesText('Applications', dates) ?? 'No closing time is set.'}
        </p>
        <OperationForm
          compact
          draftKey={String(dates.revision)}
          fields={openDateFields(dates)}
          submitLabel="Save dates"
          successLabel="Saved."
          renderResult={() => null}
          refresh={[refresh]}
          onSuccess={() => setSaved(true)}
          onSubmit={async (values) => {
            setSaved(false);
            const read = readOpenDates(values, dates.timeZone);
            if ('error' in read) throw new Error(read.error);
            return unwrap(
              await client.PUT(
                '/api/v1/deployments/{deploymentId}/application-dates',
                {
                  headers,
                  params: { path: { deploymentId } },
                  body: { ...read, expectedRevision: dates.revision },
                },
              ),
            );
          }}
        />
      </Stack>
    </Panel>
  );
}
