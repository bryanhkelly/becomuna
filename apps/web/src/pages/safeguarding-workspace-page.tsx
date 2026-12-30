import { Stack } from '@becomuna/brentwood';
import {
  SafeguardingWorkspacePage as SafeguardingWorkspaceView,
  type SafeguardingCaseView,
  type SafeguardingIntakeQueue,
  type SafeguardingObservation,
} from '@becomuna/brentwood/pages';
import {
  decodeUuidPathParam,
  iterateCollection,
  type paths,
} from '@becomuna/sdk';
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { RequestScope } from '../components/request-scope.js';
import { TeamSafetyAlerts } from '../components/safety-alerts.js';
import {
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { commandState, queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useUnsavedChangesRegistration } from '../lib/unsaved-changes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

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

const links = {
  studentServicesHref: '/student-services',
  intakeHref: '/student-services/safeguarding',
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

function observation(item: IntakeItem): SafeguardingObservation {
  const report = item.report;
  return {
    received: formatDateTime(item.receivedAt),
    category: textField(report, 'category'),
    source: textField(report, 'source'),
    observedAt: textField(report, 'observedAt'),
    observation: textField(report, 'observation'),
    actionTaken: textField(report, 'actionTaken'),
  };
}

const reasonRequired = (draft: { reason: string }) =>
  formErrors<{ reason: string }>({
    reason: requiredError(draft.reason.trim()),
  });

/**
 * Untriaged concerns for the operation. Each concern keeps its own rationale
 * draft; one triage command runs at a time, and its idempotency key follows
 * the concern and rationale it was sent for.
 */
function useIntakeQueue(
  operationId: string,
  requested: string | null,
): SafeguardingIntakeQueue & { found: boolean | undefined } {
  const { client, headers, scopeKey } = useScopedSdk();
  const navigate = useNavigate();
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const cursor = cursors[cursors.length - 1];
  const queue = useSdkQuery(
    scopeKey +
      ':safeguarding-intake:' +
      (requested ? `request:${requested}` : (cursor ?? 'first')),
    async (signal) => {
      const page = async (from: string | null | undefined) =>
        unwrap(
          await client.GET('/api/v1/safeguarding-intake', {
            headers,
            signal,
            params: {
              query: {
                operationId,
                limit: 30,
                ...(from ? { cursor: from } : {}),
              },
            },
          }),
        );
      if (!requested) return page(cursor);
      // The report a notification is about can be on any page of the queue.
      const all = await iterateCollection(page, { signal });
      return {
        items: all.items.filter((item) => item.reportId === requested),
        nextCursor: null,
      };
    },
  );
  const triage = useSdkMutation<{ caseId: string }>();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [active, setActive] = useState<string>();
  const [owner] = useState(() => Symbol('safeguarding-triage'));
  useUnsavedChangesRegistration(
    owner,
    Object.values(reasons).some((reason) => reason !== '') && !triage.accepted,
  );
  const items = queue.data?.items ?? [];
  const view = queryView(queue, 'Loading restricted intake.');
  return {
    found: queue.data ? items.length > 0 : undefined,
    state:
      view.kind === 'ready' ? { kind: 'ready', isEmpty: !items.length } : view,
    items: items.map((item) => {
      const subjectId = decodeUuidPathParam(
        textField(item.report, 'subjectId'),
      );
      const reason = reasons[item.reportId] ?? '';
      return {
        id: item.reportId,
        observation: observation(item),
        ...(subjectId
          ? {
              triage: {
                draft: { reason },
                onDraftChange: (next: { reason: string }) => {
                  if (triage.pending) return;
                  setReasons((current) => ({
                    ...current,
                    [item.reportId]: next.reason,
                  }));
                  if (active === item.reportId) triage.reset();
                },
                errors: reasonRequired({ reason }),
                dirty: reason !== '',
                command:
                  active === item.reportId
                    ? commandState(triage, 'Case accepted for review.')
                    : { kind: 'idle' as const },
                onSubmit: () => {
                  setActive(item.reportId);
                  void triage.execute(
                    async (idempotencyKey) =>
                      unwrap(
                        await client.POST(
                          '/api/v1/safeguarding-reports/{reportId}/triage',
                          {
                            headers,
                            params: { path: { reportId: item.reportId } },
                            body: {
                              operationId,
                              reason: reason.trim(),
                              idempotencyKey,
                            },
                          },
                        ),
                      ),
                    {
                      intent: item.reportId + ':' + reason.trim(),
                      onAccepted: (result) =>
                        void navigate(
                          '/student-services/safeguarding/' +
                            result.caseId +
                            '/' +
                            subjectId,
                        ),
                    },
                  );
                },
              },
            }
          : {}),
      };
    }),
    onRetry: () => void queue.refetch(),
    paging: {
      hasPrevious: cursors.length > 1,
      hasNext: Boolean(queue.data?.nextCursor),
      busy: queue.loading,
      onPrevious: () => setCursors((current) => current.slice(0, -1)),
      onNext: () => {
        const next = queue.data?.nextCursor;
        if (next && !cursors.includes(next)) {
          setCursors((current) => [...current, next]);
        }
      },
    },
  };
}

function useCaseWorkspace(
  operationId: string,
  caseId: string,
  personId: string,
): SafeguardingCaseView {
  const { client, headers, scopeKey } = useScopedSdk();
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
  const current = state && isCaseState(state) ? state : undefined;
  const next = current ? nextState[current] : undefined;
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
  const transition = useAdministrationForm({
    initial: { reason: '' },
    // Each recorded state starts a new decision.
    draftKey: caseId + ':' + (state ?? ''),
    validate: reasonRequired,
    submit: async (draft, idempotencyKey) => {
      if (!current || !next) throw new Error('This case cannot advance.');
      return unwrap(
        await client.POST('/api/v1/safeguarding-cases/{caseId}/transitions', {
          headers,
          params: { path: { caseId } },
          body: {
            operationId,
            expectedState: current,
            nextState: next,
            reason: draft.reason.trim(),
            idempotencyKey,
          },
        }),
      );
    },
    refresh: [records.refetch],
  });
  const view = queryView(records, 'Verifying the current case grant.');
  const linked = intake.data?.items ?? [];
  const intakeView = queryView(intake, 'Loading case-linked intake.');
  return {
    state:
      view.kind === 'ready' ? { kind: 'ready', isEmpty: !records.data } : view,
    onRetry: () => void records.refetch(),
    ...(state ? { stateLabel: state } : {}),
    ...(next ? { transition: { nextStateLabel: next, form: transition } } : {}),
    observations: {
      state:
        intakeView.kind === 'ready'
          ? { kind: 'ready', isEmpty: !linked.length }
          : intakeView,
      items: linked.map((item) => ({
        id: item.reportId,
        ...observation(item),
      })),
      onRetry: () => void intake.refetch(),
      bounded: Boolean(intake.data?.nextCursor),
    },
  };
}

function IntakeQueue({ operationId }: { operationId: string }) {
  const [params] = useSearchParams();
  const alert = params.get('alert') ?? undefined;
  const requested = params.get('request');
  const { found, ...intake } = useIntakeQueue(operationId, requested);
  return (
    <SafeguardingWorkspaceView
      frameId="main-content"
      access="authorized"
      notice={
        <Stack>
          <TeamSafetyAlerts
            key={alert ?? ''}
            operationId={operationId}
            {...(alert ? { initial: alert } : {})}
          />
          {requested ? (
            <RequestScope
              requested={requested}
              ready={found !== undefined}
              found={Boolean(found)}
              allHref="/student-services/safeguarding"
              allLabel="Show all safety reports"
            />
          ) : null}
        </Stack>
      }
      {...links}
      intake={intake}
    />
  );
}

function CaseWorkspace(props: {
  operationId: string;
  caseId: string;
  personId: string;
}) {
  return (
    <SafeguardingWorkspaceView
      frameId="main-content"
      access="authorized"
      {...links}
      caseRecord={useCaseWorkspace(
        props.operationId,
        props.caseId,
        props.personId,
      )}
    />
  );
}

export function SafeguardingWorkspacePage() {
  const { session, operationId, scopeKey } = useSession();
  const params = useParams();
  const caseId = decodeUuidPathParam(params['caseId'] ?? '');
  const personId = decodeUuidPathParam(params['personId'] ?? '');
  const authorized =
    session?.context.grantKind === 'self' &&
    session.context.representedPersonId === session.actor.personId &&
    session.workspace.capabilities.includes('write_safeguarding') &&
    Boolean(operationId) &&
    !session.workspace.siteScoped;
  if (!authorized)
    return (
      <SafeguardingWorkspaceView
        frameId="main-content"
        access="restricted"
        {...links}
      />
    );
  if (params['caseId']) {
    return caseId && personId ? (
      <CaseWorkspace
        key={scopeKey + ':' + caseId + ':' + personId}
        operationId={operationId}
        caseId={caseId}
        personId={personId}
      />
    ) : (
      <SafeguardingWorkspaceView
        frameId="main-content"
        access="authorized"
        {...links}
        caseRecord={{ state: { kind: 'ready', isEmpty: true } }}
      />
    );
  }
  return <IntakeQueue key={scopeKey} operationId={operationId} />;
}
