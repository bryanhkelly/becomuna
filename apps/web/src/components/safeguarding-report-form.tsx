import { formatDateTime } from '../lib/format.js';
import {
  Button,
  EmptyState,
  Field,
  Input,
  QueryState,
  Select,
  Textarea,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type ReportBody =
  paths['/api/v1/safeguarding-reports']['post']['requestBody']['content']['application/json'];
type Receipt =
  paths['/api/v1/safeguarding-reports']['post']['responses'][200]['content']['application/json'];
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

function isSelf(session: ReturnType<typeof useSession>['session']): boolean {
  return Boolean(
    session &&
    session.context.grantKind === 'self' &&
    session.context.representedPersonId === session.actor.personId,
  );
}

export function SafeguardingReportForm({ target }: { target: ReportTarget }) {
  const { context } = useApiContext();
  const { headers, session } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [category, setCategory] = useState<Category | ''>('');
  const [source, setSource] = useState<Source | ''>('');
  const [observedAt, setObservedAt] = useState('');
  const [observation, setObservation] = useState('');
  const [actionTaken, setActionTaken] = useState('');
  const [attempt, setAttempt] = useState<ReportBody>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || receipt || !isSelf(session)) return;
    setError('');
    let body = attempt;
    if (!body) {
      const time = new Date(observedAt);
      if (
        !category ||
        !source ||
        !Number.isFinite(time.getTime()) ||
        time.getTime() > Date.now() + 300_000 ||
        !observation.trim() ||
        !actionTaken.trim() ||
        observation.length > 12000 ||
        actionTaken.length > 4000
      ) {
        setError(
          'Complete the fields with factual information and a valid time.',
        );
        return;
      }
      body = {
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
      setAttempt(body);
    }
    busy.current = true;
    setPending(true);
    try {
      const result = await client.POST('/api/v1/safeguarding-reports', {
        ...(target.contextKind === 'self' ? {} : { headers }),
        body,
      });
      const accepted = unwrap(result);
      if (accepted.state !== 'received' || !accepted.reportId) {
        throw new Error('Receipt unavailable.');
      }
      setReceipt(accepted);
      setAttempt(undefined);
      setObservation('');
      setActionTaken('');
      setObservedAt('');
    } catch {
      // Keep the exact request and idempotency key for an uncertain outcome.
      // Do not echo restricted narrative, internal exceptions or raw payloads.
      setError(
        'No receipt was confirmed. Use your designated reporting channel now if help is needed. You can retry this exact report without creating a duplicate.',
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  if (!isSelf(session)) {
    return (
      <WorkspacePanel title="Report a safety concern">
        <WorkspaceNotice tone="info">
          Switch to your own account context to submit an identified report.
        </WorkspaceNotice>
      </WorkspacePanel>
    );
  }

  if (receipt) {
    return (
      <WorkspacePanel title="Report receipt">
        <WorkspaceNotice tone="success">
          Your report was stored. This is not confirmation of staff
          acknowledgment, emergency dispatch or external reporting.
        </WorkspaceNotice>
        <dl className="meta-list">
          <div>
            <dt>Receipt</dt>
            <dd>{receipt.reportId}</dd>
          </div>
          <div>
            <dt>Received</dt>
            <dd>{formatDateTime(receipt.receivedAt)}</dd>
          </div>
        </dl>
        <p>
          Keep the receipt for your own records. Continue to follow the
          designated reporting process.
        </p>
      </WorkspacePanel>
    );
  }

  return (
    <WorkspacePanel
      title="Report a safety concern"
      description={'Identified report for ' + target.label}
    >
      <WorkspaceNotice tone="attention">
        This is not an emergency service. Get immediate real-world help when
        needed. Use the institution's designated reporting process if the
        application is unavailable. An allegation is not an established finding.
      </WorkspaceNotice>
      <form className="operation-form" onSubmit={(event) => void submit(event)}>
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
          <WorkspaceNotice tone="danger" announcement="assertive">
            {error}
          </WorkspaceNotice>
        ) : null}
        <Button type="submit" disabled={pending} loading={pending}>
          {pending
            ? 'Submitting...'
            : attempt
              ? 'Retry exact report'
              : 'Submit identified report'}
        </Button>
      </form>
    </WorkspacePanel>
  );
}

function LearnerReports() {
  const { context } = useApiContext();
  const { session, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [placementId, setPlacementId] = useState('');
  const choices = useSdkQuery(scopeKey + ':safeguarding-placements', (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/me/participation', {
            signal,
            params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
          }),
        ),
      { maxPages: 10, signal },
    ),
  );
  const active = (choices.data?.items ?? []).filter(
    (item) =>
      item.state === 'active' &&
      (!item.startsAt || Date.parse(item.startsAt) <= Date.now()) &&
      (!item.endsAt || Date.parse(item.endsAt) > Date.now()),
  );
  const selected = active.find((item) => item.id === placementId);
  return (
    <WorkspacePanel title="Choose the learning program">
      <QueryState
        loading={
          choices.loading ? 'Loading your authorized placements.' : undefined
        }
        error={
          choices.error instanceof Error ? choices.error.message : undefined
        }
        onRetry={() => void choices.refetch()}
        isEmpty={!choices.loading && active.length === 0}
        empty={
          <EmptyState
            title="No active reporting placement"
            description="Use the designated reporting channel for other concerns."
          />
        }
      >
        <Field label="Class">
          <Select
            value={placementId}
            onChange={(event) => setPlacementId(event.target.value)}
          >
            <option value="">Select your Class</option>
            {active.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </Select>
        </Field>
        {selected && session ? (
          <SafeguardingReportForm
            key={scopeKey + ':' + selected.id}
            target={{
              operationId: selected.operationId,
              personId: session.actor.personId,
              label: selected.title,
              contextKind: 'self',
              contextId: null,
            }}
          />
        ) : null}
        {choices.data && !choices.data.complete ? (
          <WorkspaceNotice tone="info">
            This is a bounded placement list. Use the designated reporting
            channel if your Class is not shown.
          </WorkspaceNotice>
        ) : null}
      </QueryState>
    </WorkspacePanel>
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
    <WorkspacePanel title="Report for a dependent">
      {!operationId || context.siteId ? (
        <WorkspaceNotice tone="info">
          Select an authorized operation workspace (not a single site) before
          submitting a concern for a dependent. Use the designated reporting
          channel when an operation is unavailable.
        </WorkspaceNotice>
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
    </WorkspacePanel>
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
      <WorkspacePanel title="Report a safety concern">
        <p>
          Reports must be attributed to the person submitting them, not the
          represented learner.
        </p>
        {own ? (
          <Button
            type="button"
            disabled={contextPending}
            onClick={() => void selectContext(own.grantId)}
          >
            Switch to my own context
          </Button>
        ) : null}
      </WorkspacePanel>
    );
  }
  return family ? (
    <GuardianReports key={scopeKey} />
  ) : (
    <LearnerReports key={scopeKey} />
  );
}
