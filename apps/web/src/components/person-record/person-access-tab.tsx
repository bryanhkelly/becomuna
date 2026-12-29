import {
  Notice,
  Panel,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { unwrap } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import {
  automaticRoleScope,
  onlyScopeId,
} from '../../lib/organization-structure.js';
import { useOrganizationStructure } from '../../lib/use-organization-structure.js';
import {
  readableCode,
  stateTone,
  type PersonDetails,
  type PersonRecord,
  type PersonRole,
} from '../../lib/person-record.js';
import {
  localDateTimeInput,
  localDateTimeInstant,
} from '../../lib/personal-calendar.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import {
  OperationForm,
  formText,
  type OperationValues,
} from '../operation-form.js';
import { ScopeRecordLink } from '../person-record-links.js';
import { PersonNotificationEmail } from './person-notification-email.js';
import { recordField, scopeField } from '../record-selectors.js';

const assignableRoles = [
  'teacher',
  'registrar',
  'room_facilitator',
  'site_leader',
  'learner',
  'guardian',
  'partner_administrator',
  'organization_administrator',
  'credential_author',
  'credential_approver',
  'credential_issuer',
  'credential_revoker',
  'safeguarding_team',
  'health_staff',
  'support_coordinator',
  'finance',
] as const;
type AssignableRole = (typeof assignableRoles)[number];

const scopeKinds = [
  { value: 'organization', label: 'Whole organization' },
  { value: 'operation', label: 'Program operation' },
  { value: 'site', label: 'Site' },
  { value: 'network', label: 'Network' },
  { value: 'class', label: 'Class' },
] as const;
type ScopeKind = (typeof scopeKinds)[number]['value'];

const scopeKindLabel: Record<string, string> = {
  organization: 'Organization',
  operation: 'Program operation',
  site: 'Site',
  network: 'Network',
  class: 'Class',
};

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

function profileFields(initial: {
  displayName: string;
  localIdentifier: string;
  birthDate: string;
}) {
  return [
    {
      name: 'displayName',
      label: 'Display name',
      required: true,
      initialValue: initial.displayName,
    },
    {
      name: 'localIdentifier',
      label: 'Local identifier',
      initialValue: initial.localIdentifier,
    },
    {
      name: 'birthDate',
      label: 'Birth date',
      description: 'Year, month and day, for example 2010-04-23.',
      initialValue: initial.birthDate,
      validate: (value: unknown) =>
        formText(value) && !isoDate.test(formText(value))
          ? 'Enter the date as YYYY-MM-DD.'
          : undefined,
    },
  ] as const;
}

function profileBody(personId: string, values: OperationValues) {
  const localIdentifier = formText(values['localIdentifier']);
  const birthDate = formText(values['birthDate']);
  return {
    personId,
    displayName: formText(values['displayName']),
    ...(localIdentifier ? { localIdentifier } : {}),
    ...(birthDate ? { birthDate } : {}),
  };
}

function rolePeriod(role: PersonRole) {
  if (role.state === 'pending') return 'Waiting for the person to accept';
  if (role.state === 'revoked')
    return `Revoked ${formatDate(role.revokedAt, { empty: '' })}`;
  const from = formatDate(role.validFrom, { empty: 'Not started' });
  return role.validTo
    ? `${from} to ${formatDate(role.validTo)}`
    : `Since ${from}`;
}

