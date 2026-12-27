import { Notice, Panel } from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo } from 'react';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';

type GuardianScope = NonNullable<
  paths['/api/v1/organizations/{organizationId}/guardian-authorities']['post']['requestBody']
>['content']['application/json']['scope'];

type GuardianScopeKey = keyof GuardianScope;

type DirectoryPerson = {
  personId: string;
  givenName: string;
  familyName: string;
};

/** Plain-language labels for every guardian authority scope the API accepts. */
const scopeLabels: readonly { key: GuardianScopeKey; label: string }[] = [
  { key: 'enrollment', label: 'Enrollment' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'learning', label: 'Learning progress' },
  { key: 'instruction', label: 'Instruction and coursework' },
  { key: 'gradebook', label: 'Grades' },
  { key: 'academic_records', label: 'Report cards and academic records' },
  { key: 'credentials', label: 'Credentials' },
  { key: 'conference', label: 'Conferences' },
  { key: 'support', label: 'Learning support' },
  { key: 'health', label: 'Health' },
  { key: 'purchase', label: 'Purchases' },
  { key: 'custody', label: 'Custody' },
];

function personOptions(people: readonly DirectoryPerson[]) {
  return people
    .map((person) => ({
      value: person.personId,
      label: `${person.givenName} ${person.familyName}`.trim() || 'No name',
    }))
    .sort((left, right) => left.label.localeCompare(right.label));
}

/**
 * Staff command that establishes guardian authority over a learner in the
 * organization. The draft's idempotency key is the authority id, so a retry of
 * an unchanged draft replays the same command instead of creating a second
 * authority.
 */
export function GuardianAuthorityGrant({
  organizationId,
  guardianId = '',
  dependentId = '',
  onGranted,
}: {
  organizationId: string;
  /** Preselects the guardian when the grant starts from that person's record. */
  guardianId?: string;
  /** Preselects the learner when the grant starts from that person's record. */
  dependentId?: string;
  /** Readback for the record the grant was started from. */
  onGranted?: () => Promise<void>;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const directory = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:guardian-authority-directory`,
    async (signal) => {
      const params = (cursor: string | null) => ({
        path: { organizationId },
        query: { limit: 99, ...(cursor ? { cursor } : {}) },
      });
      const [choices, learners] = await Promise.all([
        iterateCollection(
          async (cursor) =>
            unwrap(
              await client.GET(
                '/api/v1/organizations/{organizationId}/guardian-choices',
                { signal, headers, params: params(cursor) },
              ),
            ),
          { maxPages: 10, signal },
        ),
        iterateCollection(
          async (cursor) => {
            const { path, query } = params(cursor);
            return unwrap(
              await client.GET(
                '/api/v1/organizations/{organizationId}/person-directory',
                {
                  signal,
                  headers,
                  params: { path, query: { ...query, roleCode: 'learner' } },
                },
              ),
            );
          },
          { maxPages: 10, signal },
        ),
      ]);
      return {
        guardians: personOptions(choices.items),
        learners: personOptions(learners.items),
        complete: choices.complete && learners.complete,
      };
    },
  );
  const guardians = directory.data?.guardians ?? [];
  const learners = directory.data?.learners ?? [];

  return (
    <Panel
      title="Add a guardian"
      description="Choose what this guardian may see and decide for the learner. If the guardian is not listed, an administrator can add them to People first."
    >
      {directory.error instanceof Error ? (
        <Notice tone="danger">
          People could not be loaded: {directory.error.message}
        </Notice>
      ) : null}
      {directory.data && !learners.length ? (
        <Notice tone="info">
          No learners yet. Enroll a learner first, then add their guardian.
        </Notice>
      ) : null}
      {directory.data && !directory.data.complete ? (
        <Notice tone="attention">
          The directory is larger than this list. Some people may not appear.
        </Notice>
      ) : null}
      <OperationForm
        fields={[
          {
            name: 'guardianId',
            label: 'Guardian',
            type: 'select',
            options: guardians,
            initialValue: guardianId,
            required: true,
          },
          {
            name: 'dependentId',
            label: 'Learner',
            type: 'select',
            options: learners,
            initialValue: dependentId,
            required: true,
            validate: (value, values) =>
              value && value === values['guardianId']
                ? 'A person cannot be their own guardian.'
                : undefined,
          },
          ...scopeLabels.map(({ key, label }) => ({
            name: key,
            label,
            type: 'checkbox' as const,
          })),
        ]}
        draftKey={`guardian:${guardianId}:${dependentId}`}
        submitLabel="Add guardian"
        successLabel="Guardian added."
        {...(onGranted ? { refresh: [onGranted] } : {})}
        onSubmit={async (values) => {
          const scope: GuardianScope = {};
          for (const { key } of scopeLabels) scope[key] = values[key] === true;
          if (!Object.values(scope).some(Boolean))
            throw new Error('Choose at least one area.');
          const authorityId = formText(values['idempotencyKey']);
          return unwrap(
            await client.POST(
              '/api/v1/organizations/{organizationId}/guardian-authorities',
              {
                headers: { ...headers, 'Idempotency-Key': authorityId },
                params: { path: { organizationId } },
                body: {
                  authorityId,
                  guardianId: formText(values['guardianId']),
                  dependentId: formText(values['dependentId']),
                  scope,
                },
              },
            ),
          );
        }}
        renderResult={(result) => {
          const granted = scopeLabels
            .filter(({ key }) => result.scope[key])
            .map(({ label }) => label);
          return <p>They may see and decide: {granted.join(', ')}.</p>;
        }}
      />
    </Panel>
  );
}
