import {
  Notice,
  Panel,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { unwrap } from '../../lib/api.js';
import { requestErrorMessage } from '../../lib/api-error.js';
import { formatDate } from '../../lib/format.js';
import type { PersonRecord } from '../../lib/person-record.js';
import { localDateTimeInstant } from '../../lib/personal-calendar.js';
import { useSdkQuery } from '../../lib/query.js';
import {
  roomSupervisionEndsSoon,
  roomSupervisionStatus,
  type RoomSupervisionPlacement,
} from '../../lib/room-supervision.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';

/**
 * Whether this person may supervise rooms in each program they are placed in.
 * A manager approves them on a verified clearance and can withdraw it.
 */
export function PersonRoomSupervision({
  record,
  /** Changes when a professional record does, so the choices stay current. */
  recordsKey,
}: {
  record: PersonRecord;
  recordsKey: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const { organizationId, personId } = record;
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const placements = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:person:${personId}:room-supervision:${recordsKey}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}/room-supervision',
          { headers, signal, params: { path: { organizationId, personId } } },
        ),
      ),
  );
  const path = (item: RoomSupervisionPlacement) => ({
    organizationId,
    operationId: item.operationId,
    assignmentId: item.assignmentId,
  });
  const refresh = [placements.refetch];
  return (
    <Panel
      title="Room supervision"
      description="Only people you approve here can be put in charge of a room, check learners in and release them to the adult collecting them."
    >
      {placements.error ? (
        <Notice tone="danger">
          {requestErrorMessage(
            placements.error,
            'Room supervision could not be loaded.',
          )}
        </Notice>
      ) : (
        <RecordList
          label={`Room supervision for ${record.givenName} ${record.familyName}`}
          presentation="plain"
          empty={
            placements.loading
              ? 'Loading room supervision.'
              : 'Place them in a program first. You can then approve them to supervise its rooms.'
          }
        >
          {(placements.data?.items ?? []).map((item) => {
            const status = roomSupervisionStatus(item, formatDate);
            const renew = roomSupervisionEndsSoon(item);
            return (
              <RecordRow
                key={item.assignmentId}
                title={item.operationName}
                detail={status.detail}
                status={
                  <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                }
              >
                {(!item.approved || renew) && !item.blocker ? (
                  <OperationForm
                    compact
                    draftKey={`approve-room:${item.assignmentId}`}
                    fields={[
                      {
                        name: 'qualificationId',
                        label: 'Clearance',
                        type: 'select',
                        required: true,
                        initialValue: item.clearances[0]?.qualificationId ?? '',
                        options: item.clearances.map((clearance) => ({
                          value: clearance.qualificationId,
                          label: clearance.validTo
                            ? `${clearance.title}, valid to ${formatDate(clearance.validTo)}`
                            : clearance.title,
                        })),
                      },
                      {
                        name: 'validTo',
                        label: 'Approved until',
                        description:
                          'Ends sooner if the clearance expires or is revoked.',
                        type: 'datetime-local',
                        required: true,
                      },
                    ]}
                    submitLabel={`${renew ? 'Renew' : 'Approve'} for ${item.operationName}`}
                    successLabel={
                      renew
                        ? 'Approval renewed.'
                        : 'Approved to supervise rooms.'
                    }
                    refresh={refresh}
                    onSubmit={async (values) =>
                      unwrap(
                        await client.PUT(
                          '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments/{assignmentId}/room-supervision',
                          {
                            headers,
                            params: { path: path(item) },
                            body: {
                              qualificationId: formText(
                                values['qualificationId'],
                              ),
                              validTo: localDateTimeInstant(
                                formText(values['validTo']),
                              ),
                              idempotencyKey: formText(
                                values['idempotencyKey'],
                              ),
                            },
                          },
                        ),
                      )
                    }
                  />
                ) : null}
                {item.approved ? (
                  <OperationForm
                    compact
                    draftKey={`withdraw-room:${item.assignmentId}`}
                    fields={[
                      {
                        name: 'reason',
                        label: 'Reason to withdraw',
                        required: true,
                      },
                    ]}
                    submitTone="danger"
                    submitLabel={`Withdraw for ${item.operationName}`}
                    successLabel="Approval withdrawn."
                    renderResult={(result: { onDuty: boolean }) =>
                      result.onDuty ? (
                        <Notice tone="attention">
                          They are supervising a room now. Assign a backup to
                          take over from them.
                        </Notice>
                      ) : null
                    }
                    refresh={refresh}
                    onSubmit={async (values) =>
                      unwrap(
                        await client.POST(
                          '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments/{assignmentId}/room-supervision/withdrawal',
                          {
                            headers,
                            params: { path: path(item) },
                            body: { reason: formText(values['reason']).trim() },
                          },
                        ),
                      )
                    }
                  />
                ) : null}
              </RecordRow>
            );
          })}
        </RecordList>
      )}
    </Panel>
  );
}
