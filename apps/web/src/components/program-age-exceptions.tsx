import {
  ActionFooter,
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Panel,
  RecordFacts,
  Stack,
  StatusBadge,
  Textarea,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { requestStatus } from '../lib/request-status.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useCommandConfirmation } from './command-confirmation.js';
import { PersonSelector, ScopeSelector } from './record-selectors.js';

const listPath =
  '/api/v1/organizations/{organizationId}/program-age-exceptions' as const;
const decisionPath =
  '/api/v1/organizations/{organizationId}/program-age-exceptions/{exceptionId}/decision' as const;
type AgeException =
  paths[typeof listPath]['get']['responses'][200]['content']['application/json']['items'][number];
type Decision = 'approve' | 'decline' | 'revoke';

const columns: DirectoryColumn<AgeException>[] = [
  { id: 'learner', title: 'Learner', render: (item) => item.personName },
  { id: 'class', title: 'Class', render: (item) => item.classTitle },
  { id: 'program', title: 'Program', render: (item) => item.programTitle },
  { id: 'reason', title: 'Reason', render: (item) => item.reason },
  {
    id: 'state',
    title: 'Status',
    render: (item) => {
      const status = requestStatus(item.state);
      return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
    },
  },
  {
    id: 'requested',
    title: 'Requested',
    render: (item) => formatDateTime(item.requestedAt),
  },
  {
    id: 'decided',
    title: 'Decided',
    render: (item) =>
      item.decidedAt
        ? [formatDateTime(item.decidedAt), item.decisionNote]
            .filter(Boolean)
            .join('. ')
        : 'Not decided',
  },
];

const decisionCopy: Record<
  Decision,
  { label: string; title: string; description: string; accepted: string }
> = {
  approve: {
    label: 'Approve',
    title: 'Approve the age exception',
    description:
      'The learner can be enrolled in this class although their age is outside the program’s ages.',
    accepted: 'Exception approved. The learner can now be enrolled.',
  },
  decline: {
    label: 'Decline',
    title: 'Decline the age exception',
    description: 'The learner stays outside the program’s ages for this class.',
    accepted: 'Exception declined.',
  },
  revoke: {
    label: 'Withdraw approval',
    title: 'Withdraw the approval',
    description:
      'New enrollments will be refused. An enrollment already made is not ended.',
    accepted: 'Approval withdrawn.',
  },
};

/**
 * Age exceptions for programs that allow them: one learner in one class.
 * Enrollment staff request one with a reason; people who manage the
 * class's site or the organization approve, decline or revoke it. The
 * database decides who may do which.
 */
export function ProgramAgeExceptions() {
  const { session, scopeKey } = useScopedSdk();
  const workspace = session?.workspace;
  const capabilities = workspace?.capabilities ?? [];
  const organizationId = workspace?.organizationId ?? '';
  if (
    workspace?.state !== 'resolved' ||
    !organizationId ||
    !(
      capabilities.includes('write_enrollment') ||
      capabilities.includes('manage_organization')
    )
  )
    return null;
  // Enrollment staff and organization-wide administrators request; a
  // site's managers only decide.
  const mayRequest =
    capabilities.includes('write_enrollment') ||
    (capabilities.includes('manage_organization') && !workspace.siteScoped);
  return (
    <AgeExceptions
      key={`${scopeKey}:${organizationId}`}
      organizationId={organizationId}
      mayRequest={mayRequest}
    />
  );
}

function AgeExceptions({
  organizationId,
  mayRequest,
}: {
  organizationId: string;
  mayRequest: boolean;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const path = { organizationId };
  const query = useSdkQuery(
    `${scopeKey}:program-age-exceptions:${organizationId}`,
    async (signal) =>
      unwrap(await client.GET(listPath, { headers, params: { path }, signal })),
  );
  const refresh = () => query.refetch();
  const command = useCommandConfirmation();
  const [classId, setClassId] = useState('');
  const [personId, setPersonId] = useState('');
  const [reason, setReason] = useState('');
  const trimmed = reason.trim();
  const reasonError =
    trimmed.length > 1000 ? 'Use 1000 characters or fewer.' : undefined;
  const ready = Boolean(classId && personId && trimmed && !reasonError);

  const decide = (item: AgeException, decision: Decision) => {
    const copy = decisionCopy[decision];
    let note = '';
    command.open({
      title: copy.title,
      description: copy.description,
      confirmLabel: copy.label,
      destructive: decision !== 'approve',
      accepted: copy.accepted,
      run: async (idempotencyKey) =>
        unwrap(
          await client.POST(decisionPath, {
            headers,
            params: { path: { ...path, exceptionId: item.id } },
            body: {
              expectedRevision: item.revision,
              decision,
              note: note.trim() || null,
              idempotencyKey,
            },
          }),
        ),
      refresh: [refresh],
      children: (
        <Stack>
          <RecordFacts
            items={[
              { label: 'Learner', value: item.personName },
              { label: 'Class', value: item.classTitle },
              { label: 'Asked', value: formatDateTime(item.requestedAt) },
              { label: 'Why', value: item.reason },
            ]}
          />
          <Field label="Reason for your decision (optional)">
            <Textarea
              rows={2}
              maxLength={1000}
              onChange={(event) => {
                note = event.target.value;
              }}
            />
          </Field>
        </Stack>
      ),
    });
  };

  return (
    <Panel
      title="Age exceptions"
      description="For programs that allow them: one learner in one class whose age is outside the program's ages. Someone who manages the class's site decides."
    >
      <Stack>
        <DirectoryTable
          label="Age exceptions"
          caption="Requests you can make or decide, waiting ones first."
          rows={query.error ? [] : (query.data?.items ?? [])}
          columns={columns}
          rowKey={(item) => item.id}
          rowLabel={(item) => `${item.personName} in ${item.classTitle}`}
          loading={query.loading ? 'Loading age exceptions.' : false}
          {...(query.error
            ? { error: 'Age exceptions could not be loaded.' }
            : {})}
          onRetry={() => void refresh().catch(() => undefined)}
          rowActions={[
            {
              id: 'approve',
              label: 'Approve',
              allowed: (item) => item.mayDecide && item.state === 'requested',
              onClick: (item) => decide(item, 'approve'),
            },
            {
              id: 'decline',
              label: 'Decline',
              destructive: true,
              allowed: (item) => item.mayDecide && item.state === 'requested',
              onClick: (item) => decide(item, 'decline'),
            },
            {
              id: 'revoke',
              label: 'Withdraw approval',
              destructive: true,
              allowed: (item) => item.mayDecide && item.state === 'approved',
              onClick: (item) => decide(item, 'revoke'),
            },
          ]}
          empty={<EmptyState title="No age exceptions" kind="records" />}
        />
        {mayRequest ? (
          <>
            <Field label="Class" required>
              <ScopeSelector
                id="age-exception-class"
                value={classId}
                onChange={setClassId}
                disabled={command.pending}
                organizationId={organizationId}
                scopeKind="class"
                required
              />
            </Field>
            <Field label="Learner" required>
              <PersonSelector
                id="age-exception-learner"
                value={personId}
                onChange={setPersonId}
                disabled={command.pending}
                organizationId={organizationId}
                required
              />
            </Field>
            <Field
              label="Why an exception"
              required
              {...(reasonError ? { error: reasonError } : {})}
            >
              <Textarea
                id="age-exception-reason"
                value={reason}
                rows={3}
                disabled={command.pending}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
            <ActionFooter>
              <Button
                type="button"
                variant="secondary"
                disabled={!ready || command.pending}
                onClick={() =>
                  command.open({
                    title: 'Request an age exception',
                    description:
                      'Someone who manages the class’s site decides. The learner can be enrolled once it is approved.',
                    confirmLabel: 'Request exception',
                    accepted: 'Exception requested.',
                    run: async (idempotencyKey) => {
                      const saved = unwrap(
                        await client.POST(listPath, {
                          headers,
                          params: { path },
                          body: {
                            classId,
                            personId,
                            reason: trimmed,
                            idempotencyKey,
                          },
                        }),
                      );
                      setClassId('');
                      setPersonId('');
                      setReason('');
                      return saved;
                    },
                    refresh: [refresh],
                    children: (
                      <RecordFacts
                        items={[{ label: 'Reason', value: trimmed }]}
                      />
                    ),
                  })
                }
              >
                Request an exception
              </Button>
            </ActionFooter>
          </>
        ) : null}
        {command.element}
      </Stack>
    </Panel>
  );
}
