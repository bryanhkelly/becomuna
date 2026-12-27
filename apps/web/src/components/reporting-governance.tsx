import { Field, Notice, Panel, Select, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import {
  anyReportingAuthority,
  reportingAuthority,
} from '../lib/reporting-governance.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { RecordChoiceSelector } from './record-choice.js';
import { ReportingCaptureForm } from './reporting-capture-form.js';
import { ReportingCoverageDecision } from './reporting-coverage-forms.js';
import { ReportingObservationReview } from './reporting-observation-review.js';

export interface GovernedObservation {
  id: string;
  /** The measure name people already see on the scorecard. */
  label: string;
}

/**
 * Metric governance inside the executive scorecard: capture observations,
 * prepare and decide independent reviews, attest source coverage and revoke
 * approvals. Only people holding a reporting permission see it; the server
 * enforces each command and the separation of preparer and reviewer.
 */
export function ReportingGovernance({
  organizationId,
  observations,
  onChanged,
}: {
  organizationId: string;
  observations: readonly GovernedObservation[];
  onChanged: () => void;
}) {
  const { session } = useScopedSdk();
  const workspace = session?.workspace;
  const authority = reportingAuthority(
    workspace?.state === 'resolved' &&
      workspace.organizationId === organizationId
      ? workspace.capabilities
      : [],
  );
  const [selected, setSelected] = useState('');
  const [other, setOther] = useState('');
  if (!anyReportingAuthority(authority)) return null;
  const choices = observations.map((item) => ({
    value: item.id,
    label: item.label,
  }));
  return (
    <div className="page-stack">
      <Panel
        title="Metric governance"
        description="An observation is a captured value for one metric and month. It is used internally only after an independent reviewer approves it, and approval never publishes it."
      >
        {choices.length === 0 ? (
          <Notice tone="info">
            No captured observations for this month. Capture one below, or
            choose another month.
          </Notice>
        ) : null}
        <Stack>
          <Field label="Scorecard measure">
            <Select
              value={selected}
              disabled={choices.length === 0}
              onChange={(event) => setSelected(event.target.value)}
            >
              <option value="">Choose a captured measure</option>
              {choices.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Or one from another month"
            description="Values nothing has replaced yet."
          >
            <RecordChoiceSelector
              id=""
              value={
                choices.some((item) => item.value === selected) ? '' : selected
              }
              onChange={setSelected}
              disabled={false}
              organizationId={organizationId}
              kind="metric_observation"
              onRecord={(record) => setOther(record?.label ?? '')}
            />
          </Field>
        </Stack>
      </Panel>
      {selected ? (
        <ReportingObservationReview
          key={selected}
          organizationId={organizationId}
          observationId={selected}
          label={
            observations.find((item) => item.id === selected)?.label ??
            (other || 'Selected observation')
          }
          authority={authority}
          onChanged={onChanged}
        />
      ) : null}
      {authority.capture ? (
        <ReportingCaptureForm
          organizationId={organizationId}
          onCaptured={(observationId) => {
            setSelected(observationId);
            onChanged();
          }}
        />
      ) : null}
      {authority.coverageReview ? (
        <ReportingCoverageDecision
          organizationId={organizationId}
          onDecided={onChanged}
        />
      ) : null}
    </div>
  );
}
