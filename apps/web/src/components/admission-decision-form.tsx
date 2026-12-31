import {
  ActionFooter,
  Button,
  Field,
  Panel,
  RecordFacts,
  Select,
  Stack,
  Textarea,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import type { RegistrarApplication } from '../lib/admission-queries.js';
import { staffReviewActions } from '../lib/admission-workflow.js';
import { decisionLabels } from '../lib/request-status.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  ConfirmedCommand,
  useCommandConfirmation,
} from './command-confirmation.js';

const decisions = [
  { value: 'admit', label: 'Admit' },
  { value: 'deny', label: decisionLabels.decline },
  { value: 'waitlist', label: 'Put on the waitlist' },
  { value: 'defer', label: 'Postpone the decision' },
] as const;
type Decision = (typeof decisions)[number]['value'];

/**
 * Start review, then record the decision after an explicit review step, as
 * the Brentwood enrollment operations review does. A decision is not an
 * enrollment; admitting issues an offer the family responds to.
 */
export function AdmissionDecisionForm({
  application,
  refresh,
}: {
  application: RegistrarApplication;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const [decision, setDecision] = useState<Decision | ''>('');
  const [reason, setReason] = useState('');
  const command = useCommandConfirmation();
  const allowed = staffReviewActions(application.state);
  const { applicationId } = application;
  const trimmed = reason.trim();
  const label = decisions.find((item) => item.value === decision)?.label;
  const unchanged =
    application.decision === decision && application.decisionReason === trimmed;
  const invalid = !decision || !trimmed || trimmed.length > 200 || unchanged;
  const name = `${application.givenName} ${application.familyName}`;
  return (
    <Panel title="Decision" description="Only registrars see internal reasons.">
      <Stack>
        {allowed.startReview ? (
          <ConfirmedCommand
            label="Start review"
            spec={{
              title: 'Start application review',
              description:
                'The application moves to under review. You can then request information from the applicant.',
              confirmLabel: 'Start review',
              accepted: 'Application is under review.',
              run: async () =>
                unwrap(
                  await client.POST(
                    '/api/v1/applications/{applicationId}/reviews',
                    { headers, params: { path: { applicationId } } },
                  ),
                ),
              refresh: [refresh],
            }}
          />
        ) : null}
        {allowed.decide ? (
          <>
            <Field label="Decision" required>
              <Select
                value={decision}
                onChange={(event) => {
                  const value = decisions.find(
                    (item) => item.value === event.target.value,
                  )?.value;
                  setDecision(value ?? '');
                }}
              >
                <option value="">Choose a decision</option>
                {decisions.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Reason (staff only)"
              required
              {...(trimmed.length > 200
                ? { error: 'Use 200 characters or fewer.' }
                : unchanged && decision
                  ? { error: 'This decision and reason are already recorded.' }
                  : {})}
            >
              <Textarea
                value={reason}
                rows={3}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
            <ActionFooter>
              <Button
                type="button"
                disabled={invalid || command.pending}
                onClick={() => {
                  if (invalid || !decision) return;
                  command.open({
                    title: 'Record application decision',
                    description:
                      'This records the decision only. Enroll the learner separately.',
                    confirmLabel: 'Record decision',
                    accepted:
                      decision === 'admit'
                        ? 'Decision recorded. An admission offer is pending the family’s response.'
                        : 'Decision recorded. Enrollment was not changed.',
                    run: async (idempotencyKey) =>
                      unwrap(
                        await client.POST(
                          '/api/v1/applications/{applicationId}/decisions',
                          {
                            headers,
                            params: { path: { applicationId } },
                            body: { decision, reason: trimmed, idempotencyKey },
                          },
                        ),
                      ),
                    refresh: [refresh],
                    children: (
                      <RecordFacts
                        items={[
                          { label: 'Applicant', value: name },
                          { label: 'Decision', value: label ?? decision },
                          { label: 'Reason', value: trimmed },
                        ]}
                      />
                    ),
                  });
                }}
              >
                Review decision
              </Button>
            </ActionFooter>
          </>
        ) : null}
        {command.element}
      </Stack>
    </Panel>
  );
}
