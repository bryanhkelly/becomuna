import {
  Button,
  Inline,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import {
  completionPolicySummary,
  missingEvidence,
  type CompletionLearner,
  type CompletionPolicy,
} from '../lib/class-completion.js';
import { formatDateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CollectionState } from './collection-state.js';
import { formText, OperationForm } from './operation-form.js';

/** Who has completed the class, who is ready, and what the others lack.
 * The same panel serves a teacher and a registrar; the API decides whether the
 * viewer may also choose the policy and undo.
 */
export function ClassCompletionPanel({
  classId,
  onChanged,
}: {
  classId: string;
  /** Rereads the class records that show enrollment status. */
  onChanged?: () => Promise<void>;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [open, setOpen] = useState<string | null>(null);
  const [saved, setSaved] = useState('');
  const settings = useSdkQuery(
    `${scopeKey}:class:${classId}:completion`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/completion', {
          headers,
          signal,
          params: { path: { classId } },
        }),
      ),
  );
  const learners = useSdkQuery(
    `${scopeKey}:class:${classId}:completion-learners`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/completion-learners', {
              headers,
              signal,
              params: {
                path: { classId },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 10, signal },
      ),
  );
  const refresh = [
    settings.refetch,
    learners.refetch,
    ...(onChanged ? [onChanged] : []),
  ];
  const policy = settings.data?.policy ?? null;
  const canManage = settings.data?.canManage ?? false;
  const options = settings.data?.policyOptions ?? [];

  function done(message: string) {
    setSaved(message);
    setOpen(null);
  }

  return (
    <Panel
      title="Class completion"
      {...(policy ? { description: completionPolicySummary(policy) } : {})}
    >
      <CollectionState
        query={{
          data:
            settings.data && learners.data
              ? { complete: learners.data.complete }
              : undefined,
          loading: settings.loading || learners.loading,
          error: settings.error ?? learners.error,
          refetch: async () => {
            await Promise.all([settings.refetch(), learners.refetch()]);
          },
        }}
        itemCount={1}
        loadingLabel="Loading class completion."
        emptyLabel="No learners"
        incompleteLabel="More learners may exist than are shown here."
      >
        <Stack>
          {saved ? <Notice tone="success">{saved}</Notice> : null}
          {settings.data && !policy && !canManage ? (
            <Notice tone="info">
              A registrar or administrator needs to choose how this class is
              completed before completion can be recorded.
            </Notice>
          ) : null}
          {policy?.requiresFinalGrade &&
          !settings.data?.hasFinalGradeCheckpoint ? (
            <Notice tone="attention">
              This policy needs a final grade, and this class has no final grade
              checkpoint yet.
            </Notice>
          ) : null}
          {canManage && options.length === 0 ? (
            <Notice tone="info">
              No completion policy has been published for this organization.{' '}
              <Link to="/programs">
                Publish one on a program’s Completion tab
              </Link>
            </Notice>
          ) : null}
          {canManage && options.length > 0 ? (
            <OperationForm
              compact
              draftKey={policy?.policyId ?? 'none'}
              fields={[
                {
                  name: 'policyId',
                  label: 'Completion policy',
                  description:
                    'Applies to completions recorded from now on. Earlier ones keep the policy they were recorded with.',
                  required: true,
                  type: 'select',
                  initialValue: policy?.policyId ?? '',
                  options: [
                    ...(policy &&
                    !options.some((item) => item.policyId === policy.policyId)
                      ? [policy]
                      : []),
                    ...options,
                  ].map((item) => ({
                    value: item.policyId,
                    label: `${item.code}, revision ${item.revision}: ${completionPolicySummary(item)}`,
                  })),
                },
              ]}
              submitLabel={policy ? 'Change policy' : 'Use this policy'}
              onSubmit={async (values) =>
                unwrap(
                  await client.POST(
                    '/api/v1/classes/{classId}/completion-policy-adoptions',
                    {
                      headers,
                      params: { path: { classId } },
                      body: {
                        policyId: formText(values['policyId']),
                        idempotencyKey: formText(values['idempotencyKey']),
                      },
                    },
                  ),
                )
              }
              onSuccess={() => done('The completion policy is saved.')}
              refresh={refresh}
            />
          ) : null}
          <RecordList
            label="Learners"
            headingLevel="h3"
            presentation="plain"
            empty="No learners to show"
          >
            {(learners.data?.items ?? []).map((learner) => (
              <LearnerRow
                key={learner.classEnrollmentId}
                classId={classId}
                learner={learner}
                policy={policy}
                canManage={canManage}
                open={open === learner.classEnrollmentId}
                onOpenChange={(next) => {
                  setSaved('');
                  setOpen(next ? learner.classEnrollmentId : null);
                }}
                onDone={done}
                refresh={refresh}
              />
            ))}
          </RecordList>
        </Stack>
      </CollectionState>
    </Panel>
  );
}

