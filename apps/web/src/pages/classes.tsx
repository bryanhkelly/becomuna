import { useSession } from '../lib/session.js';
import {
  Button,
  ClassDirectoryPage as ClassDirectoryView,
  EmptyState,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { deploymentRecordLink } from '../lib/person-record-links.js';
import { ScopeSelector } from '../components/record-selectors.js';
import {
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { apiHeaders, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query';
import { recordPath } from '../lib/record-routes.js';

const deliveryOptions = [
  { value: 'onsite', label: 'On-site' },
  { value: 'online_live', label: 'Online live' },
  { value: 'self_paced', label: 'Self-paced' },
  { value: 'blended', label: 'Blended' },
  { value: 'facilitated', label: 'Facilitated' },
] as const;

type DeliveryMode = (typeof deliveryOptions)[number]['value'];

function wholeNumberError(value: string, required: boolean) {
  if (!value.trim()) return required ? 'This field is required.' : undefined;
  return /^\d+$/.test(value.trim()) ? undefined : 'Enter a whole number.';
}

export function ClassesPage() {
  const { context, configured, client: api } = useApiContext();
  const { scopeKey } = useSession();
  const [search] = useSearchParams();
  const deploymentFilter = search.get('deployment');
  const query = useSdkQuery(
    `${scopeKey}:classes:${deploymentFilter || ''}`,
    async (signal) => {
      const deploymentIds = deploymentFilter
        ? [deploymentFilter]
        : unwrap(
            await api.GET('/api/v1/deployments', {
              signal,
              params: { query: { limit: 99 } },
              headers: apiHeaders(context),
            }),
          ).items.map((item) => item.id);
      const deployments = await Promise.all(
        deploymentIds.map(async (deploymentId) =>
          unwrap(
            await api.GET('/api/v1/deployments/{deploymentId}', {
              signal,
              params: { path: { deploymentId } },
              headers: apiHeaders(context),
            }),
          ),
        ),
      );
      return {
        deployments,
        classes: deployments.flatMap((deployment) =>
          deployment.classes.map((item) => ({
            ...item,
            deploymentId: deployment.id,
            creditEligible: deployment.creditEligible,
          })),
        ),
      };
    },
  );
  const [created, setCreated] = useState<string | null>(null);
  const create = useAdministrationForm({
    initial: {
      deploymentId: deploymentFilter || '',
      title: '',
      deliveryMode: 'onsite',
      capacity: '',
      sessionCount: '1',
      startsAt: '',
      endsAt: '',
    },
    draftKey: `${scopeKey}:${deploymentFilter || ''}`,
    validate: (draft) =>
      formErrors<typeof draft>({
        deploymentId: requiredError(draft.deploymentId),
        title: requiredError(draft.title.trim()),
        deliveryMode: requiredError(draft.deliveryMode),
        capacity: wholeNumberError(draft.capacity, false),
        sessionCount: wholeNumberError(draft.sessionCount, true),
        startsAt: undefined,
        endsAt: undefined,
      }),
    accepted: 'Class created.',
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await api.POST('/api/v1/classes', {
          headers: apiHeaders(context),
          body: {
            deploymentId: draft.deploymentId,
            title: draft.title,
            deliveryMode: draft.deliveryMode as DeliveryMode,
            capacity:
              Number(draft.capacity) > 0 ? Number(draft.capacity) : null,
            sessionCount: Number(draft.sessionCount),
            startsAt: draft.startsAt
              ? new Date(draft.startsAt).toISOString()
              : null,
            endsAt: draft.endsAt ? new Date(draft.endsAt).toISOString() : null,
            idempotencyKey,
          },
        }),
      ),
    onAccepted: (result) => setCreated(result.classId),
    refresh: [query.refetch],
  });
  const classes = query.data?.classes ?? [];

  return (
    <ClassDirectoryView
      frameId="main-content"
      title="Class directory"
      subtitle="Credit and noncredit classes across your programs."
      actions={
        <Button
          type="button"
          variant="secondary"
          onClick={() => void query.refetch()}
        >
          Refresh
        </Button>
      }
      {...(configured
        ? { summary: `${classes.length} authorized Classes` }
        : {})}
      recordHref={(id) => recordPath({ kind: 'class', classId: id })}
      table={{
        label: 'Class directory',
        caption: 'Classes in your program deployments.',
        state: configured
          ? queryView(query, 'Loading classes...')
          : { kind: 'ready' },
        onRetry: () => void query.refetch(),
        rows: configured
          ? classes.map((row) => ({
              id: row.id,
              name: row.title,
              openAllowed: true,
              status: { label: row.state, tone: 'neutral' as const },
              delivery: row.deliveryMode,
              sessions: String(row.sessionCount),
              capacity:
                row.capacity == null ? 'Unbounded' : String(row.capacity),
              policy: row.creditEligible ? 'Credit eligible' : 'Noncredit',
              deployment: 'Open',
              deploymentHref: deploymentRecordLink(row.deploymentId).href,
              messagesHref: `/messages?classId=${encodeURIComponent(row.id)}`,
            }))
          : [],
        empty: configured ? (
          <EmptyState
            title="No Classes in scope"
            description="Create a class on a deployment, or switch to another workspace."
          />
        ) : (
          <EmptyState
            title="Connect an authorized session"
            description="Class projections are loaded from authorized deployment records."
          />
        ),
      }}
      {...(configured && query.data
        ? {
            create: {
              ...create,
              deploymentControl: (
                <ScopeSelector
                  id="class-deployment"
                  disabled={create.command.kind === 'pending'}
                  value={create.draft.deploymentId}
                  onChange={(deploymentId) =>
                    create.onDraftChange({ ...create.draft, deploymentId })
                  }
                  organizationId={context.organizationId ?? ''}
                  scopeKind="deployment"
                  required
                />
              ),
              deliveryOptions,
              onDraftChange: (draft) => {
                setCreated(null);
                create.onDraftChange(draft);
              },
              ...(created
                ? {
                    nextActions: [
                      {
                        href: recordPath({ kind: 'class', classId: created }),
                        label: 'Open the new class',
                      },
                      {
                        href: `/enrollments?classId=${encodeURIComponent(created)}`,
                        label: 'Enroll learners',
                      },
                    ],
                  }
                : {}),
            },
          }
        : {})}
    />
  );
}
