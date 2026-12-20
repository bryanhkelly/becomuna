import { Notice, Panel, Stack, RecordFacts } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { Link } from 'react-router-dom';
import { OperationForm, formText } from './operation-form.js';
import { loadedRecordField } from './record-selectors.js';
import { unwrap } from '../lib/api.js';
import { type AssessmentLifecycle } from '../lib/assessment-authoring.js';
import {
  roleAssignmentOptions,
  scoringPath,
} from '../lib/assessment-governance.js';
import {
  localDateTimeInput,
  localDateTimeInstant,
} from '../lib/personal-calendar.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type Update = (
  next: (current: AssessmentLifecycle) => AssessmentLifecycle,
) => void;
export type RosterRow =
  paths['/api/v1/classes/{classId}/roster']['get']['responses'][200]['content']['application/json']['items'][number];
export type RoleRow =
  paths['/api/v1/organizations/{organizationId}/role-assignments']['get']['responses'][200]['content']['application/json']['items'][number];

const week = 7 * 24 * 60 * 60 * 1000;

/** Appoint scorers and grant learner access on an open administration. */
export function AssessmentAdministrationAccess({
  classId,
  lifecycle,
  update,
  roster,
  roles,
}: {
  classId: string;
  lifecycle: AssessmentLifecycle;
  update: Update;
  roster: readonly RosterRow[];
  roles: { rows: readonly RoleRow[]; error?: string | undefined };
}) {
  const { client, headers } = useScopedSdk();
  const administration = lifecycle.administration;
  if (administration?.state !== 'open') return null;
  const administrationId = administration.administrationId;
  const staff = roleAssignmentOptions(roles.rows);
  const learners = roster
    .filter((row) => row.state === 'active')
    .map((row) => ({
      value: row.id,
      label: `${row.givenName} ${row.familyName}`,
    }));
  const now = new Date();
  return (
    <>
      <Panel
        title="Scorers"
        description="Appoint a person, under one of their current role assignments for this Class, to score submitted responses. Each appointment has its own scoring assignment."
      >
        <Stack>
          {roles.error ? <Notice tone="attention">{roles.error}</Notice> : null}
          {lifecycle.scorers.length ? (
            <RecordFacts
              columns={1}
              items={lifecycle.scorers.map((item) => ({
                id: item.id,
                label: item.label,
                value: (
                  <Link to={scoringPath(item.id, classId)}>
                    Open scoring assignment
                  </Link>
                ),
              }))}
            />
          ) : null}
          <OperationForm
            draftKey={`assessment-scorer:${administrationId}`}
            submitLabel="Appoint scorer"
            successLabel="Scorer appointed."
            fields={[
              loadedRecordField(
                {
                  name: 'roleAssignmentId',
                  label: 'Scorer and responsibility',
                  required: true,
                },
                staff,
                'No active role assignments are available to you.',
              ),
              {
                name: 'validFrom',
                label: 'Scoring starts',
                type: 'datetime-local',
                required: true,
                initialValue: localDateTimeInput(now.toISOString()),
              },
              {
                name: 'validTo',
                label: 'Scoring ends (optional)',
                type: 'datetime-local',
              },
            ]}
            onSubmit={async (values) => {
              const choice = staff.find(
                (option) =>
                  option.value === formText(values['roleAssignmentId']),
              );
              if (!choice) throw new Error('Choose a scorer.');
              const validTo = formText(values['validTo']).trim();
              const receipt = unwrap(
                await client.POST(
                  '/api/v1/assessment-administrations/{administrationId}/scorers',
                  {
                    headers,
                    params: { path: { administrationId } },
                    body: {
                      scorerId: choice.personId,
                      roleAssignmentId: choice.value,
                      validFrom: localDateTimeInstant(values['validFrom']),
                      ...(validTo
                        ? { validTo: localDateTimeInstant(validTo) }
                        : {}),
                      idempotencyKey: values.idempotencyKey,
                    },
                  },
                ),
              );
              return { ...receipt, label: choice.label };
            }}
            nextActions={(receipt) => [
              {
                href: scoringPath(receipt.scoringAssignmentId, classId),
                label: 'Open scoring assignment',
              },
            ]}
            onSuccess={(receipt) =>
              update((state) => ({
                ...state,
                scorers: [
                  ...state.scorers,
                  { id: receipt.scoringAssignmentId, label: receipt.label },
                ],
              }))
            }
          />
        </Stack>
      </Panel>
      {administration.requiresAccessGrant ? (
        <Panel
          title="Learner access"
          description="Grant an active learner in this Class a time-bounded window to start the assessment."
        >
          <Stack>
            {lifecycle.grants.length ? (
              <RecordFacts
                columns={1}
                items={lifecycle.grants.map((item) => ({
                  id: item.id,
                  label: item.label,
                  value: 'Access granted',
                }))}
              />
            ) : null}
            <OperationForm
              draftKey={`assessment-access:${administrationId}`}
              submitLabel="Grant assessment access"
              successLabel="Assessment access granted."
              fields={[
                loadedRecordField(
                  { name: 'enrollmentId', label: 'Learner', required: true },
                  learners,
                  'No active learners are on the returned roster.',
                ),
                {
                  name: 'validFrom',
                  label: 'Access starts',
                  type: 'datetime-local',
                  required: true,
                  initialValue: localDateTimeInput(now.toISOString()),
                },
                {
                  name: 'validTo',
                  label: 'Access ends',
                  type: 'datetime-local',
                  required: true,
                  initialValue: localDateTimeInput(
                    new Date(now.getTime() + week).toISOString(),
                  ),
                },
              ]}
              onSubmit={async (values) => {
                const enrollmentId = formText(values['enrollmentId']);
                const receipt = unwrap(
                  await client.POST(
                    '/api/v1/assessment-administrations/{administrationId}/access-grants',
                    {
                      headers,
                      params: { path: { administrationId } },
                      body: {
                        enrollmentId,
                        validFrom: localDateTimeInstant(values['validFrom']),
                        validTo: localDateTimeInstant(values['validTo']),
                        idempotencyKey: values.idempotencyKey,
                      },
                    },
                  ),
                );
                const learner = learners.find(
                  (row) => row.value === enrollmentId,
                );
                return { ...receipt, label: learner?.label ?? 'Learner' };
              }}
              onSuccess={(receipt) =>
                update((state) => ({
                  ...state,
                  grants: [
                    ...state.grants,
                    { id: receipt.grantId, label: receipt.label },
                  ],
                }))
              }
            />
          </Stack>
        </Panel>
      ) : null}
    </>
  );
}
