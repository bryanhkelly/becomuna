import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  type ProfessionalServiceRequestDraft,
  ProfessionalServicesPage as BrentwoodProfessionalServicesPage,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { formErrors, requiredError } from '../lib/administration-form.js';
import { apiHeaders, unwrap } from '../lib/api.js';
import { useCommandForm } from '../lib/command-form.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { recordPath } from '../lib/record-routes.js';

export function ProfessionalServicesPage() {
  const { organizationId = '' } = useParams();
  const { session, scopeKey } = useSession();
  if (
    !session?.workspace.capabilities.includes('write_enrollment') ||
    session.workspace.organizationId !== organizationId
  ) {
    return (
      <BrentwoodProfessionalServicesPage
        presentation="request"
        frameId="main-content"
        unavailable
      />
    );
  }
  return (
    <ServiceRequests
      key={`${scopeKey}:${organizationId}`}
      organizationId={organizationId}
    />
  );
}

function ServiceRequests({ organizationId }: { organizationId: string }) {
  const { client, context, scopeKey } = useScopedSdk();
  const headers = apiHeaders(context);
  const [cursor, setCursor] = useState<string>();
  const deployments = useSdkQuery(
    `${scopeKey}:service-requests:${cursor || 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/deployments', {
          headers,
          signal,
          params: {
            query: { limit: 50, ...(cursor ? { cursor } : {}) },
          },
        }),
      ),
  );
  const options = (deployments.data?.items || [])
    .filter((item) => item.operationId === context.operationId)
    .map((item) => ({ value: item.id, label: item.name }));
  const request = useCommandForm<ProfessionalServiceRequestDraft>({
    initial: { deploymentId: '', learnerId: '', summary: '', confirmed: false },
    // A new page of deployments starts a new request draft.
    draftKey: cursor || 'first',
    validate: (draft) =>
      formErrors<ProfessionalServiceRequestDraft>({
        deploymentId: requiredError(draft.deploymentId),
        learnerId: requiredError(draft.learnerId),
        summary: requiredError(draft.summary),
        confirmed: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      if (!draft.confirmed) {
        throw new Error('Confirm your authority first.');
      }
      if (!options.some((item) => item.value === draft.deploymentId)) {
        throw new Error('Select an authorized deployment.');
      }
      const summary = draft.summary.trim();
      if (!summary || summary.length > 500) {
        throw new Error('Enter a summary of 1–500 characters.');
      }
      return unwrap(
        await client.POST('/api/v1/professional-service-requests', {
          headers,
          body: {
            operationId: context.operationId,
            deploymentId: draft.deploymentId,
            learnerId: draft.learnerId.trim(),
            summary,
            idempotencyKey,
          },
        }),
      );
    },
  });
  return (
    <BrentwoodProfessionalServicesPage
      presentation="request"
      frameId="main-content"
      overviewHref={recordPath({
        kind: 'organization',
        organizationId: organizationId,
      })}
      operationSelected={Boolean(context.operationId)}
      deployments={queryView(deployments, 'Loading deployments.')}
      onRetryDeployments={() => void deployments.refetch()}
      canGoToFirstPage={Boolean(cursor) && !deployments.loading}
      canGoToNextPage={
        Boolean(deployments.data?.nextCursor) && !deployments.loading
      }
      onFirstPage={() => setCursor(undefined)}
      onNextPage={() => setCursor(deployments.data?.nextCursor || undefined)}
      request={{ ...request, deploymentOptions: options }}
    />
  );
}
