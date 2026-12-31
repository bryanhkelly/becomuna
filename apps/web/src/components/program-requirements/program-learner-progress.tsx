import {
  EmptyState,
  Field,
  Pagination,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  Select,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { queryView } from '../../lib/page-state.js';
import {
  progressDetail,
  progressLabels,
  progressOrder,
  progressTones,
  type ProgressStatus,
} from '../../lib/program-pathway.js';
import { useProgramProgress } from '../../lib/program-pathway-queries.js';
import { recordPath } from '../../lib/record-routes.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';

/** Everyone in an offered program and whether they are on track. */
export function ProgramLearnerProgress({
  deploymentId,
}: {
  deploymentId: string;
}) {
  const { session } = useScopedSdk();
  const [status, setStatus] = useState<ProgressStatus>();
  // The cursor of each page opened so far; the first page has none.
  const [cursors, setCursors] = useState<readonly (string | undefined)[]>([
    undefined,
  ]);
  const query = useProgramProgress(deploymentId, status, cursors.at(-1));
  const page = query.data;
  const organizationId = session?.workspace.organizationId ?? '';
  const everyone = page
    ? progressOrder.reduce((sum, item) => sum + page.counts[item], 0)
    : 0;
  return (
    <Panel
      title="Learner progress"
      description="Past due means a due date or the last day of their class has passed. Behind their plan means a day they planned has passed and they have not started. Stalled means nothing under way, nothing planned and nothing finished for 30 days."
    >
      <QueryState
        state={queryView(query, 'Loading learner progress.')}
        onRetry={() => void query.refetch()}
      >
        {page ? (
          <Stack>
            <Field label="Show">
              <Select
                value={status ?? ''}
                onChange={(event) => {
                  const next = progressOrder.find(
                    (item) => item === event.target.value,
                  );
                  setStatus(next);
                  setCursors([undefined]);
                }}
              >
                <option value="">{`Everyone (${everyone})`}</option>
                {progressOrder
                  .filter((item) => page.counts[item] || item === status)
                  .map((item) => (
                    <option key={item} value={item}>
                      {`${progressLabels[item]} (${page.counts[item]})`}
                    </option>
                  ))}
              </Select>
            </Field>
            <RecordList
              label="Learners"
              presentation="plain"
              empty={
                <EmptyState
                  title="No learners here"
                  description="Learners appear once they enroll in this program."
                />
              }
            >
              {page.items.map((item) => (
                <RecordRow
                  key={item.enrollmentId}
                  title={
                    `${item.givenName} ${item.familyName}`.trim() || 'Learner'
                  }
                  {...(organizationId
                    ? {
                        href: recordPath({
                          kind: 'program-enrollment',
                          organizationId,
                          personId: item.personId,
                          enrollmentId: item.enrollmentId,
                        }),
                      }
                    : {})}
                  detail={progressDetail(item)}
                  status={
                    <StatusBadge tone={progressTones[item.status]}>
                      {progressLabels[item.status]}
                    </StatusBadge>
                  }
                />
              ))}
            </RecordList>
            {cursors.length > 1 || page.nextCursor ? (
              <Pagination
                mode="cursor"
                label="Learner pages"
                hasPrevious={cursors.length > 1}
                hasNext={page.nextCursor !== null}
                onPrevious={() => setCursors(cursors.slice(0, -1))}
                onNext={() => {
                  if (page.nextCursor)
                    setCursors([...cursors, page.nextCursor]);
                }}
              />
            ) : null}
          </Stack>
        ) : null}
      </QueryState>
    </Panel>
  );
}
