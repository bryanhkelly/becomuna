import { momentOfInput } from '../lib/calendar-time.js';
import { formatDateTime } from '../lib/format.js';
import {
  Button,
  EmptyState,
  Field,
  Input,
  QueryState,
  Select,
  Textarea,
  Notice,
  Panel,
  RecordFacts,
  Stack,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useMemo, useState, type FormEvent } from 'react';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import {
  isSelf,
  useSafeguardingSubmission,
  type ReportBody,
} from '../lib/safeguarding-submission.js';
import { LearnerSafetyReport } from './learner-safety-report.js';

type Category = ReportBody['category'];
type Source = ReportBody['source'];

const categories: readonly { value: Category; label: string }[] = [
  { value: 'bullying', label: 'Bullying or peer harm' },
  { value: 'harassment', label: 'Harassment or discrimination' },
  { value: 'violence', label: 'Threat or violence' },
  { value: 'abuse_neglect', label: 'Suspected abuse or neglect' },
  { value: 'welfare', label: 'Welfare or self-harm concern' },
  { value: 'medical_danger', label: 'Immediate medical safety concern' },
  { value: 'other', label: 'Other or unsure' },
];
const sources: readonly { value: Source; label: string }[] = [
  { value: 'observed', label: 'Directly observed' },
  { value: 'disclosed', label: 'Disclosed to me' },
  { value: 'reported', label: 'Reported by another person' },
  { value: 'unknown', label: 'Other or unsure' },
];

interface ReportTarget {
  operationId: string;
  personId: string;
  label: string;
  contextKind: ReportBody['contextKind'];
  contextId: string | null;
}

