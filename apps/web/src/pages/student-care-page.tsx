import {
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspaceNotice,
  WorkspacePanel,
  StatusBadge,
} from '@becomuna/brentwood';
import { decodeUuidPathParam, iterateCollection } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  OperationForm,
  formText,
  type OperationField,
} from '../components/operation-form.js';
import {
  PersonalSafeguardingReports,
  SafeguardingReportForm,
} from '../components/safeguarding-report-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import {
  canReadCare,
  canWriteCare,
  careLabel,
  visibleCareRecords,
  type CareKind,
} from '../lib/student-care.js';

type Subject = { personId: string; givenName: string; familyName: string };
type Audience = 'staff' | 'learner' | 'family';

const kinds: readonly CareKind[] = [
  'support_plan',
  'health_visit',
  'safeguarding_case',
];

const observationField: OperationField = {
  name: 'observation',
  label: 'Factual observations',
  type: 'textarea',
  required: true,
  description:
    'Distinguish direct observations, disclosures and reports from findings.',
};

function requiredText(value: unknown): string {
  const text = formText(value).trim();
  if (!text) throw new Error('Complete the required fields.');
  return text;
}

function dateValue(value: unknown): string {
  const date = new Date(requiredText(value));
  if (!Number.isFinite(date.getTime()))
    throw new Error('Enter a valid date and time.');
  return date.toISOString();
}

function SafetyGuidance() {
  return (
    <WorkspaceNotice tone="attention">
      If someone is in immediate danger or needs urgent medical assistance, seek
      real-world emergency help now. Follow the institution's approved
      safeguarding and reporting procedures. Do not wait for this application, a
      supervisor, or a case acknowledgment. An internal record is not an
      external report or a determination of wrongdoing.
    </WorkspaceNotice>
  );
}

function CareCommand({
  kind,
  operationId,
  subject,
  onRecorded,
}: {
  kind: CareKind;
  operationId: string;
  subject: Subject;
  onRecorded: () => void;
}) {
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [recorded, setRecorded] = useState(false);
  const fields: readonly OperationField[] =
    kind === 'support_plan'
      ? [
          {
            name: 'focus',
            label: 'Intervention area',
            type: 'select',
            required: true,
            options: [
              { value: 'academic', label: 'Academic progress' },
              { value: 'attendance', label: 'Attendance / engagement' },
              { value: 'wellbeing', label: 'Wellbeing / general support' },
              { value: 'accessibility', label: 'Learning accessibility' },
              { value: 'other', label: 'Other' },
            ],
          },
          {
            name: 'goal',
            label: 'Support goal',
            type: 'textarea',
            required: true,
          },
          {
            name: 'strategy',
            label: 'Planned intervention',
            type: 'textarea',
            required: true,
          },
          {
            name: 'review',
            label: 'Proposed review date and time',
            type: 'datetime-local',
            required: true,
          },
        ]
      : kind === 'health_visit'
        ? [
            {
              name: 'occurredAt',
              label: 'Event date and time',
              type: 'datetime-local',
              required: true,
            },
            {
              name: 'category',
              label: 'Medical event type',
              type: 'select',
              required: true,
              options: [
                { value: 'illness', label: 'Illness / symptoms' },
                { value: 'injury', label: 'Injury' },
                { value: 'allergy', label: 'Allergy concern' },
                { value: 'other', label: 'Other medical concern' },
              ],
            },
            observationField,
            {
              name: 'action',
              label: 'Action already taken',
              type: 'textarea',
              required: true,
            },
          ]
        : [
            {
              name: 'occurredAt',
              label: 'Observed or reported date and time',
              type: 'datetime-local',
              required: true,
            },
            {
              name: 'category',
              label: 'Reported concern (not a finding)',
              type: 'select',
              required: true,
              options: [
                { value: 'bullying', label: 'Bullying / peer harm' },
                { value: 'harassment', label: 'Harassment / discrimination' },
                { value: 'violence', label: 'Threat / violence' },
                { value: 'abuse_neglect', label: 'Suspected abuse / neglect' },
                { value: 'welfare', label: 'Welfare / self-harm concern' },
                { value: 'other', label: 'Other / unsure' },
              ],
            },
            {
              name: 'source',
              label: 'Source of concern',
              type: 'select',
              required: true,
              options: [
                { value: 'observed', label: 'Direct observation' },
                { value: 'disclosed', label: 'Disclosure' },
                { value: 'reported', label: 'Third-party report' },
                { value: 'unknown', label: 'Other / unsure' },
              ],
            },
            observationField,
            {
              name: 'action',
              label: 'Immediate safety steps already taken',
              type: 'textarea',
              required: true,
            },
          ];

  return (
    <WorkspacePanel
      title={careLabel(kind)}
      description={
        kind === 'safeguarding_case'
          ? 'Only designated case owners may open a case. This does not dispatch or confirm an outside report.'
          : 'Record only necessary facts. Do not include safeguarding allegations in routine support plans.'
      }
    >
      {recorded ? (
        <WorkspaceNotice tone="success">
          The server accepted the record. This is not confirmation of a
          referral, external report, medical clearance, or follow-up.
        </WorkspaceNotice>
      ) : (
        <OperationForm
          fields={fields}
          submitLabel={
            kind === 'support_plan'
              ? 'Create support plan'
              : kind === 'health_visit'
                ? 'Record medical event'
                : 'Open restricted case'
          }
          renderResult={() => null}
          onSuccess={() => {
            setRecorded(true);
            onRecorded();
          }}
          onSubmit={async (values) => {
            const base = {
              operationId,
              personId: subject.personId,
              idempotencyKey: requiredText(values['idempotencyKey']),
            };
            if (kind === 'support_plan') {
              return unwrap(
                await client.POST('/api/v1/student-support-plans', {
                  headers,
                  body: {
                    ...base,
                    goals: {
                      focus: requiredText(values['focus']),
                      goal: requiredText(values['goal']),
                      strategy: requiredText(values['strategy']),
                      proposedReviewAt: dateValue(values['review']),
                    },
                  },
                }),
              );
            }
            if (kind === 'health_visit') {
              const occurredAt = dateValue(values['occurredAt']);
              return unwrap(
                await client.POST('/api/v1/student-health-visits', {
                  headers,
                  body: {
                    ...base,
                    occurredAt,
                    details: {
                      category: requiredText(values['category']),
                      occurredAt,
                      observation: requiredText(values['observation']),
                      actionTaken: requiredText(values['action']),
                    },
                  },
                }),
              );
            }
            return unwrap(
              await client.POST('/api/v1/student-safeguarding-cases', {
                headers,
                body: {
                  ...base,
                  details: {
                    category: requiredText(values['category']),
                    observedAt: dateValue(values['occurredAt']),
                    source: requiredText(values['source']),
                    observation: requiredText(values['observation']),
                    immediateAction: requiredText(values['action']),
                  },
                },
              }),
            );
          }}
        />
      )}
    </WorkspacePanel>
  );
}

