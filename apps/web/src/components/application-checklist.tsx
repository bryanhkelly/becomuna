import {
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import {
  checklistLabel,
  checklistStatus,
} from '../lib/application-checklist.js';
import { useApplicationChecklist } from '../lib/application-record-queries.js';
import { queryView } from '../lib/page-state.js';

/** What is left before the learner starts, read from the records themselves. */
export function ApplicationChecklist({
  applicationId,
}: {
  applicationId: string;
}) {
  const query = useApplicationChecklist(applicationId);
  // A withdrawn or refused application has nothing left to do.
  if (query.data && !query.data.items.length) return null;
  return (
    <Panel
      title="Steps to starting"
      description="What is done, what the family still has to do, and what is with the school."
    >
      <QueryState
        state={queryView(query, 'Loading the steps.')}
        onRetry={() => void query.refetch()}
      >
        <RecordList label="Steps to starting" presentation="plain">
          {(query.data?.items ?? []).map((line) => (
            <RecordRow
              key={line.item}
              title={checklistLabel(line)}
              status={
                <StatusBadge tone={checklistStatus[line.status].tone}>
                  {checklistStatus[line.status].label}
                </StatusBadge>
              }
            />
          ))}
        </RecordList>
      </QueryState>
    </Panel>
  );
}
