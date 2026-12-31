import { withTimeThere } from '../../lib/calendar-span.js';
import { dayRange, today } from '../../lib/calendar-time.js';
import {
  Notice,
  Panel,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { unwrap } from '../../lib/api.js';
import { requestErrorMessage } from '../../lib/api-error.js';
import { formatDateTime } from '../../lib/format.js';
import {
  readableCode,
  stateTone,
  type PersonDetails,
  type PersonRecord,
} from '../../lib/person-record.js';
import { useSdkQuery } from '../../lib/query.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { recordPath } from '../../lib/record-routes.js';

const sourceLabels: Record<string, string> = {
  teaching: 'Teaching',
  learning: 'Class',
  supervision: 'Supervision duty',
  conference: 'Conference',
};

const windowDays = 14;

/**
 * Upcoming teaching, classes, supervision and conferences for one person in
 * this organization, with the current teaching load beside it.
 */
export function PersonScheduleTab({
  record,
  details,
}: {
  record: PersonRecord;
  details: PersonDetails | undefined;
}) {
  const { client, scopeKey } = useScopedSdk();
  const { organizationId, personId } = record;
  // The window is fixed when the tab opens, so the query key stays stable.
  const [range] = useState(() => {
    const { startsAt, endsAt } = dayRange(today(), windowDays);
    return { start: startsAt, end: endsAt };
  });
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const schedule = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:person:${personId}:schedule:${range.start}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}/schedule',
          {
            signal,
            headers,
            params: {
              path: { organizationId, personId },
              query: range,
            },
          },
        ),
      ),
  );
  const name = `${record.givenName} ${record.familyName}`;
  const load = details?.teachingLoad ?? [];
  return (
    <>
      <Panel
        title="Next two weeks"
        description="Teaching, classes, supervision duty and conferences in this organization."
      >
        {schedule.error ? (
          <Notice tone="danger">
            {requestErrorMessage(
              schedule.error,
              'The schedule could not be loaded.',
            )}
          </Notice>
        ) : (
          <RecordList
            label={`Schedule for ${name}`}
            presentation="plain"
            ordered
            empty={
              schedule.loading
                ? 'Loading the schedule.'
                : 'Nothing scheduled in the next two weeks.'
            }
          >
            {(schedule.data?.items ?? []).map((item) => (
              <RecordRow
                key={`${item.sourceKind}:${item.eventId}`}
                title={item.title}
                lead={formatDateTime(item.startsAt)}
                context={withTimeThere(
                  sourceLabels[item.sourceKind] ?? item.sourceKind,
                  item.startsAt,
                  item.endsAt,
                  item.timezone,
                )}
                {...(item.classId
                  ? {
                      href: recordPath({
                        kind: 'class',
                        classId: item.classId,
                      }),
                    }
                  : {})}
                status={
                  item.state === 'scheduled' ? undefined : (
                    <StatusBadge tone={stateTone(item.state)}>
                      {readableCode(item.state)}
                    </StatusBadge>
                  )
                }
              />
            ))}
          </RecordList>
        )}
      </Panel>
      {load.length ? (
        <Panel
          title="Teaching load"
          description="Current class assignments, active learners and sessions in the next seven days."
        >
          <RecordList label={`Teaching load for ${name}`} presentation="plain">
            {load.map((item) => (
              <RecordRow
                key={item.classId}
                title={item.title}
                href={recordPath({ kind: 'class', classId: item.classId })}
                context={readableCode(item.role)}
                detail={`${item.activeLearners} active ${item.activeLearners === 1 ? 'learner' : 'learners'} · ${item.sessionsNextWeek} ${item.sessionsNextWeek === 1 ? 'session' : 'sessions'} in the next 7 days`}
              />
            ))}
          </RecordList>
        </Panel>
      ) : null}
    </>
  );
}