function CareRecords({
  operationId,
  subject,
  audience,
  capabilities,
  revision,
}: {
  operationId: string;
  subject: Subject;
  audience: Audience;
  capabilities: readonly string[];
  revision: number;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const data = useSdkQuery(
    `${scopeKey}:care:${operationId}:${subject.personId}:${revision}`,
    async (signal) => {
      const response = unwrap(
        await client.GET('/api/v1/restricted-student-records', {
          headers,
          signal,
          params: { query: { operationId, personId: subject.personId } },
        }),
      );
      if (response.personId !== subject.personId) {
        throw new Error('The returned subject does not match this workspace.');
      }
      return visibleCareRecords(response.records, audience, capabilities).map(
        (record) => ({
          recordId: record.recordId,
          recordType: record.recordType,
          state: record.state,
          // Family and learner views intentionally keep internal narratives out.
          details: audience === 'staff' ? record.details : {},
        }),
      );
    },
  );
  return (
    <WorkspacePanel title="Authorized support and care records">
      {audience !== 'staff' ? (
        <p>
          Only authorized support and health record status is shown. Contact the
          designated staff member for information appropriate to share.
        </p>
      ) : null}
      <QueryState
        loading={data.loading ? 'Loading authorized records.' : undefined}
        error={data.error instanceof Error ? data.error.message : undefined}
        onRetry={() => void data.refetch()}
        isEmpty={!data.loading && data.data?.length === 0}
        empty={<EmptyState title="No visible records returned" />}
      >
        <ul className="workspace-list">
          {data.data?.map((record) => (
            <li key={record.recordId}>
              <strong>{careLabel(record.recordType)}</strong>
              <StatusBadge>{record.state}</StatusBadge>
              {audience === 'staff' &&
              record.recordType === 'safeguarding_case' &&
              canReadCare(capabilities, 'safeguarding_case') ? (
                <Link
                  to={`/student-services/safeguarding/${record.recordId}/${subject.personId}`}
                >
                  Open restricted case
                </Link>
              ) : null}
              {audience === 'staff' ? (
                <details>
                  <summary>Restricted details</summary>
                  <dl className="meta-list">
                    {Object.entries(record.details).map(([key, value]) => (
                      <div key={key}>
                        <dt>{key}</dt>
                        <dd>
                          {typeof value === 'string'
                            ? value
                            : JSON.stringify(value)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      </QueryState>
    </WorkspacePanel>
  );
}

function StaffCare({
  source,
  sourceId,
  personId,
}: {
  source: 'class' | 'session';
  sourceId: string;
  personId: string;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey, session, operationId } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const capabilities = session?.workspace.capabilities ?? [];
  const [revision, setRevision] = useState(0);
  const subjects = useSdkQuery(
    `${scopeKey}:care-subject:${source}:${sourceId}:${personId}`,
    (signal) =>
      iterateCollection<Subject>(
        async (cursor) => {
          const query = { limit: 50, ...(cursor ? { cursor } : {}) };
          if (source === 'class') {
            return unwrap(
              await client.GET('/api/v1/classes/{classId}/roster', {
                headers,
                signal,
                params: { path: { classId: sourceId }, query },
              }),
            );
          }
          return unwrap(
            await client.GET(
              '/api/v1/class-sessions/{occurrenceId}/participants',
              {
                headers,
                signal,
                params: { path: { occurrenceId: sourceId }, query },
              },
            ),
          );
        },
        { maxPages: 20, signal },
      ),
  );
  const subject = subjects.data?.items.find(
    (item) => item.personId === personId,
  );
  const writable = kinds.filter((kind) => canWriteCare(capabilities, kind));
  return (
    <QueryState
      loading={
        subjects.loading ? 'Verifying the authorized participant.' : undefined
      }
      error={
        subjects.error instanceof Error ? subjects.error.message : undefined
      }
      onRetry={() => void subjects.refetch()}
      isEmpty={!subjects.loading && !subject}
      empty={
        <EmptyState
          title="Participant unavailable"
          description="The selected person was not returned by the authorized roster."
        />
      }
    >
      {subject && operationId ? (
        <div className="page-stack">
          <h2>
            {subject.givenName} {subject.familyName}
          </h2>
          {source === 'class' && context.siteId ? (
            <WorkspaceNotice tone="info">
              For a site-scoped concern, open the session participant's support
              and safety workspace. Class-wide reporting requires an operation
              scope.
            </WorkspaceNotice>
          ) : (
            <SafeguardingReportForm
              key={scopeKey + ':' + sourceId + ':' + subject.personId}
              target={{
                operationId,
                personId: subject.personId,
                label: subject.givenName + ' ' + subject.familyName,
                contextKind: source,
                contextId: sourceId,
              }}
            />
          )}
          {writable.length === 0 ? (
            <WorkspaceNotice tone="info">
              Observation submission does not confer medical, intervention or
              safeguarding case-management authority.
            </WorkspaceNotice>
          ) : null}
          {writable.map((kind) => (
            <CareCommand
              key={kind}
              kind={kind}
              operationId={operationId}
              subject={subject}
              onRecorded={() => setRevision((current) => current + 1)}
            />
          ))}
          {kinds.some((kind) => canReadCare(capabilities, kind)) ? (
            <CareRecords
              operationId={operationId}
              subject={subject}
              audience="staff"
              capabilities={capabilities}
              revision={revision}
            />
          ) : null}
        </div>
      ) : subject ? (
        <WorkspaceNotice tone="info">
          Select an authorized operation first.
        </WorkspaceNotice>
      ) : null}
    </QueryState>
  );
}

export function StaffStudentCarePage({
  source,
}: {
  source: 'class' | 'session';
}) {
  const params = useParams();
  const sourceId = decodeUuidPathParam(
    (source === 'class' ? params['classId'] : params['occurrenceId']) ?? '',
  );
  const personId = decodeUuidPathParam(params['personId'] ?? '');
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Restricted student services"
        title="Student support and safety"
      />
      <p>
        <Link
          to={
            source === 'class' && sourceId
              ? '/teaching/classes/' + sourceId + '?view=roster'
              : sourceId
                ? '/sessions/' + sourceId
                : '/'
          }
        >
          Back to roster
        </Link>
      </p>
      <SafetyGuidance />
      {sourceId && personId ? (
        <StaffCare
          key={sourceId + ':' + personId}
          source={source}
          sourceId={sourceId}
          personId={personId}
        />
      ) : (
        <EmptyState title="Participant unavailable" />
      )}
    </PageFrame>
  );
}

export function PersonalStudentCarePage({
  family = false,
}: {
  family?: boolean;
}) {
  const { session, operationId } = useSession();
  const selected = session?.context;
  const isSelf = selected?.representedPersonId === session?.actor.personId;
  const valid = Boolean(selected && (family ? !isSelf : isSelf));
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow={family ? 'Family' : 'My Learning'}
        title="Support and wellbeing"
      />
      <p>
        <Link to={family ? '/family' : '/learning'}>
          Back to {family ? 'Family' : 'My Learning'}
        </Link>
      </p>
      <SafetyGuidance />
      <WorkspacePanel title="Get help">
        <p>
          For bullying, harassment, a medical concern or learning difficulties,
          contact a trusted adult or the designated institutional support or
          safeguarding team. Digital submission below records a concern only
          when the server confirms receipt; it does not dispatch emergency
          assistance.
        </p>
      </WorkspacePanel>
      <PersonalSafeguardingReports family={family} />
      {valid && selected && operationId ? (
        <CareRecords
          operationId={operationId}
          subject={{
            personId: selected.representedPersonId,
            givenName: selected.givenName,
            familyName: selected.familyName,
          }}
          audience={family ? 'family' : 'learner'}
          capabilities={[]}
          revision={0}
        />
      ) : (
        <WorkspaceNotice tone="info">
          Select your authorized {family ? 'dependent' : 'personal'} context and
          operation to view available record status.
        </WorkspaceNotice>
      )}
    </PageFrame>
  );
}
