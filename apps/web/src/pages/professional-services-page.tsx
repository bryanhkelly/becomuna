import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { apiHeaders, createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

export function ProfessionalServicesPage() {
  const { organizationId = '' } = useParams();
  const { session, scopeKey } = useSession();
  if (
    !session?.workspace.capabilities.includes('write_enrollment') ||
    session.workspace.organizationId !== organizationId
  ) {
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <EmptyState title="Services workspace unavailable" kind="records" />
      </PageFrame>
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
  const { context } = useApiContext();
  const { scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Institutional administration"
        title="Professional services"
        subtitle="Request a service for an authorized operation and deployment."
      />
      <Link to={`/organizations/${organizationId}`}>Organization overview</Link>
      <WorkspaceNotice tone="attention">
        A service request does not establish a provider qualification,
        engagement or payment. Provider matching and completion are not
        available until qualification and compensation safeguards are verified.
      </WorkspaceNotice>
      <WorkspacePanel title="Request professional service">
        {context.operationId ? (
          <QueryState
            loading={deployments.loading ? 'Loading deployments.' : undefined}
            error={
              deployments.error instanceof Error
                ? deployments.error.message
                : undefined
            }
            onRetry={() => void deployments.refetch()}
          >
            {!deployments.loading && !deployments.error && options.length ? (
              <OperationForm
                key={cursor || 'first'}
                fields={[
                  {
                    name: 'deploymentId',
                    label: 'Deployment',
                    type: 'select',
                    options,
                    required: true,
                  },
                  {
                    name: 'learnerId',
                    label: 'Authorized beneficiary reference',
                    required: true,
                  },
                  {
                    name: 'summary',
                    label: 'Service requested (no sensitive case details)',
                    type: 'textarea',
                    required: true,
                  },
                  {
                    name: 'confirmed',
                    label: 'Confirm authority to request this service',
                    type: 'checkbox',
                  },
                ]}
                submitLabel="Submit service request"
                onSubmit={async (values) => {
                  if (!values['confirmed']) {
                    throw new Error('Confirm your authority first.');
                  }
                  const deploymentId = formText(values['deploymentId']);
                  if (!options.some((item) => item.value === deploymentId)) {
                    throw new Error('Select an authorized deployment.');
                  }
                  const summary = formText(values['summary']).trim();
                  if (!summary || summary.length > 500) {
                    throw new Error('Enter a summary of 1–500 characters.');
                  }
                  return unwrap(
                    await client.POST('/api/v1/professional-service-requests', {
                      headers,
                      body: {
                        operationId: context.operationId,
                        deploymentId,
                        learnerId: formText(values['learnerId']).trim(),
                        summary,
                        idempotencyKey: formText(values['idempotencyKey']),
                      },
                    }),
                  );
                }}
              />
            ) : null}
            {!deployments.loading && !deployments.error && !options.length ? (
              <EmptyState
                title="No deployments on this page for the selected operation"
                kind="records"
              />
            ) : null}
            <div className="action-row">
              <Button
                type="button"
                variant="outline"
                disabled={!cursor || deployments.loading}
                onClick={() => setCursor(undefined)}
              >
                First page
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!deployments.data?.nextCursor || deployments.loading}
                onClick={() =>
                  setCursor(deployments.data?.nextCursor || undefined)
                }
              >
                Next page
              </Button>
            </div>
          </QueryState>
        ) : (
          <EmptyState title="Select an authorized operation" kind="records" />
        )}
      </WorkspacePanel>
    </PageFrame>
  );
}