function LearnerRow({
  classId,
  learner,
  policy,
  canManage,
  open,
  onOpenChange,
  onDone,
  refresh,
}: {
  classId: string;
  learner: CompletionLearner;
  policy: CompletionPolicy | null;
  canManage: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: (message: string) => void;
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const name = `${learner.givenName} ${learner.familyName}`;
  const { completion } = learner;
  const missing = policy ? missingEvidence(learner, policy) : [];
  const enrolled =
    learner.state === 'active' || (canManage && learner.state === 'completed');
  const ready =
    !completion && policy !== null && enrolled && missing.length === 0;
  const canUndo = canManage && completion !== null && !completion.awardActive;
  const status = completion
    ? { label: 'Completed', tone: 'success' as const }
    : !enrolled
      ? { label: learner.state.replaceAll('_', ' '), tone: 'neutral' as const }
      : ready
        ? { label: 'Ready', tone: 'info' as const }
        : { label: 'Not ready', tone: 'neutral' as const };
  const detail = completion
    ? `Recorded ${formatDateTime(completion.completedAt)}`
    : [
        ...(enrolled && missing.length
          ? [`Missing: ${missing.join('; ')}`]
          : []),
        ...(learner.reversedAt
          ? [
              `Completion undone ${formatDateTime(learner.reversedAt)}${learner.reversalReason ? `: ${learner.reversalReason}` : ''}`,
            ]
          : []),
      ].join('. ');
  return (
    <RecordRow
      title={name}
      detail={detail || undefined}
      status={
        policy || completion ? (
          <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
        ) : undefined
      }
      actions={
        ready || canUndo ? (
          <Button
            size="sm"
            variant="secondary"
            aria-expanded={open}
            aria-label={
              open
                ? `Cancel for ${name}`
                : ready
                  ? `Record completion for ${name}`
                  : `Undo completion for ${name}`
            }
            onClick={() => onOpenChange(!open)}
          >
            {open ? 'Cancel' : ready ? 'Record completion' : 'Undo'}
          </Button>
        ) : undefined
      }
    >
      {canManage && completion?.awardActive ? (
        <Inline>
          <span>A certificate or badge relies on this completion.</span>
          <Link to={`/classes/${classId}/credentials`}>
            Revoke it before undoing
          </Link>
        </Inline>
      ) : null}
      {open && ready && policy ? (
        <Stack>
          <p>
            {canManage
              ? `This records that ${name} has completed the class. You can undo it later with a reason.`
              : `This records that ${name} has completed the class. Only a registrar or administrator can undo it.`}
          </p>
          <OperationForm
            compact
            fields={[]}
            submitLabel="Confirm completion"
            onSubmit={async (values: Record<string, unknown>) =>
              unwrap(
                await client.POST(
                  '/api/v1/class-enrollments/{classEnrollmentId}/completion',
                  {
                    headers,
                    params: {
                      path: { classEnrollmentId: learner.classEnrollmentId },
                    },
                    body: {
                      policyId: policy.policyId,
                      result: {},
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  },
                ),
              )
            }
            onSuccess={() => onDone(`Completion recorded for ${name}.`)}
            refresh={refresh}
          />
        </Stack>
      ) : null}
      {open && canUndo && completion ? (
        <OperationForm
          compact
          fields={[
            {
              name: 'reason',
              label: 'Reason for undoing',
              description: `${name} returns to the class as an active learner. The original record and your reason are kept.`,
              type: 'textarea',
              required: true,
            },
          ]}
          submitLabel="Undo completion"
          submitTone="danger"
          onSubmit={async (values) =>
            unwrap(
              await client.POST(
                '/api/v1/class-enrollments/{classEnrollmentId}/completion-reversal',
                {
                  headers,
                  params: {
                    path: { classEnrollmentId: learner.classEnrollmentId },
                  },
                  body: {
                    outcomeId: completion.outcomeId,
                    reason: formText(values['reason']).trim(),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                },
              ),
            )
          }
          onSuccess={() => onDone(`Completion undone for ${name}.`)}
          refresh={refresh}
        />
      ) : null}
    </RecordRow>
  );
}
