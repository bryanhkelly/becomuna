import { Panel, RecordList, RecordRow, StatusBadge } from '@becomuna/brentwood';
import { useAcademicTranscripts } from '../../lib/academic-record-queries.js';
import { formatDateTime } from '../../lib/format.js';
import {
  representedRecords,
  returnedSupersededTranscripts,
} from '../../lib/learner-records.js';
import { AcademicTranscriptRecord } from '../academic-transcript-record.js';
import { CollectionState } from '../collection-state.js';

/** The canonical, learner-filtered staff read; no institution-wide list or
 * self/guardian enrollment endpoint is used by this view. */
export function LearnerAcademicTranscripts({
  operationId,
  learnerId,
  name,
}: {
  operationId: string;
  learnerId: string;
  name: string;
}) {
  const query = useAcademicTranscripts(operationId, 99, learnerId);
  const records = representedRecords(query.data?.items ?? [], learnerId);
  const superseded = returnedSupersededTranscripts(records);
  return (
    <Panel
      title="Issued academic transcripts"
      description="Official transcript history for this learner in the selected operation."
    >
      <CollectionState
        query={query}
        itemCount={records.length}
        loadingLabel="Loading issued transcripts."
        emptyLabel="No transcript has been returned for this learner."
        incompleteLabel="Transcript history is incomplete. Additional records may exist."
      >
        <RecordList
          label={`Official transcripts for ${name}`}
          presentation="plain"
        >
          {records.map((item) => (
            <RecordRow
              key={item.id}
              title={`Student number ${item.snapshot.student_number}`}
              detail={
                item.issuedAt ? formatDateTime(item.issuedAt) : 'Not issued'
              }
              status={
                <StatusBadge
                  tone={
                    item.issuedAt && !superseded.has(item.id)
                      ? 'success'
                      : 'neutral'
                  }
                >
                  {!item.issuedAt
                    ? 'Not issued'
                    : superseded.has(item.id)
                      ? 'Superseded'
                      : 'Issued'}
                </StatusBadge>
              }
            >
              <details>
                <summary>View server-issued snapshot</summary>
                <AcademicTranscriptRecord
                  transcript={item}
                  superseded={superseded.has(item.id)}
                />
              </details>
            </RecordRow>
          ))}
        </RecordList>
      </CollectionState>
    </Panel>
  );
}
