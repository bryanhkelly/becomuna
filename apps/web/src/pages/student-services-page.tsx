import {
  StudentServicesPage as StudentServicesView,
  type RestrictedRecordLookup,
} from '@becomuna/brentwood/pages';
import { Inline, Link } from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState, type ReactNode } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { OperationReceipt } from '../components/operation-receipt.js';
import { PersonSelector } from '../components/record-selectors.js';
import {
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { BehaviorIncidents } from '../components/behavior-incidents.js';
import { CustodyHolds } from '../components/custody-holds.js';
import { StudentHealth } from '../components/student-health.js';
import {
  behaviorPath,
  healthRecordsPath,
} from '../lib/student-care-records.js';
import { dailyAgenda, localDayRange } from '../lib/daily-agenda.js';
import {
  approvedCollectors,
  listedChoices,
  presentChildren,
} from '../lib/listed-choices.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { custodyHoldsPath } from '../lib/child-release.js';
import { SupportWorkspace } from '../components/student-support/support-workspace.js';
import {
  enrollmentQueuePath,
  reviewsHealth,
} from '../lib/enrollment-queues.js';
import {
  canManageSupport,
  canReadSupport,
  learnerSupportPath,
  supportCaseloadPath,
} from '../lib/student-support.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

function objectValue(value: string, label: string): Record<string, unknown> {
  const text = value.trim();
  if (!text) throw new Error(`${label} must be a JSON object.`);
  const parsed: unknown = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return parsed as Record<string, unknown>;
}

/** Required-field messages for the listed fields, as the former operation forms gave them. */
function required<D extends Record<string, string>>(
  ...keys: readonly (keyof D & string)[]
) {
  return (draft: D) =>
    formErrors<D>(
      Object.fromEntries(
        keys.map((key) => [key, requiredError((draft[key] ?? '').trim())]),
      ) as Record<keyof D & string, string | undefined>,
    );
}

type RestrictedRecordResult = {
  personId: string;
  records: {
    recordType: string;
    recordId: string;
    state: string;
    details: Record<string, unknown>;
  }[];
};

function detailText(detail: unknown): string {
  return typeof detail === 'string' || typeof detail === 'number'
    ? String(detail)
    : detail === null
      ? 'Not provided'
      : JSON.stringify(detail);
}

function lookupResult(
  value: RestrictedRecordResult,
  capabilities: readonly string[],
): RestrictedRecordLookup {
  return {
    subjectLabel: value.personId,
    records: value.records.map((record) => ({
      id: record.recordId,
      typeLabel: record.recordType,
      stateLabel: record.state,
      ...(record.recordType === 'safeguarding_case'
        ? {
            caseHref: `/student-services/safeguarding/${record.recordId}/${value.personId}`,
          }
        : record.recordType === 'support_plan' && canReadSupport(capabilities)
          ? { caseHref: learnerSupportPath(value.personId, record.recordId) }
          : {}),
      details: Object.entries(record.details).map(([label, detail]) => ({
        label,
        value: detailText(detail),
      })),
    })),
  };
}

/** One command's accepted result, kept to show its receipt. */
function useReceipt() {
  const [result, setResult] = useState<unknown>();
  const receipt: ReactNode =
    result === undefined ? undefined : <OperationReceipt result={result} />;
  return { receipt, onAccepted: (value: unknown) => setResult(value) };
}

export function StudentServicesPage() {
  const { session } = useScopedSdk();
  const [params] = useSearchParams();
  const operationId = session?.workspace.operationId || '';
  const capabilities = session?.workspace.capabilities ?? [];
  const canPickup = capabilities.includes('write_presence');
  const canRead = capabilities.some((capability) =>
    /^(read|write)_(custody_status|safeguarding|student_health|student_support)$/.test(
      capability,
    ),
  );
  // The support caseload, one learner's support or the custody holds, in
  // place of the commands.
  if (params.get('section') === 'support') return <SupportWorkspace />;
  if (params.get('section') === 'custody-holds') return <CustodyHolds />;
  if (params.get('section') === 'behavior') return <BehaviorIncidents />;
  if (params.get('section') === 'health') return <StudentHealth />;
  if (!operationId || (!canRead && !canPickup)) {
    return <StudentServicesView frameId="main-content" access="unavailable" />;
  }
  return <StudentServices operationId={operationId} canRead={canRead} />;
}

function StudentServices({
  operationId,
  canRead,
}: {
  operationId: string;
  canRead: boolean;
}) {
  const { client, session, headers, scopeKey } = useScopedSdk();
  const organizationId = session?.workspace.organizationId || '';
  const capabilities = session?.workspace.capabilities ?? [];
  const canSupport = capabilities.includes('write_student_support');
  const canHealth = capabilities.includes('write_student_health');
  const canSafeguard = capabilities.includes('write_safeguarding');
  const canPickup = capabilities.includes('write_presence');

  const readsBehavior = capabilities.includes('read_student_support');
  const readsHealth = capabilities.includes('read_student_health');

  const [lookup, setLookup] = useState<RestrictedRecordLookup>();
  const recordLookup = useAdministrationForm({
    initial: { personId: '' },
    validate: required('personId'),
    accepted: 'Read complete.',
    submit: async (draft) =>
      unwrap(
        await client.GET('/api/v1/restricted-student-records', {
          headers,
          params: { query: { operationId, personId: draft.personId.trim() } },
        }),
      ),
    onAccepted: (result) => setLookup(lookupResult(result, capabilities)),
  });
  const supportReceipt = useReceipt();
  const supportPlan = useAdministrationForm({
    initial: { personId: '', goals: '{}' },
    validate: required('personId', 'goals'),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST('/api/v1/student-support-plans', {
          headers,
          body: {
            operationId,
            personId: draft.personId.trim(),
            goals: objectValue(draft.goals, 'Goals'),
            idempotencyKey,
          },
        }),
      ),
    onAccepted: supportReceipt.onAccepted,
  });
  const healthReceipt = useReceipt();
  const healthVisit = useAdministrationForm({
    initial: { personId: '', occurredAt: '', details: '{}' },
    validate: required('personId', 'occurredAt', 'details'),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST('/api/v1/student-health-visits', {
          headers,
          body: {
            operationId,
            personId: draft.personId.trim(),
            occurredAt: draft.occurredAt.trim(),
            details: objectValue(draft.details, 'Health visit details'),
            idempotencyKey,
          },
        }),
      ),
    onAccepted: healthReceipt.onAccepted,
  });
  const custodyReceipt = useReceipt();
  const custodyHold = useAdministrationForm({
    initial: { personId: '', reason: '', validFrom: '', validTo: '' },
    validate: required('personId', 'reason', 'validFrom'),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST('/api/v1/student-custody-holds', {
          headers,
          body: {
            operationId,
            personId: draft.personId.trim(),
            reason: draft.reason.trim(),
            validFrom: draft.validFrom.trim(),
            ...(draft.validTo.trim() ? { validTo: draft.validTo.trim() } : {}),
            idempotencyKey,
          },
        }),
      ),
    onAccepted: custodyReceipt.onAccepted,
  });
  const caseReceipt = useReceipt();
  const safeguardingCase = useAdministrationForm({
    initial: { personId: '', details: '{}' },
    validate: required('personId', 'details'),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST('/api/v1/student-safeguarding-cases', {
          headers,
          body: {
            operationId,
            personId: draft.personId.trim(),
            details: objectValue(draft.details, 'Case details'),
            idempotencyKey,
          },
        }),
      ),
    onAccepted: caseReceipt.onAccepted,
  });
  const pickupReceipt = useReceipt();
  // Children signed in to the rooms this person supervises today.
  const rooms = useOptionalSdkQuery(
    canPickup,
    `${scopeKey}:pickup-rooms:${operationId}`,
    async (signal) => {
      const duties = await iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/supervision-assignments', {
              headers,
              signal,
              params: { query: { limit: 99, ...(cursor ? { cursor } : {}) } },
            }),
          ),
        { maxPages: 4, signal },
      );
      const today = dailyAgenda(duties.items, localDayRange(new Date())).filter(
        (duty) => !duty.releasedAt && duty.operationId === operationId,
      );
      const blocks = new Map(today.map((duty) => [duty.blockId, duty]));
      return Promise.all(
        [...blocks.values()].map(async ({ blockId, spaceName }) => {
          const roster = await iterateCollection(
            async (cursor) =>
              unwrap(
                await client.GET(
                  '/api/v1/supervision-blocks/{blockId}/presence/roster',
                  {
                    headers,
                    signal,
                    params: {
                      path: { blockId },
                      query: { limit: 99, ...(cursor ? { cursor } : {}) },
                    },
                  },
                ),
              ),
            { maxPages: 20, signal },
          );
          return { spaceName, learners: roster.items };
        }),
      );
    },
  );
  const pickupDecision = useAdministrationForm({
    initial: { presenceId: '', collectorId: '' },
    validate: required('presenceId', 'collectorId'),
    submit: async (draft, idempotencyKey) => {
      if (
        !collectorChoices.some(
          (adult) => !adult.disabled && adult.value === draft.collectorId,
        )
      )
        throw new Error('Choose one of the adults listed for this child.');
      return unwrap(
        await client.POST('/api/v1/pickup-decisions', {
          headers,
          body: {
            presenceId: draft.presenceId,
            collectorId: draft.collectorId,
            idempotencyKey,
          },
        }),
      );
    },
    onAccepted: pickupReceipt.onAccepted,
    refresh: [rooms.refetch],
  });
  const presenceId = pickupDecision.draft.presenceId;
  // Only the adults the server says may collect the chosen child.
  const collectors = useOptionalSdkQuery(
    canPickup && Boolean(presenceId),
    `${scopeKey}:pickup-collectors:${presenceId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/room-presence/{presenceId}/release-collectors',
          {
            headers,
            signal,
            params: { path: { presenceId } },
          },
        ),
      ),
  );
  const collectorChoices = presenceId
    ? listedChoices(collectors, ({ items }) => approvedCollectors(items))
    : [];
  const withReceipt = <T extends object>(form: T, receipt: ReactNode) =>
    receipt === undefined ? form : { ...form, receipt };

  return (
    <StudentServicesView
      frameId="main-content"
      access="operational"
      {...(canManageSupport(capabilities) ||
      reviewsHealth(capabilities) ||
      readsBehavior ||
      readsHealth ||
      canSafeguard
        ? {
            notice: (
              <Inline>
                {canManageSupport(capabilities) ? (
                  <Link asChild>
                    <RouterLink to={supportCaseloadPath}>
                      Support caseload
                    </RouterLink>
                  </Link>
                ) : null}
                {readsBehavior ? (
                  <Link asChild>
                    <RouterLink to={behaviorPath}>Behavior</RouterLink>
                  </Link>
                ) : null}
                {readsHealth ? (
                  <Link asChild>
                    <RouterLink to={healthRecordsPath}>
                      Health records
                    </RouterLink>
                  </Link>
                ) : null}
                {reviewsHealth(capabilities) ? (
                  <Link asChild>
                    <RouterLink to={enrollmentQueuePath('health')}>
                      Health updates to review
                    </RouterLink>
                  </Link>
                ) : null}
                {canSafeguard ? (
                  <Link asChild>
                    <RouterLink to={custodyHoldsPath}>Custody holds</RouterLink>
                  </Link>
                ) : null}
              </Inline>
            ),
          }
        : {})}
      {...(canSafeguard
        ? { safeguardingHref: '/student-services/safeguarding' }
        : {})}
      renderStudentPicker={({ id, value, onChange, disabled, required }) => (
        <PersonSelector
          id={id}
          value={value}
          onChange={onChange}
          disabled={disabled}
          required={required}
          organizationId={organizationId}
        />
      )}
      commands={{
        ...(canRead
          ? {
              recordLookup: {
                ...recordLookup,
                ...(lookup && recordLookup.command.kind === 'accepted'
                  ? { result: lookup }
                  : {}),
              },
            }
          : {}),
        ...(canSupport
          ? { supportPlan: withReceipt(supportPlan, supportReceipt.receipt) }
          : {}),
        ...(canHealth
          ? { healthVisit: withReceipt(healthVisit, healthReceipt.receipt) }
          : {}),
        ...(canSafeguard
          ? {
              custodyHold: withReceipt(custodyHold, custodyReceipt.receipt),
              safeguardingCase: withReceipt(
                safeguardingCase,
                caseReceipt.receipt,
              ),
            }
          : {}),
        ...(canPickup
          ? {
              pickupDecision: withReceipt(
                {
                  ...pickupDecision,
                  onDraftChange: (draft: typeof pickupDecision.draft) =>
                    pickupDecision.onDraftChange(
                      draft.presenceId === presenceId
                        ? draft
                        : { ...draft, collectorId: '' },
                    ),
                  choices: {
                    presenceId: listedChoices(
                      rooms,
                      presentChildren,
                      'No children are signed in to a room you supervise today.',
                    ),
                    collectorId: collectorChoices,
                  },
                },
                pickupReceipt.receipt,
              ),
            }
          : {}),
      }}
    />
  );
}
