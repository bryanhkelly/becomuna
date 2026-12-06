import { formatDateTime } from '../lib/format.js';
import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { decodeUuidPathParam, type paths } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type IntakeItem =
  paths['/api/v1/safeguarding-intake']['get']['responses'][200]['content']['application/json']['items'][number];
type CaseState =
  paths['/api/v1/safeguarding-cases/{caseId}/transitions']['post']['requestBody']['content']['application/json']['expectedState'];

const nextState: Partial<Record<CaseState, CaseState>> = {
  open: 'triaged',
  triaged: 'investigating',
  investigating: 'resolved',
  resolved: 'closed',
};

function textField(report: Record<string, unknown>, key: string): string {
  const value = report[key];
  return typeof value === 'string' ? value : 'Not supplied';
}

function isCaseState(state: string): state is CaseState {
  return (
    state === 'open' ||
    state === 'triaged' ||
    state === 'investigating' ||
    state === 'resolved' ||
    state === 'closed'
  );
}

function Observation({ item }: { item: IntakeItem }) {
  const report = item.report;
  return (
    <dl className="meta-list">
      <div>
        <dt>Received</dt>
        <dd>{formatDateTime(item.receivedAt)}</dd>
      </div>
      {[
        ['category', 'Reported category'],
        ['source', 'Source'],
        ['observedAt', 'Observed or reported time'],
        ['observation', 'Factual account'],
        ['actionTaken', 'Safety steps already taken'],
      ].map(([key, label]) => (
        <div key={key}>
          <dt>{label}</dt>
          <dd>{textField(report, key ?? '')}</dd>
        </div>
      ))}
    </dl>
  );
}

function IntakeQueue({ operationId }: { operationId: string }) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const navigate = useNavigate();
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const cursor = cursors[cursors.length - 1];
  const queue = useSdkQuery(
    scopeKey + ':safeguarding-intake:' + (cursor ?? 'first'),
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/safeguarding-intake', {
          headers,
          signal,
          params: {
            query: { operationId, limit: 30, ...(cursor ? { cursor } : {}) },
          },
        }),
      ),
  );
  return (
    <>
      <QueryState
        loading={queue.loading ? 'Loading restricted intake.' : undefined}
        error={queue.error instanceof Error ? queue.error.message : undefined}
        onRetry={() => void queue.refetch()}
        isEmpty={!queue.loading && queue.data?.items.length === 0}
        empty={<EmptyState title="No untriaged reports on this page" />}
      >
        {queue.data?.items.map((item) => {
          const subjectId = decodeUuidPathParam(
            textField(item.report, 'subjectId'),
          );
          return (
            <WorkspacePanel key={item.reportId} title="Received concern">
              <Observation item={item} />
              {subjectId ? (
                <OperationForm
                  fields={[
                    {
                      name: 'reason',
                      label: 'Triage rationale',
                      type: 'textarea',
                      required: true,
                    },
                  ]}
                  submitLabel="Accept case for review"
                  renderResult={() => null}
                  onSubmit={async (values) => {
                    const result = unwrap(
                      await client.POST(
                        '/api/v1/safeguarding-reports/{reportId}/triage',
                        {
                          headers,
                          params: { path: { reportId: item.reportId } },
                          body: {
                            operationId,
                            reason: formText(values['reason']).trim(),
                            idempotencyKey: formText(values['idempotencyKey']),
                          },
                        },
                      ),
                    );
                    void navigate(
                      '/student-services/safeguarding/' +
                        result.caseId +
                        '/' +
                        subjectId,
                    );
                    return result;
                  }}
                />
              ) : (
                <WorkspaceNotice tone="attention">
                  This report has no verified subject reference. Use the
                  designated restricted review procedure.
                </WorkspaceNotice>
              )}
            </WorkspacePanel>
          );
        })}
      </QueryState>
      <div className="action-row">
        <Button
          type="button"
          variant="outline"
          disabled={queue.loading || cursors.length === 1}
          onClick={() => setCursors((current) => current.slice(0, -1))}
        >
          Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={queue.loading || !queue.data?.nextCursor}
          onClick={() => {
            const next = queue.data?.nextCursor;
            if (next && !cursors.includes(next)) {
              setCursors((current) => [...current, next]);
            }
          }}
        >
          Next
        </Button>
      </div>
    </>
  );
}

