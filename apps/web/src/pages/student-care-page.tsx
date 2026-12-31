import { momentOfInput } from '../lib/calendar-time.js';
import { type QueryViewState } from '@becomuna/brentwood';
import {
  PersonalStudentCarePage as PersonalStudentCareView,
  StaffStudentCarePage as StaffStudentCareView,
  type StudentCareRecords,
  type StudentConcernCaseDraft,
  type StudentHealthEventDraft,
  type StudentSupportPlanDraft,
} from '@becomuna/brentwood/pages';
import { decodeUuidPathParam, iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  PersonalCareReporting,
  StaffCareReporting,
} from '../components/care-reporting.js';
import {
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { familyPath } from '../lib/family.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import {
  canReadCare,
  canWriteCare,
  careLabel,
  careRecordHref,
  visibleCareRecords,
  type CareKind,
} from '../lib/student-care.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type Subject = { personId: string; givenName: string; familyName: string };
type Audience = 'staff' | 'learner' | 'family';

const kinds: readonly CareKind[] = [
  'support_plan',
  'health_visit',
  'safeguarding_case',
];

const recordedNotice =
  'Saved. This does not send a referral, an outside report or a medical clearance, or arrange a follow-up.';

/** Said to staff, who otherwise could not know what the family hears. */
const healthNotice =
  'Saved. Guardians with health access are normally told that a visit was recorded, not what it says. Call the family if it is urgent. This does not send a medical clearance or arrange a follow-up.';

function requiredText(value: string): string {
  const text = value.trim();
  if (!text) throw new Error('Complete the required fields.');
  return text;
}

function dateValue(value: string): string {
  const date = momentOfInput(requiredText(value));
  if (!date) throw new Error('Enter a valid date and time.');
  return date.toISOString();
}

/** Every field is required, as the former operation forms declared them. */
function requiredFields<D extends Record<string, string>>(draft: D) {
  return formErrors<D>(
    Object.fromEntries(
      Object.entries(draft).map(([key, value]) => [
        key,
        requiredError(value.trim()),
      ]),
    ) as Record<keyof D & string, string | undefined>,
  );
}

/** Authorized care records for one subject, filtered for the audience. */
function useCareRecords({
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
}): StudentCareRecords {
  const { client, headers, scopeKey } = useScopedSdk();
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
  const view = queryView(data, 'Loading records.');
  const records = data.data ?? [];
  return {
    state:
      view.kind === 'ready'
        ? { kind: 'ready', isEmpty: !records.length }
        : view,
    items: records.map((record) => {
      const caseHref =
        audience === 'staff'
          ? careRecordHref(record, subject.personId, capabilities)
          : undefined;
      return {
        id: record.recordId,
        typeLabel: careLabel(record.recordType),
        stateLabel: record.state,
        ...(caseHref ? { caseHref } : {}),
        ...(audience === 'staff'
          ? {
              details: Object.entries(record.details).map(([label, value]) => ({
                label,
                value:
                  typeof value === 'string' ? value : JSON.stringify(value),
              })),
            }
          : {}),
      };
    }),
    onRetry: () => void data.refetch(),
  };
}

type StaffCareProps = {
  source: 'class' | 'session';
  backHref: string;
  participant: { state: QueryViewState; onRetry?: () => void };
  subject: Subject;
  operationId: string;
  sourceId: string;
};

/** Staff who may read a care record kind also see the subject's records. */
function StaffCareWithRecords(props: StaffCareProps) {
  const { session } = useScopedSdk();
  // A recorded command reads the subject's records again.
  const [revision, setRevision] = useState(0);
  const records = useCareRecords({
    operationId: props.operationId,
    subject: props.subject,
    audience: 'staff',
    capabilities: session?.workspace.capabilities ?? [],
    revision,
  });
  return (
    <StaffCareView
      {...props}
      records={records}
      onRecorded={() => setRevision((current) => current + 1)}
    />
  );
}

