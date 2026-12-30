import type { paths } from '@becomuna/sdk';
import { recordPath } from './record-routes.js';

export type MessageRecordRead =
  paths['/api/v1/me/message-records/{kind}/{recordId}']['get']['responses'][200]['content']['application/json'];
/** What a conversation is about, as this reader may open it now. */
export type MessageRecord = MessageRecordRead['about'];
export type MessageRecordRef = Pick<MessageRecord, 'kind' | 'id'>;

const kinds: readonly MessageRecord['kind'][] = [
  'assignment',
  'application',
  'invoice',
  'conference',
];
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Reads `about=assignment:<id>` from the Messages address. */
export function readMessageRecord(
  value: string | null,
): MessageRecordRef | undefined {
  const [kindText, id = '', ...rest] = (value ?? '').split(':');
  const kind = kinds.find((item) => item === kindText);
  return kind && uuid.test(id) && !rest.length ? { kind, id } : undefined;
}

/** The page where this reader opens the record. */
export function messageRecordPath(record: MessageRecord): string {
  switch (record.kind) {
    case 'assignment': {
      const classId = record.classId ?? '';
      if (record.side === 'family')
        return recordPath({
          kind: 'class',
          classId,
          view: {
            as: 'family-grades',
            ...(record.personId ? { learnerId: record.personId } : {}),
          },
        });
      return recordPath({
        kind: 'assignment',
        classId,
        assignmentId: record.id,
        ...(record.side === 'staff' ? { as: 'teaching' as const } : {}),
      });
    }
    case 'application':
      return record.side === 'staff'
        ? recordPath({ kind: 'application', applicationId: record.id })
        : recordPath({
            kind: 'own-application',
            deploymentId: record.deploymentId ?? '',
            personId: record.personId ?? '',
          });
    case 'invoice':
      return record.side === 'staff'
        ? recordPath({
            kind: 'invoice',
            organizationId: record.organizationId,
            invoiceId: record.id,
          })
        : recordPath({ kind: 'purchase', invoiceId: record.id });
    case 'conference':
      return recordPath({ kind: 'conference', conferenceId: record.id });
  }
}

/** A new message about the record. One person is chosen already; with several,
 * the reader chooses among them. Nobody to write to means no address. */
export function recordMessageHref(
  record: MessageRecordRef,
  people: readonly { personId: string }[],
  classId?: string | null,
): string | undefined {
  if (!people.length) return undefined;
  const params = new URLSearchParams();
  if (classId) params.set('classId', classId);
  if (people.length === 1) params.set('person', people[0]?.personId ?? '');
  else params.set('new', '1');
  return `/messages?${params.toString()}&about=${record.kind}:${encodeURIComponent(record.id)}`;
}