/** Roles, where each applies, and the person's account access. */
export function PersonAccessTab({
  record,
  details,
  scopeNames,
  refresh,
}: {
  record: PersonRecord;
  details: PersonDetails | undefined;
  scopeNames: ReadonlyMap<string, string>;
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
  // One site and one operation: every role has only one place to apply.
  const simple = assignableRoles.every((role) =>
    automaticRoleScope(role, structure),
  );
  return (
    <>
      <Panel
        title="Roles"
        description="One person can hold several roles. Each role applies only where it is assigned."
      >
        <RecordList
          label={`Roles for ${name}`}
          presentation="plain"
          empty="No roles are visible to you for this person."
        >
          {record.roles.map((role) => {
            const kind =
              scopeKindLabel[role.scopeKind] ?? readableCode(role.scopeKind);
            const scopeName = scopeNames.get(role.scopeId);
            return (
              <RecordRow
                key={role.assignmentId}
                title={readableCode(role.roleCode)}
                detail={
                  <>
                    <ScopeRecordLink
                      organizationId={organizationId}
                      scopeKind={role.scopeKind}
                      scopeId={role.scopeId}
                    >
                      {scopeName ? `${kind}: ${scopeName}` : kind}
                    </ScopeRecordLink>
                    {' · '}
                    {rolePeriod(role)}
                  </>
                }
                status={
                  <StatusBadge tone={stateTone(role.state)}>
                    {readableCode(role.state)}
                  </StatusBadge>
                }
                actions={
                  record.canManage &&
                  (role.state === 'active' || role.state === 'pending') ? (
                    <OperationForm
                      compact
                      draftKey={role.assignmentId}
                      fields={[]}
                      submitTone="danger"
                      submitLabel={`Revoke ${readableCode(role.roleCode).toLowerCase()} role`}
                      successLabel="Role revoked."
                      refresh={[refresh]}
                      onSubmit={async () =>
                        unwrap(
                          await client.POST(
                            '/api/v1/role-assignments/{assignmentId}/revocation',
                            {
                              headers,
                              params: {
                                path: { assignmentId: role.assignmentId },
                              },
                            },
                          ),
                        )
                      }
                    />
                  ) : undefined
                }
              >
                {record.canManage && role.state === 'active' ? (
                  <RoleEndForm
                    organizationId={organizationId}
                    role={role}
                    headers={headers}
                    refresh={refresh}
                  />
                ) : null}
              </RecordRow>
            );
          })}
        </RecordList>
      </Panel>
      {record.operationProfiles.length || record.canManage ? (
        <Panel
          title="Program profiles"
          description="How this person is identified in each program operation. Corrections keep the same profile and are recorded in the audit history."
        >
          <RecordList
            label={`Program profiles for ${name}`}
            presentation="plain"
            empty="This person has no program profile yet."
          >
            {record.operationProfiles.map((item) => (
              <RecordRow
                key={item.profileId}
                title={item.displayName}
                context={item.operationName}
                detail={[
                  item.localIdentifier
                    ? `Local ID ${item.localIdentifier}`
                    : '',
                  item.birthDate ? `Born ${formatDate(item.birthDate)}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              >
                {record.canManage ? (
                  <OperationForm
                    compact
                    fields={profileFields({
                      displayName: item.displayName,
                      localIdentifier: item.localIdentifier ?? '',
                      birthDate: item.birthDate ?? '',
                    })}
                    draftKey={`profile:${item.profileId}`}
                    submitLabel="Save profile"
                    successLabel="Profile updated."
                    refresh={[refresh]}
                    onSubmit={async (values) =>
                      unwrap(
                        await client.PUT(
                          '/api/v1/organizations/{organizationId}/operations/{operationId}/profiles/{profileId}',
                          {
                            headers: {
                              ...headers,
                              'Idempotency-Key': item.profileId,
                            },
                            params: {
                              path: {
                                organizationId,
                                operationId: item.operationId,
                                profileId: item.profileId,
                              },
                            },
                            body: profileBody(personId, values),
                          },
                        ),
                      )
                    }
                  />
                ) : null}
              </RecordRow>
            ))}
          </RecordList>
          {record.canManage ? (
            <OperationForm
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
                ...profileFields({
                  displayName: name,
                  localIdentifier: '',
                  birthDate: '',
                }),
              ]}
              draftKey={`add-profile:${personId}`}
              submitLabel="Add program profile"
              successLabel="Program profile added."
              refresh={[refresh]}
              onSubmit={async (values) => {
                const profileId = formText(values['idempotencyKey']);
                return unwrap(
                  await client.PUT(
                    '/api/v1/organizations/{organizationId}/operations/{operationId}/profiles/{profileId}',
                    {
                      headers: { ...headers, 'Idempotency-Key': profileId },
                      params: {
                        path: {
                          organizationId,
                          operationId:
                            onlyOperation || formText(values['operationId']),
                          profileId,
                        },
                      },
                      body: profileBody(personId, values),
                    },
                  ),
                );
              }}
            />
          ) : null}
        </Panel>
      ) : null}
      {record.canManage ? (
        <Panel
          title="Assign another role"
          description={`The role is added to ${name}'s existing record. No new person is created.`}
        >
          <OperationForm
            fields={[
              {
                name: 'roleCode',
                label: 'Role',
                type: 'select',
                options: assignableRoles.map((value) => ({
                  value,
                  label: readableCode(value),
                })),
                required: true,
              },
              ...(simple
                ? []
                : [
                    {
                      name: 'scopeKind',
                      label: 'Applies to',
                      type: 'select' as const,
                      options: [...scopeKinds],
                      initialValue: 'organization',
                      required: true,
                    },
                    scopeField(
                      {
                        name: 'scopeId',
                        label: 'Assigned organization, site or class',
                        initialValue: organizationId,
                        required: true,
                      },
                      organizationId,
                      'scopeKind',
                    ),
                  ]),
            ]}
            draftKey={`assign-role:${personId}`}
            submitLabel="Assign role"
            successLabel="Role assigned."
            refresh={[refresh]}
            onSubmit={async (values) => {
              const assignmentId = formText(values['idempotencyKey']);
              const roleCode = formText(values['roleCode']) as AssignableRole;
              const place = automaticRoleScope(roleCode, structure) ?? {
                scopeKind: formText(values['scopeKind']) as ScopeKind,
                scopeId: formText(values['scopeId']),
              };
              return unwrap(
                await client.POST(
                  '/api/v1/organizations/{organizationId}/role-assignments',
                  {
                    headers: { ...headers, 'Idempotency-Key': assignmentId },
                    params: { path: { organizationId } },
                    body: {
                      assignmentId,
                      personId,
                      roleCode,
                      ...place,
                    },
                  },
                ),
              );
            }}
          />
        </Panel>
      ) : null}
      {record.canManage ? (
        <Panel
          title="Account access"
          description="Account access is separate from roles. Disabling access keeps every role and record."
        >
          {record.account ? (
            <>
              <p>
                Account status:{' '}
                <StatusBadge tone={stateTone(record.account.status)}>
                  {readableCode(record.account.status)}
                </StatusBadge>
                {record.account.disabledAt
                  ? ` since ${formatDate(record.account.disabledAt)}`
                  : null}
              </p>
              {record.account.status === 'disabled' ? (
                <OperationForm
                  compact
                  draftKey={`enable:${personId}`}
                  fields={[]}
                  submitLabel="Enable organization access"
                  successLabel="Access enabled."
                  refresh={[refresh]}
                  onSubmit={async () =>
                    unwrap(
                      await client.POST(
                        '/api/v1/organizations/{organizationId}/accounts/{personId}/enable',
                        {
                          headers,
                          params: { path: { organizationId, personId } },
                        },
                      ),
                    )
                  }
                />
              ) : (
                <OperationForm
                  compact
                  draftKey={`disable:${personId}`}
                  fields={[]}
                  submitTone="danger"
                  submitLabel="Disable organization access"
                  successLabel="Access disabled."
                  refresh={[refresh]}
                  onSubmit={async () =>
                    unwrap(
                      await client.POST(
                        '/api/v1/organizations/{organizationId}/accounts/{personId}/disable',
                        {
                          headers,
                          params: { path: { organizationId, personId } },
                        },
                      ),
                    )
                  }
                />
              )}
            </>
          ) : (
            <Notice tone="info">
              This person has no sign-in account. They are invited by email from
              People and access.
            </Notice>
          )}
        </Panel>
      ) : null}
      {record.canManage ? (
        <PersonNotificationEmail
          organizationId={organizationId}
          personId={personId}
        />
      ) : null}
      {details?.communication ? (
        <PersonCommunication
          name={name}
          communication={details.communication}
        />
      ) : null}
      {details?.canOffboard ? (
        <Panel
          title="Offboarding"
          description={`Ends ${name}'s class staffing and program placements now and revokes every role in this organization. The person record, history and account remain. Supervision duty, room coverage and future staffing must be reassigned first.`}
        >
          <OperationForm
            fields={[
              {
                name: 'reason',
                label: 'Reason',
                type: 'textarea',
                required: true,
                validate: (value: unknown) =>
                  formText(value).trim().length > 500
                    ? 'Use 500 characters or fewer.'
                    : undefined,
              },
            ]}
            draftKey={`offboard:${personId}`}
            submitTone="danger"
            submitLabel={`Offboard ${name}`}
            successLabel="Offboarding recorded."
            refresh={[refresh]}
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/organizations/{organizationId}/people/{personId}/offboarding',
                  {
                    headers,
                    params: { path: { organizationId, personId } },
                    body: { reason: formText(values['reason']).trim() },
                  },
                ),
              )
            }
            renderResult={(result) =>
              `${result.revokedRoles} ${result.revokedRoles === 1 ? 'role' : 'roles'} revoked, ${result.endedClassStaffing} class ${result.endedClassStaffing === 1 ? 'assignment' : 'assignments'} and ${result.endedPlacements} program ${result.endedPlacements === 1 ? 'placement' : 'placements'} ended.`
            }
          />
        </Panel>
      ) : null}
    </>
  );
}

/** Set, change or clear when one active role ends. */
function RoleEndForm({
  organizationId,
  role,
  headers,
  refresh,
}: {
  organizationId: string;
  role: PersonRole;
  headers: Record<string, string>;
  refresh: () => Promise<void>;
}) {
  const { client } = useScopedSdk();
  const label = readableCode(role.roleCode).toLowerCase();
  return (
    <OperationForm
      compact
      fields={[
        {
          name: 'validTo',
          label: `End ${label} role on (local time)`,
          description: 'Leave empty to keep the role without an end date.',
          type: 'datetime-local',
          initialValue: role.validTo ? localDateTimeInput(role.validTo) : '',
        },
      ]}
      draftKey={`role-end:${role.assignmentId}`}
      submitLabel="Save end date"
      successLabel="Role end date saved."
      refresh={[refresh]}
      onSubmit={async (values) => {
        const text = formText(values['validTo']);
        return unwrap(
          await client.PUT(
            '/api/v1/organizations/{organizationId}/role-assignments/{assignmentId}/end',
            {
              headers,
              params: {
                path: { organizationId, assignmentId: role.assignmentId },
              },
              body: { validTo: text ? localDateTimeInstant(text) : null },
            },
          ),
        );
      }}
    />
  );
}

const channelLabels: Record<string, string> = {
  email: 'Email',
  sms: 'Text message',
  push: 'Push notification',
  in_app: 'In the app',
};

/** The person's own notification choices. Only they can change them. */
function PersonCommunication({
  name,
  communication,
}: {
  name: string;
  communication: NonNullable<PersonDetails['communication']>;
}) {
  const quiet = communication.quietHours;
  return (
    <Panel
      title="Communication preferences"
      description={`${name} sets these in their own settings. They are shown here so staff can see how messages reach them.`}
    >
      <p>
        {quiet
          ? `Quiet hours ${quiet.startsAt} to ${quiet.endsAt} (${quiet.timeZone}). Email other than security and emergency notices waits until they end.`
          : 'No quiet hours set.'}
      </p>
      <RecordList
        label={`Communication preferences for ${name}`}
        presentation="plain"
        empty="No choices recorded. Default delivery applies."
      >
        {communication.preferences.map((item) => (
          <RecordRow
            key={`${item.channel}:${item.purpose}`}
            title={readableCode(item.purpose)}
            context={channelLabels[item.channel] ?? readableCode(item.channel)}
            status={
              <StatusBadge
                tone={item.state === 'opted_out' ? 'neutral' : 'success'}
              >
                {readableCode(item.state)}
              </StatusBadge>
            }
          />
        ))}
      </RecordList>
    </Panel>
  );
}
