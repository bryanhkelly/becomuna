import {
  Button,
  Field,
  Panel,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { unwrap } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import {
  readableCode,
  stateTone,
  staffAssignmentPhase,
  type StatusTone,
  type PersonDetails,
  type PersonRecord,
} from '../../lib/person-record.js';
import { onlyScopeId } from '../../lib/organization-structure.js';
import { useOrganizationStructure } from '../../lib/use-organization-structure.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';
import { RecordLinks } from '../person-record-links.js';
import { PersonProfessionalRecords } from './person-professional-records.js';
import { PersonRoomSupervision } from './person-room-supervision.js';
import { recordField, ScopeSelector } from '../record-selectors.js';
import { recordPath } from '../../lib/record-routes.js';
import { classStaffingPath } from '../../lib/class-staffing.js';
import { localDateTimeInstant } from '../../lib/personal-calendar.js';

const staffRoles = [
  'teacher',
  'instructor',
  'facilitator',
  'tutor',
  'assistant',
  'grader',
] as const;
type StaffRole = (typeof staffRoles)[number];

const staffRoleOptions = staffRoles.map((value) => ({
  value,
  label: readableCode(value),
}));

function isoInstant(value: unknown) {
  const text = formText(value);
  return text ? localDateTimeInstant(text) : '';
}

function period(from: string | null, to: string | null) {
  const start = formatDate(from, { empty: 'Unscheduled' });
  return to ? `${start} to ${formatDate(to)}` : `From ${start}`;
}

function assignmentStatus(
  phase: ReturnType<typeof staffAssignmentPhase>,
  classState?: string,
): { label: string; tone: StatusTone } {
  if (phase === 'current' && classState)
    return { label: readableCode(classState), tone: stateTone(classState) };
  const statuses: Record<
    ReturnType<typeof staffAssignmentPhase>,
    { label: string; tone: StatusTone }
  > = {
    upcoming: { label: 'Upcoming', tone: 'info' },
    current: { label: 'Current', tone: 'success' },
    ended: { label: 'Ended', tone: 'neutral' },
    unknown: { label: 'Validity unavailable', tone: 'neutral' },
  };
  return statuses[phase];
}

/**
 * Teacher 360: the classes this person teaches, their schedules and rosters,
 * the program operations they are placed in, and the staffing commands.
 */
export function PersonTeachingTab({
  record,
  details,
  refresh,
}: {
  record: PersonRecord;
  details: PersonDetails | undefined;
  refresh: () => Promise<void>;
}) {
  const { client } = useScopedSdk();
  const { organizationId, personId } = record;
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const name = `${record.givenName} ${record.familyName}`;
  const structure = useOrganizationStructure(organizationId).data;
  const onlyOperation = onlyScopeId('operation', structure);
  return (
    <>
      <Panel
        title="Class assignments"
        description="Each row is a staff role assignment. It opens the class record, schedule and roster."
      >
        <RecordList
          label={`Class assignments for ${name}`}
          presentation="plain"
          empty="Not assigned to any class you can see."
        >
          {record.classStaff.map((item) => {
            const status = assignmentStatus(
              staffAssignmentPhase(item),
              item.classState,
            );
            return (
              <RecordRow
                key={item.assignmentId}
                title={item.classTitle}
                href={recordPath({ kind: 'class', classId: item.classId })}
                context={`${readableCode(item.role)} · ${item.deploymentName}`}
                detail={
                  <>
                    Class runs {period(item.classStartsAt, item.classEndsAt)} ·{' '}
                    {readableCode(item.deliveryMode)} · Assigned{' '}
                    {period(item.validFrom, item.validTo).toLowerCase()}
                  </>
                }
                status={
                  <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                }
              >
                <RecordLinks
                  label={`Work for ${item.classTitle}`}
                  links={[
                    {
                      href: recordPath({
                        kind: 'class',
                        classId: item.classId,
                      }),
                      label: 'Roster and schedule',
                    },
                    {
                      href: recordPath({
                        kind: 'class',
                        classId: item.classId,
                        view: { as: 'teaching' },
                      }),
                      label: 'Teaching workspace',
                    },
                    {
                      href: recordPath({
                        kind: 'deployment',
                        deploymentId: item.deploymentId,
                      }),
                      label: 'Site program',
                    },
                  ]}
                />
              </RecordRow>
            );
          })}
        </RecordList>
      </Panel>
      <Panel
        title="Program placements"
        description="A placement lets a person work here as staff. Class authority comes from the class assignment."
      >
        <RecordList
          label={`Program placements for ${name}`}
          presentation="plain"
          empty="No program placements you can see."
        >
          {record.operationStaff.map((item) => {
            const phase = staffAssignmentPhase(item);
            const status = assignmentStatus(phase);
            return (
              <RecordRow
                key={item.assignmentId}
                title={item.operationName}
                context={readableCode(item.role)}
                detail={`${formatDateTime(item.validFrom)}${item.validTo ? ` to ${formatDateTime(item.validTo)}` : ''}`}
                status={
                  <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                }
                actions={
                  record.canManage &&
                  (phase === 'current' || phase === 'upcoming') ? (
                    <OperationForm
                      compact
                      draftKey={`end:${item.assignmentId}`}
                      fields={[
                        {
                          name: 'validTo',
                          label: 'Ends at',
                          type: 'datetime-local',
                          required: true,
                        },
                      ]}
                      submitTone="danger"
                      submitLabel={`End placement in ${item.operationName}`}
                      successLabel="Placement ended."
                      refresh={[refresh]}
                      onSubmit={async (values) =>
                        unwrap(
                          await client.POST(
                            '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments/{assignmentId}/end',
                            {
                              headers,
                              params: {
                                path: {
                                  organizationId,
                                  operationId: item.operationId,
                                  assignmentId: item.assignmentId,
                                },
                              },
                              body: { validTo: isoInstant(values['validTo']) },
                            },
                          ),
                        )
                      }
                    />
                  ) : undefined
                }
              />
            );
          })}
        </RecordList>
      </Panel>
      {record.canManage ? (
        <div className="operations-grid">
          <Panel
            title={
              onlyOperation ? 'Place as staff' : 'Place in a program operation'
            }
            description={
              onlyOperation
                ? `Place ${name} before assigning a class.`
                : `Place ${name} before assigning a class in that operation.`
            }
          >
            <OperationForm
              draftKey={`place:${personId}`}
              fields={[
                ...(onlyOperation
                  ? []
                  : [
                      recordField(
                        {
                          name: 'operationId',
                          label: 'Program operation',
                          required: true,
                        },
                        organizationId,
                        'operation',
                      ),
                    ]),
                {
                  name: 'role',
                  label: 'Staff role',
                  type: 'select',
                  options: staffRoleOptions,
                  initialValue: 'teacher',
                  required: true,
                },
                {
                  name: 'validFrom',
                  label: 'Starts at',
                  type: 'datetime-local',
                  required: true,
                },
                { name: 'validTo', label: 'Ends at', type: 'datetime-local' },
              ]}
              submitLabel="Place staff"
              successLabel="Staff placed."
              refresh={[refresh]}
              onSubmit={async (values) => {
                const assignmentId = formText(values['idempotencyKey']);
                return unwrap(
                  await client.POST(
                    '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments',
                    {
                      headers: { ...headers, 'Idempotency-Key': assignmentId },
                      params: {
                        path: {
                          organizationId,
                          operationId:
                            onlyOperation || formText(values['operationId']),
                        },
                      },
                      body: {
                        assignmentId,
                        personId,
                        role: formText(values['role']) as StaffRole,
                        validFrom: isoInstant(values['validFrom']),
                        ...(formText(values['validTo'])
                          ? { validTo: isoInstant(values['validTo']) }
                          : {}),
                      },
                    },
                  ),
                );
              }}
            />
          </Panel>
          <Panel
            title="Assign to a class"
            description="Choose the class. Its staff form opens with this person selected."
          >
            <ClassStaffHandoff
              organizationId={organizationId}
              personId={personId}
            />
          </Panel>
        </div>
      ) : (
        <Panel title="Assign to a class">
          <ClassStaffHandoff
            organizationId={organizationId}
            personId={personId}
          />
        </Panel>
      )}
      {record.canManage ? (
        <PersonRoomSupervision
          record={record}
          recordsKey={[
            ...record.operationStaff.map((item) => item.assignmentId),
            ...(details?.qualifications ?? []).map(
              (item) => `${item.qualificationId}=${item.state}`,
            ),
          ].join()}
        />
      ) : null}
      {details && details.qualifications !== null ? (
        <PersonProfessionalRecords
          record={record}
          details={details}
          refresh={refresh}
        />
      ) : null}
    </>
  );
}

/** Class staffing is authorized on the class; open its form with the person chosen. */
function ClassStaffHandoff({
  organizationId,
  personId,
}: {
  organizationId: string;
  personId: string;
}) {
  const navigate = useNavigate();
  const id = useId();
  const [classId, setClassId] = useState('');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!classId) return;
        void navigate(classStaffingPath(classId, personId));
      }}
    >
      <Field label="Class">
        <ScopeSelector
          id={id}
          value={classId}
          onChange={setClassId}
          organizationId={organizationId}
          scopeKind="class"
          disabled={false}
          required
        />
      </Field>
      <Button type="submit" variant="outline" disabled={!classId}>
        Continue to class staffing
      </Button>
    </form>
  );
}
