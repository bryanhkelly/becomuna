import { Panel, RecordFacts } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';
import { identifierError } from '../lib/reporting-governance.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';

/**
 * A contributing organization's preparer attests how completely its source
 * records cover the observation's scope, citing an owned document version.
 * A pending proposal does not establish completeness.
 */
export function ReportingCoverageProposal({
  organizationId,
  observationId,
  scopeId,
  onProposed,
}: {
  organizationId: string;
  observationId: string;
  scopeId: string;
  onProposed: () => void;
}) {
  const { client, headers } = useScopedSdk();
  return (
    <Panel
      title="Propose source coverage"
      description="Coverage evidence lets a reviewer approve a value that needs it. Another authorized person decides the proposal."
    >
      <OperationForm
        compact
        fields={[
          {
            name: 'state',
            label: 'Coverage',
            type: 'select',
            required: true,
            options: [
              { value: 'complete', label: 'Complete' },
              { value: 'partial', label: 'Partial' },
            ],
          },
          {
            name: 'coveredThrough',
            label: 'Records covered through',
            type: 'datetime-local',
            required: true,
          },
          {
            name: 'evidenceVersionId',
            label: 'Evidence document version identifier',
            required: true,
            validate: (value) => identifierError(value),
          },
          {
            name: 'evidenceDigest',
            label: 'Evidence document digest',
            required: true,
          },
          {
            name: 'predecessorId',
            label: 'Replaces proposal (identifier)',
            description: 'Only when correcting an earlier attestation.',
            validate: (value) => identifierError(value, false),
          },
        ]}
        submitLabel="Submit coverage proposal"
        renderResult={(result: { proposalId: string }) => (
          <RecordFacts
            items={[{ label: 'Proposal reference', value: result.proposalId }]}
          />
        )}
        onSubmit={async (values) =>
          unwrap(
            await client.POST(
              '/api/v1/organizations/{organizationId}/reporting/coverage-proposals',
              {
                headers,
                params: { path: { organizationId } },
                body: {
                  observationId,
                  scopeId,
                  state: values['state'] === 'partial' ? 'partial' : 'complete',
                  coveredThrough: localDateTimeInstant(
                    values['coveredThrough'],
                  ),
                  evidenceVersionId: formText(
                    values['evidenceVersionId'],
                  ).trim(),
                  evidenceDigest: formText(values['evidenceDigest']).trim(),
                  predecessorId:
                    formText(values['predecessorId']).trim() || null,
                },
              },
            ),
          )
        }
        onSuccess={onProposed}
      />
    </Panel>
  );
}

/** An independent same-organization reviewer decides a coverage proposal. */
export function ReportingCoverageDecision({
  organizationId,
  onDecided,
}: {
  organizationId: string;
  onDecided: () => void;
}) {
  const { client, headers } = useScopedSdk();
  return (
    <Panel
      title="Decide a coverage proposal"
      description="Enter the proposal reference the preparer shared with you. You cannot decide a proposal you submitted; only approval records coverage."
    >
      <OperationForm
        compact
        fields={[
          {
            name: 'proposalId',
            label: 'Proposal reference',
            required: true,
            validate: (value) => identifierError(value),
          },
          {
            name: 'decision',
            label: 'Decision',
            type: 'select',
            required: true,
            options: [
              { value: 'approved', label: 'Approve coverage' },
              { value: 'rejected', label: 'Reject' },
            ],
          },
        ]}
        submitLabel="Record decision"
        onSubmit={async (values) =>
          unwrap(
            await client.POST(
              '/api/v1/organizations/{organizationId}/reporting/coverage-proposals/{id}/decision',
              {
                headers,
                params: {
                  path: {
                    organizationId,
                    id: formText(values['proposalId']).trim(),
                  },
                },
                body: {
                  decision:
                    values['decision'] === 'approved' ? 'approved' : 'rejected',
                },
              },
            ),
          )
        }
        onSuccess={onDecided}
      />
    </Panel>
  );
}