function StaffCareView({
  source,
  backHref,
  participant,
  subject,
  operationId,
  sourceId,
  records,
  onRecorded = () => {},
}: StaffCareProps & {
  records?: StudentCareRecords;
  onRecorded?: () => void;
}) {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const capabilities = session?.workspace.capabilities ?? [];
  const personId = subject.personId;
  const recorded = onRecorded;
  const base = (idempotencyKey: string) => ({
    operationId,
    personId,
    idempotencyKey,
  });
  const supportPlan = useAdministrationForm<StudentSupportPlanDraft>({
    initial: { focus: '', goal: '', strategy: '', review: '' },
    validate: requiredFields,
    accepted: recordedNotice,
    onAccepted: recorded,
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST('/api/v1/student-support-plans', {
          headers,
          body: {
            ...base(idempotencyKey),
            goals: {
              focus: requiredText(draft.focus),
              goal: requiredText(draft.goal),
              strategy: requiredText(draft.strategy),
              proposedReviewAt: dateValue(draft.review),
            },
          },
        }),
      ),
  });
  const healthEvent = useAdministrationForm<StudentHealthEventDraft>({
    initial: { occurredAt: '', category: '', observation: '', action: '' },
    validate: requiredFields,
    accepted: healthNotice,
    onAccepted: recorded,
    submit: async (draft, idempotencyKey) => {
      const occurredAt = dateValue(draft.occurredAt);
      return unwrap(
        await client.POST('/api/v1/student-health-visits', {
          headers,
          body: {
            ...base(idempotencyKey),
            occurredAt,
            details: {
              category: requiredText(draft.category),
              occurredAt,
              observation: requiredText(draft.observation),
              actionTaken: requiredText(draft.action),
            },
          },
        }),
      );
    },
  });
  const safeguardingCase = useAdministrationForm<StudentConcernCaseDraft>({
    initial: {
      occurredAt: '',
      category: '',
      source: '',
      observation: '',
      action: '',
    },
    validate: requiredFields,
    accepted: recordedNotice,
    onAccepted: recorded,
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST('/api/v1/student-safeguarding-cases', {
          headers,
          body: {
            ...base(idempotencyKey),
            details: {
              category: requiredText(draft.category),
              observedAt: dateValue(draft.occurredAt),
              source: requiredText(draft.source),
              observation: requiredText(draft.observation),
              immediateAction: requiredText(draft.action),
            },
          },
        }),
      ),
  });
  const commands = {
    ...(canWriteCare(capabilities, 'support_plan') ? { supportPlan } : {}),
    ...(canWriteCare(capabilities, 'health_visit') ? { healthEvent } : {}),
    ...(canWriteCare(capabilities, 'safeguarding_case')
      ? { safeguardingCase }
      : {}),
  };
  const siteScopedClass = source === 'class' && session?.workspace.siteScoped;
  return (
    <StaffStudentCareView
      frameId="main-content"
      backHref={backHref}
      participant={{
        ...participant,
        name: subject.givenName + ' ' + subject.familyName,
      }}
      reporting={siteScopedClass ? 'session-only' : 'report'}
      {...(!siteScopedClass
        ? {
            safetyReport: (
              <StaffCareReporting
                key={scopeKey + ':' + sourceId + ':' + subject.personId}
                target={{
                  operationId,
                  personId: subject.personId,
                  label: subject.givenName + ' ' + subject.familyName,
                  contextKind: source,
                  contextId: sourceId,
                }}
              />
            ),
          }
        : {})}
      commands={commands}
      {...(records ? { records } : {})}
    />
  );
}

function StaffCare({
  source,
  sourceId,
  personId,
  backHref,
}: {
  source: 'class' | 'session';
  sourceId: string;
  personId: string;
  backHref: string;
}) {
  const { client, headers, scopeKey, operationId, session } = useScopedSdk();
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
  const participant = {
    state: queryView(subjects, 'Checking who this is about.'),
    onRetry: () => void subjects.refetch(),
  };
  if (!subject || !operationId) {
    return (
      <StaffStudentCareView
        frameId="main-content"
        backHref={backHref}
        participant={{
          ...participant,
          ...(subject
            ? { name: subject.givenName + ' ' + subject.familyName }
            : {}),
        }}
        operationRequired={Boolean(subject)}
      />
    );
  }
  const props = {
    source,
    sourceId,
    backHref,
    subject,
    operationId,
    participant,
  };
  const capabilities = session?.workspace.capabilities ?? [];
  return kinds.some((kind) => canReadCare(capabilities, kind)) ? (
    <StaffCareWithRecords {...props} />
  ) : (
    <StaffCareView {...props} />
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
  const backHref =
    source === 'class' && sourceId
      ? '/teaching/classes/' + sourceId + '?view=roster'
      : sourceId
        ? '/sessions/' + sourceId
        : '/';
  return sourceId && personId ? (
    <StaffCare
      key={sourceId + ':' + personId}
      source={source}
      sourceId={sourceId}
      personId={personId}
      backHref={backHref}
    />
  ) : (
    <StaffStudentCareView
      frameId="main-content"
      backHref={backHref}
      participant={{ state: { kind: 'ready' } }}
    />
  );
}

function PersonalCareRecords({
  family,
  operationId,
  subject,
}: {
  family: boolean;
  operationId: string;
  subject: Subject;
}) {
  const records = useCareRecords({
    operationId,
    subject,
    audience: family ? 'family' : 'learner',
    capabilities: [],
    revision: 0,
  });
  return <PersonalCare family={family} records={records} />;
}

function PersonalCare({
  family,
  records,
}: {
  family: boolean;
  records?: StudentCareRecords;
}) {
  const [params] = useSearchParams();
  // My Family opens this page for a child, and the way back returns there.
  const backHref = family
    ? familyPath(params.get('learnerId') ?? undefined)
    : '/learning';
  return (
    <PersonalStudentCareView
      frameId="main-content"
      audience={family ? 'family' : 'learner'}
      backHref={backHref}
      safetyReport={<PersonalCareReporting family={family} />}
      {...(records ? { records } : {})}
    />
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
  return valid && selected && operationId ? (
    <PersonalCareRecords
      family={family}
      operationId={operationId}
      subject={{
        personId: selected.representedPersonId,
        givenName: selected.givenName,
        familyName: selected.familyName,
      }}
    />
  ) : (
    <PersonalCare family={family} />
  );
}