export function SafeguardingReportForm({ target }: { target: ReportTarget }) {
  const { session } = useSession();
  const [category, setCategory] = useState<Category | ''>('');
  const [source, setSource] = useState<Source | ''>('');
  const [observedAt, setObservedAt] = useState('');
  const [observation, setObservation] = useState('');
  const [actionTaken, setActionTaken] = useState('');
  const { attempt, receipt, pending, error, setError, send } =
    useSafeguardingSubmission(
      target.contextKind,
      'No receipt was confirmed. Use your designated reporting channel now if help is needed. You can retry this exact report without creating a duplicate.',
    );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const accepted = await send(() => {
      const time = momentOfInput(observedAt);
      if (
        !category ||
        !source ||
        !time ||
        time.getTime() > Date.now() + 300_000 ||
        !observation.trim() ||
        !actionTaken.trim() ||
        observation.length > 12000 ||
        actionTaken.length > 4000
      ) {
        setError(
          'Complete the fields with factual information and a valid time.',
        );
        return undefined;
      }
      return {
        operationId: target.operationId,
        personId: target.personId,
        contextKind: target.contextKind,
        contextId: target.contextId,
        observedAt: time.toISOString(),
        category,
        source,
        observation: observation.trim(),
        actionTaken: actionTaken.trim(),
        idempotencyKey: crypto.randomUUID(),
      };
    });
    if (!accepted) return;
    setObservation('');
    setActionTaken('');
    setObservedAt('');
  }

  if (!isSelf(session)) {
    return (
      <Panel title="Report a safety concern">
        <Notice tone="info">
          Switch to your own account context to submit an identified report.
        </Notice>
      </Panel>
    );
  }

  if (receipt) {
    return (
      <Panel title="Report receipt">
        <Notice tone="success">
          Your report was stored. This is not confirmation of staff
          acknowledgment, emergency dispatch or external reporting.
        </Notice>
        <RecordFacts
          columns={1}
          items={[
            { label: 'Receipt', value: receipt.reportId },
            { label: 'Received', value: formatDateTime(receipt.receivedAt) },
          ]}
        />
        <p>
          Keep the receipt for your own records. Continue to follow the
          designated reporting process.
        </p>
      </Panel>
    );
  }

  return (
    <Panel
      title="Report a safety concern"
      description={'Identified report for ' + target.label}
    >
      <Notice tone="attention">
        This is not an emergency service. Get immediate real-world help when
        needed. Use the institution's designated reporting process if the
        application is unavailable. An allegation is not an established finding.
      </Notice>
      <form onSubmit={(event) => void submit(event)}>
        <Stack>
          <Field label="Reported concern" required>
            <Select
              value={category}
              disabled={Boolean(attempt)}
              required
              onChange={(event) => {
                const next = categories.find(
                  (item) => item.value === event.target.value,
                );
                setCategory(next?.value ?? '');
              }}
            >
              <option value="">Select concern</option>
              {categories.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Source of concern" required>
            <Select
              value={source}
              disabled={Boolean(attempt)}
              required
              onChange={(event) => {
                const next = sources.find(
                  (item) => item.value === event.target.value,
                );
                setSource(next?.value ?? '');
              }}
            >
              <option value="">Select source</option>
              {sources.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Observed or reported date and time" required>
            <Input
              type="datetime-local"
              required
              value={observedAt}
              disabled={Boolean(attempt)}
              onChange={(event) => setObservedAt(event.target.value)}
            />
          </Field>
          <Field label="Factual observations" required>
            <Textarea
              required
              maxLength={12000}
              value={observation}
              disabled={Boolean(attempt)}
              onChange={(event) => setObservation(event.target.value)}
            />
          </Field>
          <Field label="Safety steps already taken" required>
            <Textarea
              required
              maxLength={4000}
              value={actionTaken}
              disabled={Boolean(attempt)}
              onChange={(event) => setActionTaken(event.target.value)}
              placeholder="State what actually happened, or indicate that no action has been taken."
            />
          </Field>
          {error ? (
            <Notice tone="danger" announcement="assertive">
              {error}
            </Notice>
          ) : null}
          <Button type="submit" disabled={pending} loading={pending}>
            {pending
              ? 'Submitting...'
              : attempt
                ? 'Retry exact report'
                : 'Submit identified report'}
          </Button>
        </Stack>
      </form>
    </Panel>
  );
}

function GuardianReports() {
  const { context } = useApiContext();
  const { session, operationId, scopeKey, organizationHeaders } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [dependentId, setDependentId] = useState('');
  const authorities = useSdkQuery(
    scopeKey + ':safeguarding-authorities',
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/guardian-authorities', {
              signal,
              headers: organizationHeaders,
              params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
            }),
          ),
        { maxPages: 10, signal },
      ),
  );
  const active = (authorities.data?.items ?? []).filter(
    (item) =>
      (!item.validFrom || Date.parse(item.validFrom) <= Date.now()) &&
      (!item.validTo || Date.parse(item.validTo) > Date.now()) &&
      (item.scope.support === true ||
        item.scope.instruction === true ||
        item.scope.health === true),
  );
  const selected = active.find((item) => item.personId === dependentId);
  return (
    <Panel title="Report for a dependent">
      {!operationId || session?.workspace.siteScoped ? (
        <Notice tone="info">
          Select an authorized operation workspace (not a single site) before
          submitting a concern for a dependent. Use the designated reporting
          channel when an operation is unavailable.
        </Notice>
      ) : (
        <QueryState
          loading={
            authorities.loading
              ? 'Loading current guardian authorities.'
              : undefined
          }
          error={
            authorities.error instanceof Error
              ? authorities.error.message
              : undefined
          }
          onRetry={() => void authorities.refetch()}
          isEmpty={!authorities.loading && active.length === 0}
          empty={<EmptyState title="No current reporting authority" />}
        >
          <Field label="Dependent">
            <Select
              value={dependentId}
              onChange={(event) => setDependentId(event.target.value)}
            >
              <option value="">Select dependent</option>
              {active.map((item) => (
                <option key={item.authorityId} value={item.personId}>
                  {item.givenName} {item.familyName}
                </option>
              ))}
            </Select>
          </Field>
          {selected && session ? (
            <SafeguardingReportForm
              key={scopeKey + ':' + operationId + ':' + selected.personId}
              target={{
                operationId,
                personId: selected.personId,
                label: selected.givenName + ' ' + selected.familyName,
                contextKind: 'guardian',
                contextId: null,
              }}
            />
          ) : null}
        </QueryState>
      )}
    </Panel>
  );
}

export function PersonalSafeguardingReports({ family }: { family: boolean }) {
  const { session, contexts, selectContext, contextPending, scopeKey } =
    useSession();
  if (!isSelf(session)) {
    const own = contexts.find(
      (item) =>
        item.grantKind === 'self' && item.personId === session?.actor.personId,
    );
    return (
      <Panel title="Report a safety concern">
        <p>
          {family
            ? 'Reports must be attributed to the person submitting them, not the represented learner.'
            : 'You can only send a report from your own account.'}
        </p>
        {own ? (
          <Button
            type="button"
            disabled={contextPending}
            onClick={() => void selectContext(own.grantId)}
          >
            {family ? 'Switch to my own context' : 'Switch to my account'}
          </Button>
        ) : null}
      </Panel>
    );
  }
  return family ? (
    <GuardianReports key={scopeKey} />
  ) : (
    <LearnerSafetyReport key={scopeKey} />
  );
}