function CaseWorkspace({
  operationId,
  caseId,
  personId,
}: {
  operationId: string;
  caseId: string;
  personId: string;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const records = useSdkQuery(
    scopeKey + ':safeguarding-case:' + caseId + ':' + personId,
    async (signal) => {
      const result = unwrap(
        await client.GET('/api/v1/restricted-student-records', {
          headers,
          signal,
          params: { query: { operationId, personId } },
        }),
      );
      return result.records.find(
        (item) =>
          item.recordId === caseId && item.recordType === 'safeguarding_case',
      );
    },
  );
  const state = records.data?.state;
  const next = state && isCaseState(state) ? nextState[state] : undefined;
  const intake = useSdkQuery(
    scopeKey + ':safeguarding-case-intake:' + caseId,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/safeguarding-cases/{caseId}/intake', {
          headers,
          signal,
          params: {
            path: { caseId },
            query: { operationId, limit: 50 },
          },
        }),
      ),
  );
  return (
    <QueryState
      loading={
        records.loading ? 'Verifying the current case grant.' : undefined
      }
      error={records.error instanceof Error ? records.error.message : undefined}
      onRetry={() => void records.refetch()}
      isEmpty={!records.loading && !records.data}
      empty={<EmptyState title="Case unavailable" />}
    >
      {records.data && !records.loading && !records.error ? (
        <>
          <WorkspacePanel title="Case state">
            <p>{records.data.state}</p>
            {next && state && isCaseState(state) ? (
              <OperationForm
                key={caseId + ':' + state}
                fields={[
                  {
                    name: 'reason',
                    label: 'Document the decision and follow-up',
                    type: 'textarea',
                    required: true,
                  },
                ]}
                submitLabel={'Advance to ' + next}
                renderResult={() => null}
                onSuccess={() => void records.refetch()}
                onSubmit={async (values) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/safeguarding-cases/{caseId}/transitions',
                      {
                        headers,
                        params: { path: { caseId } },
                        body: {
                          operationId,
                          expectedState: state,
                          nextState: next,
                          reason: formText(values['reason']).trim(),
                          idempotencyKey: formText(values['idempotencyKey']),
                        },
                      },
                    ),
                  )
                }
              />
            ) : null}
            <p>
              A state change records the case owner's decision. It is not
              confirmation of a finding or an outside report.
            </p>
          </WorkspacePanel>
          <WorkspacePanel title="Restricted original observations">
            <QueryState
              loading={
                intake.loading ? 'Loading case-linked intake.' : undefined
              }
              error={
                intake.error instanceof Error ? intake.error.message : undefined
              }
              onRetry={() => void intake.refetch()}
              isEmpty={!intake.loading && intake.data?.items.length === 0}
              empty={<EmptyState title="No linked intake returned" />}
            >
              {intake.data?.items.map((item) => (
                <Observation key={item.reportId} item={item} />
              ))}
              {intake.data?.nextCursor ? (
                <WorkspaceNotice tone="attention">
                  More linked intake exists. This is a bounded view.
                </WorkspaceNotice>
              ) : null}
            </QueryState>
          </WorkspacePanel>
        </>
      ) : null}
    </QueryState>
  );
}

export function SafeguardingWorkspacePage() {
  const { context } = useApiContext();
  const { session, operationId, scopeKey } = useSession();
  const params = useParams();
  const caseId = decodeUuidPathParam(params['caseId'] ?? '');
  const personId = decodeUuidPathParam(params['personId'] ?? '');
  const authorized =
    session?.context.grantKind === 'self' &&
    session.context.representedPersonId === session.actor.personId &&
    session.workspace.capabilities.includes('write_safeguarding') &&
    Boolean(operationId) &&
    !context.siteId;
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader eyebrow="Restricted student services" title="Safeguarding" />
      <div className="action-row">
        <Link to="/student-services">Student services</Link>
        {caseId ? (
          <Link to="/student-services/safeguarding">Intake queue</Link>
        ) : null}
      </div>
      <WorkspaceNotice tone="attention">
        Do not delay emergency help or required reporting while using this
        application. Keep confidential information within the authorized
        safeguarding process.
      </WorkspaceNotice>
      {!authorized ? (
        <WorkspaceNotice tone="info">
          An authorized operation-level safeguarding workspace in your own
          account context is required.
        </WorkspaceNotice>
      ) : params['caseId'] ? (
        caseId && personId ? (
          <CaseWorkspace
            key={scopeKey + ':' + caseId + ':' + personId}
            operationId={operationId}
            caseId={caseId}
            personId={personId}
          />
        ) : (
          <EmptyState title="Case unavailable" />
        )
      ) : (
        <IntakeQueue key={scopeKey} operationId={operationId} />
      )}
    </PageFrame>
  );
}
