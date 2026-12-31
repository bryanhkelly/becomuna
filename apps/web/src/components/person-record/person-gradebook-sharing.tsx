import { Panel, RecordFacts } from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { unwrap } from '../../lib/api.js';
import {
  gradebookGrantBody,
  gradebookGranteeOptions,
  gradebookPermissions,
} from '../../lib/gradebook-sharing.js';
import type { PersonRecord } from '../../lib/person-record.js';
import { localDateTimeInstant } from '../../lib/personal-calendar.js';
import { useSdkQuery } from '../../lib/query.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { formText, OperationForm } from '../operation-form.js';
import { DocumentUploadAction } from '../document-choice.js';
import { RecordChoiceSelector } from '../record-choice.js';

/**
 * Share one learner's class gradebook with a teacher who already teaches the
 * class, on the operation manager's attested institutional duty. Grants end
 * on their date and can be revoked with a reason at any time.
 */
export function PersonGradebookSharing({ record }: { record: PersonRecord }) {
  const { client, scopeKey } = useScopedSdk();
  const { organizationId } = record;
  const headers = { 'x-becomuna-organization': organizationId };
  const [granted, setGranted] = useState<{ id: string; label: string }[]>([]);
  const placements = record.classEnrollments.filter(
    (item) => item.state === 'active',
  );
  const teachers = useSdkQuery(
    `${scopeKey}:gradebook-grantees:${organizationId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/role-assignments',
              {
                headers,
                signal,
                params: {
                  path: { organizationId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal, maxPages: 10 },
      ),
  );
  const grantees = gradebookGranteeOptions(
    teachers.data?.items ?? [],
    record.personId,
  );
  if (placements.length === 0) return null;
  const name = `${record.givenName} ${record.familyName}`;
  return (
    <Panel
      title="Gradebook sharing"
      description={`Give a teacher of one of ${name}'s classes access to ${record.givenName}'s gradebook in that class. The teacher must already be assigned to the class.`}
    >
      <OperationForm
        compact
        draftKey={`gradebook-grant:${record.personId}`}
        fields={[
          {
            name: 'classEnrollmentId',
            label: 'Class',
            type: 'select',
            required: true,
            options: placements.map((item) => ({
              value: item.classEnrollmentId,
              label: item.classTitle,
            })),
          },
          {
            name: 'roleAssignmentId',
            label: 'Teacher',
            type: 'select',
            required: true,
            options: grantees,
          },
          {
            name: 'permission',
            label: 'Access',
            type: 'select',
            required: true,
            initialValue: 'read_gradebook',
            options: gradebookPermissions,
          },
          {
            name: 'validTo',
            label: 'Access ends',
            type: 'datetime-local',
            required: true,
          },
          {
            name: 'evidenceVersionId',
            label: 'Duty evidence document',
            description:
              'Choose one kept by the class’s program, or upload it here.',
            required: true,
            resetOn: ['classEnrollmentId'],
            renderControl: ({ id, value, onChange, disabled, values }) => (
              <RecordChoiceSelector
                id={id}
                value={formText(value)}
                onChange={onChange}
                disabled={disabled}
                required
                organizationId={organizationId}
                kind="document_version"
                add={DocumentUploadAction}
                waitsFor="the class"
                relatedId={
                  placements.find(
                    (item) =>
                      item.classEnrollmentId ===
                      formText(values['classEnrollmentId']),
                  )?.operationId
                }
              />
            ),
          },
          {
            name: 'attestation',
            label: 'Attestation of institutional duty',
            type: 'textarea',
            required: true,
            validate: (value) =>
              formText(value).trim().length < 20
                ? 'Describe the duty in at least 20 characters.'
                : undefined,
          },
        ]}
        submitLabel="Share gradebook"
        successLabel="Gradebook access granted."
        onSubmit={async (values) => {
          const body = gradebookGrantBody(values, placements, grantees);
          const result = unwrap(
            await client.POST(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/learner-gradebook-grants',
              {
                headers,
                params: {
                  path: { organizationId, operationId: body.operationId },
                },
                body: {
                  ...body.request,
                  validTo: localDateTimeInstant(values['validTo']),
                },
              },
            ),
          );
          setGranted((current) => [
            ...current,
            {
              id: `${body.operationId}:${result.grantId}`,
              label: `${body.granteeLabel} · ${body.classTitle}`,
            },
          ]);
          return result;
        }}
      />
      {granted.length ? (
        <>
          <RecordFacts
            items={granted.map((item) => ({
              label: 'Shared this session',
              value: item.label,
            }))}
          />
          <OperationForm
            compact
            fields={[
              {
                name: 'grant',
                label: 'Grant',
                type: 'select',
                required: true,
                options: granted.map((item) => ({
                  value: item.id,
                  label: item.label,
                })),
              },
              { name: 'reason', label: 'Reason', required: true },
            ]}
            submitLabel="Revoke access"
            submitTone="danger"
            successLabel="Gradebook access revoked."
            onSubmit={async (values) => {
              const [operationId = '', grantId = ''] = formText(
                values['grant'],
              ).split(':');
              return unwrap(
                await client.POST(
                  '/api/v1/organizations/{organizationId}/operations/{operationId}/learner-gradebook-grants/{grantId}/revocation',
                  {
                    headers,
                    params: { path: { organizationId, operationId, grantId } },
                    body: { reason: formText(values['reason']).trim() },
                  },
                ),
              );
            }}
          />
        </>
      ) : null}
    </Panel>
  );
}
