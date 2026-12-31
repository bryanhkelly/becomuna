import { Panel } from '@becomuna/brentwood';
import { useRef } from 'react';
import { unwrap } from '../lib/api.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';
import { documentField } from './document-choice.js';
import { choiceField, type RecordChoice } from './record-choice.js';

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
  // The proposal names the exact file: its version and its digest together.
  const evidence = useRef<RecordChoice>(undefined);
  return (
    <Panel
      title="Propose source coverage"
      description="Coverage evidence lets a reviewer approve a value that needs it. Another reviewer decides."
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
          documentField(
            {
              name: 'evidenceVersionId',
              label: 'Evidence document',
              required: true,
            },
            organizationId,
            { onRecord: (record) => (evidence.current = record) },
          ),
          choiceField(
            {
              name: 'predecessorId',
              label: 'Replaces (optional)',
              description: 'Only when correcting an earlier attestation.',
            },
            organizationId,
            'coverage_attestation',
            { relatedId: observationId },
          ),
        ]}
        submitLabel="Submit coverage proposal"
        successLabel="Proposal sent. Another authorized person decides it."
        renderResult={() => null}
        onSubmit={async (values) => {
          const document = evidence.current;
          if (!document?.reference)
            throw new Error('Choose the evidence document again.');
          return unwrap(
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
                  evidenceVersionId: document.id,
                  evidenceDigest: document.reference,
                  predecessorId:
                    formText(values['predecessorId']).trim() || null,
                },
              },
            ),
          );
        }}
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
      description="Choose a proposal someone else prepared. Only approval records coverage."
    >
      <OperationForm
        compact
        fields={[
          choiceField(
            { name: 'proposalId', label: 'Proposal', required: true },
            organizationId,
            'coverage_proposal',
          ),
          {
            name: 'decision',
            label: 'Decision',
            type: 'select',
            required: true,
            options: [
              { value: 'approved', label: 'Approve coverage' },
              { value: 'rejected', label: 'Decline' },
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
