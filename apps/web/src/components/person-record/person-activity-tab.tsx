import { Panel, RecordList, RecordRow } from '@becomuna/brentwood';
import { formatDateTime } from '../../lib/format.js';
import {
  personTimeline,
  type PersonDetails,
  type PersonRecord,
} from '../../lib/person-record.js';

/**
 * Lifecycle history drawn from the person's persisted records and, for people
 * who manage this person, the audited changes and who made them. Newest first.
 */
export function PersonActivityTab({
  record,
  details,
}: {
  record: PersonRecord;
  details: PersonDetails | undefined;
}) {
  const audited = Array.isArray(details?.audit);
  return (
    <Panel
      title="Activity"
      description={
        audited
          ? 'Changes to roles, relationships, staffing and enrollment, with the audited changes and who made them.'
          : 'Changes to roles, relationships, staffing and enrollment, from the records themselves.'
      }
    >
      <RecordList
        label={`Activity for ${record.givenName} ${record.familyName}`}
        presentation="plain"
        ordered
        empty="No recorded activity you can see."
      >
        {personTimeline(record.activity, details?.audit).map((event) => (
          <RecordRow
            key={event.key}
            title={event.summary}
            lead={formatDateTime(event.occurredAt)}
            {...(event.audited ? { context: 'Audit' } : {})}
          />
        ))}
      </RecordList>
    </Panel>
  );
}
