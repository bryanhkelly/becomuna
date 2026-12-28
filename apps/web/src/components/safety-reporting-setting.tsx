import { Link, Notice, Panel, QueryState, Stack } from '@becomuna/brentwood';
import { Link as RouterLink } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { safetyReportingNotice } from '../lib/safety-reporting.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { ReviewedSwitch, type SwitchReview } from './reviewed-switch.js';

/** Turns safety reporting on or off for each of the organization's programs. */
export function SafetyReportingSetting({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const programs = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:safety-reporting`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/safety-reporting',
          { headers, signal, params: { path: { organizationId } } },
        ),
      ),
  );
  const save = async (operationId: string, body: SwitchReview) =>
    unwrap(
      await client.PUT(
        '/api/v1/organizations/{organizationId}/safety-reporting/{operationId}',
        { headers, params: { path: { organizationId, operationId } }, body },
      ),
    );
  const items = programs.data?.items;
  return (
    <Panel
      title="Safety reporting"
      description="Lets people in a program report a concern about a learner to its safeguarding team."
    >
      <QueryState
        loading={
          programs.loading && !items ? 'Loading safety reporting.' : undefined
        }
        error={
          programs.error && !items
            ? 'The safety reporting setting could not be read.'
            : undefined
        }
        onRetry={() => void programs.refetch()}
      >
        <Stack>
          {items?.length === 0 ? (
            <Notice tone="info">There are no active programs yet.</Notice>
          ) : null}
          {items?.map((program) => {
            const notice = safetyReportingNotice(program, formatDate);
            return (
              <Stack key={program.operationId}>
                <Notice tone={notice.tone}>
                  <strong>{program.operationName}</strong>. {notice.text}
                </Notice>
                {program.teamSize < 2 ? (
                  <p>
                    Give people the Safeguarding team role from their record in{' '}
                    <Link asChild>
                      <RouterLink to="/people">People</RouterLink>
                    </Link>
                    .
                  </p>
                ) : null}
                {program.enabled || program.teamSize >= 2 ? (
                  <ReviewedSwitch
                    name="safety reporting"
                    on={program.enabled}
                    save={(review) => save(program.operationId, review)}
                    refresh={programs.refetch}
                  />
                ) : null}
              </Stack>
            );
          })}
        </Stack>
      </QueryState>
    </Panel>
  );
}
