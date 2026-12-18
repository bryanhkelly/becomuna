import { Panel, RecordList, RecordRow } from '@becomuna/brentwood';
import { formatDateTime } from '../../lib/format.js';
import type { PersonRecord } from '../../lib/person-record.js';

/** Lifecycle history drawn from the person's persisted records, newest first. */
export function PersonActivityTab({ record }: { record: PersonRecord }) {
  return (
    <Panel
      title="Activity"
      description="Changes to roles, relationships, staffing and enrollment, from the records themselves."
    >
      <RecordList
        label={`Activity for ${record.givenName} ${record.familyName}`}
        presentation="plain"
        ordered
        empty="No recorded activity you can see."
      >
        {record.activity.map((event) => (
          <RecordRow
            key={`${event.kind}:${event.recordId}:${event.occurredAt}`}
            title={event.summary}
            lead={formatDateTime(event.occurredAt)}
          />
        ))}
      </RecordList>
    </Panel>
  );
}
