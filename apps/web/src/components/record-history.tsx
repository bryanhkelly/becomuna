import { QueryState, StatusTimeline } from '@becomuna/brentwood';
import { viewerTimeZone } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import {
  historyTitle,
  useRecordHistory,
  type ConnectedKind,
} from '../lib/record-connections.js';

/** What happened to a record, who did it and when. Mount it when it is opened. */
export function RecordHistory({
  kind,
  recordId,
  own = false,
}: {
  kind: ConnectedKind;
  recordId: string;
  /** The person's own application, or their child's. */
  own?: boolean;
}) {
  const history = useRecordHistory(kind, recordId, own);
  return (
    <QueryState
      state={queryView(history, 'Loading the history.')}
      onRetry={() => void history.refetch()}
    >
      <StatusTimeline
        label="What happened"
        emptyMessage="Nothing is recorded yet."
        timeZone={viewerTimeZone()}
        entries={(history.data?.items ?? []).map((step) => ({
          id: step.key,
          title: historyTitle(step),
          occurredAt: step.occurredAt,
          ...(step.actorName ? { description: `By ${step.actorName}` } : {}),
        }))}
      />
    </QueryState>
  );
}

/** The History tab of a record page. Its history is read once it is open. */
export function historyTab(
  kind: ConnectedKind,
  recordId: string,
  selected: string,
) {
  return {
    id: 'history',
    label: 'History',
    content:
      selected === 'history' ? (
        <RecordHistory kind={kind} recordId={recordId} />
      ) : null,
  };
}
