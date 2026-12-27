import { useAddressNames } from '../lib/use-address-name.js';
import {
  Button,
  DeploymentDirectoryPage as DeploymentDirectoryView,
  EmptyState,
  type DeploymentDirectoryRow,
  type DeploymentDraft,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  choiceError,
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { apiHeaders, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { recordPath } from '../lib/record-routes.js';

export function DeploymentsPage() {
  const { scopeKey } = useSession();
  return <DeploymentWorkspace key={scopeKey} />;
}

function DeploymentWorkspace() {
  const { context, configured, client: api } = useApiContext();
  const { scopeKey } = useSession();
  const [search] = useSearchParams();
  const [cursor, setCursor] = useState<string>();
  const [offeringCursor, setOfferingCursor] = useState<string>();
  const query = useSdkQuery(
    `${scopeKey}:deployments:${cursor || 'first'}`,
    async (signal) =>
      unwrap(
        await api.GET('/api/v1/deployments', {
          params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
          headers: apiHeaders(context),
          signal,
        }),
      ),
  );
  useAddressNames(query.data?.items);
  const offerings = useSdkQuery(
    `${scopeKey}:deployment-offerings:${offeringCursor || 'first'}`,
    async (signal) =>
      unwrap(
        await api.GET('/api/v1/offerings', {
          params: {
            query: {
              limit: 50,
              ...(offeringCursor ? { cursor: offeringCursor } : {}),
            },
          },
          headers: apiHeaders(context),
          signal,
        }),
      ),
  );
  const offeringOptions = (offerings.data?.items || [])
    .filter((item) => item.versionState === 'published')
    .map((item) => ({
      label: item.title + ' (revision ' + item.revision + ')',
      value: item.offeringVersionId,
    }));
  const selected = search.get('offering') || '';
  function refresh() {
    void query.refetch();
    void offerings.refetch();
  }

  const deploy = useAdministrationForm<DeploymentDraft>({
    initial: {
      offeringVersionId: offeringOptions.some(
        (option) => option.value === selected,
      )
        ? selected
        : '',
      authorizationId: '',
      name: '',
      startsAt: '',
      endsAt: '',
    },
    draftKey: `${offeringCursor || 'first'}:${selected}`,
    validate: (draft) =>
      formErrors({
        offeringVersionId: choiceError(
          draft.offeringVersionId,
          offeringOptions,
          true,
        ),
        authorizationId: undefined,
        name: requiredError(draft.name),
        startsAt: requiredError(draft.startsAt),
        endsAt: requiredError(draft.endsAt),
      }),
    submit: async (draft, idempotencyKey) => {
      const offeringVersionId = draft.offeringVersionId;
      if (
        !offeringOptions.some((option) => option.value === offeringVersionId)
      ) {
        throw new Error('Select an available published offering version.');
      }
      const startsAt = new Date(draft.startsAt);
      const endsAt = new Date(draft.endsAt);
      if (!(endsAt.getTime() > startsAt.getTime())) {
        throw new Error('End time must follow start time.');
      }
      return unwrap(
        await api.POST('/api/v1/deployments', {
          headers: apiHeaders(context),
          body: {
            operationId: context.operationId,
            offeringVersionId,
            ...(draft.authorizationId
              ? { authorizationId: draft.authorizationId }
              : {}),
            name: draft.name,
            startsAt: startsAt.toISOString(),
            endsAt: endsAt.toISOString(),
            idempotencyKey,
          },
        }),
      );
    },
    onAccepted: () => {
      setCursor(undefined);
      refresh();
    },
  });

  const rows: DeploymentDirectoryRow[] = (query.data?.items ?? []).map(
    (row) => ({
      id: row.id,
      name: row.name,
      status: { label: row.state, tone: 'neutral' },
      offering: row.offeringVersionId,
      operation: row.operationId,
      classes: 'Open directory',
      classesHref: `/classes?deployment=${encodeURIComponent(row.id)}`,
      openAllowed: true,
    }),
  );
  const nextCursor = query.data?.nextCursor;
  const nextOfferingCursor = offerings.data?.nextCursor;

  return (
    <DeploymentDirectoryView
      frameId="main-content"
      title="Institutional deployments"
      subtitle="Local operating authority is a separate fact from publication, qualification, entitlement, or site discovery."
      actions={
        <Button type="button" variant="secondary" onClick={refresh}>
          Refresh
        </Button>
      }
      recordHref={(id) => recordPath({ kind: 'deployment', deploymentId: id })}
      table={{
        label: 'Deployment directory',
        caption: 'Offerings deployed for the current institutional operation.',
        rows,
        state: configured
          ? queryView(query, 'Loading deployments...')
          : {
              kind: 'restricted',
              message:
                'Connect an authorized session. Deployment records are scoped to the verified actor and institutional context.',
            },
        onRetry: refresh,
        empty: (
          <EmptyState
            title="No deployments in scope"
            description="Deploy an approved offering for an authorized operation and site context."
          />
        ),
      }}
      {...(configured
        ? {
            paging: {
              previousLabel: 'First page',
              nextLabel: 'Next page',
              loading: query.loading,
              ...(cursor ? { onPreviousPage: () => setCursor(undefined) } : {}),
              ...(nextCursor
                ? { onNextPage: () => setCursor(nextCursor) }
                : {}),
            },
            deploy: {
              ...deploy,
              offerings: queryView(offerings, 'Loading offering versions.'),
              onRetryOfferings: () => void offerings.refetch(),
              offeringOptions,
              operationSelected: Boolean(context.operationId),
              offeringPaging: {
                loading: offerings.loading,
                ...(offeringCursor
                  ? { onFirstPage: () => setOfferingCursor(undefined) }
                  : {}),
                ...(nextOfferingCursor
                  ? { onNextPage: () => setOfferingCursor(nextOfferingCursor) }
                  : {}),
              },
            },
          }
        : {})}
    />
  );
}
