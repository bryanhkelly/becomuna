import { institutionalPurchaseFacts } from '../lib/institutional-purchase-receipt.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  Notice,
  Panel,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CurriculumMarketplaceDirectory } from '../components/curriculum-marketplace-directory.js';
import { CurriculumPurchasesPanel } from '../components/curriculum-purchases-panel.js';
import { OperationForm, formText } from '../components/operation-form.js';
import { apiHeaders, unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { recordPath } from '../lib/record-routes.js';

function dateTime(value: unknown) {
  const date = new Date(formText(value));
  if (!Number.isFinite(date.getTime())) {
    throw new Error('Enter a valid date and time.');
  }
  return date.toISOString();
}

export function InstitutionalPurchasingPage() {
  const { organizationId = '' } = useParams();
  const { session, scopeKey } = useSession();
  if (
    !session?.workspace.capabilities.includes('write_finance') ||
    session.workspace.organizationId !== organizationId
  ) {
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <EmptyState title="Purchasing unavailable" kind="records" />
      </PageFrame>
    );
  }
  return (
    <PurchasingWorkspace
      key={`${scopeKey}:${organizationId}`}
      organizationId={organizationId}
    />
  );
}

function PurchasingWorkspace({ organizationId }: { organizationId: string }) {
  const { client, context, scopeKey, session } = useScopedSdk();
  const headers = apiHeaders(context);
  const [cursor, setCursor] = useState<string>();
  const deployments = useSdkQuery(
    `${scopeKey}:purchasing:${cursor || 'first'}`,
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
  const options = (deployments.data?.items || []).map((item) => ({
    label: item.name + ' (' + item.state + ')',
    value: item.id,
  }));

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Institutional commerce"
        title="Purchasing and licensing"
        subtitle="Submit institution-owned purchases and establish content licenses using authorized references."
      />
      <nav aria-label="Commerce navigation" className="action-row">
        <Link
          to={recordPath({
            kind: 'organization',
            organizationId: organizationId,
          })}
        >
          Organization overview
        </Link>
        {session?.workspace.capabilities.includes('read_finance') ? (
          <Link to={`/organizations/${organizationId}/billing`}>Billing</Link>
        ) : null}
      </nav>
      <CurriculumMarketplaceDirectory organizationId={organizationId} />
      <CurriculumPurchasesPanel organizationId={organizationId} />
      <Notice tone="attention">
        The institutional purchase and direct license commands below are
        administrative actions, not marketplace checkout. For curriculum
        marketplace orders, use the distribution agreement and verified
        fulfillment workflow.
      </Notice>
      <Panel title="Submit institutional purchase">
        <QueryState
          loading={deployments.loading ? 'Loading deployments.' : undefined}
          error={
            deployments.error instanceof Error
              ? deployments.error.message
              : undefined
          }
          onRetry={() => void deployments.refetch()}
          isEmpty={!deployments.loading && options.length === 0}
          empty={
            <EmptyState title="No authorized deployments" kind="records" />
          }
        >
          {deployments.data && !deployments.error && options.length ? (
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
                  name: 'priceId',
                  label: 'Agreed price reference',
                  required: true,
                },
                {
                  name: 'quantity',
                  label: 'Quantity',
                  type: 'number',
                  initialValue: 1,
                  required: true,
                },
                {
                  name: 'confirmed',
                  label: 'Confirm authorized purchase and agreed terms',
                  type: 'checkbox',
                },
              ]}
              submitLabel="Submit institutional purchase"
              onSubmit={async (values) => {
                if (!values['confirmed']) {
                  throw new Error('Confirm purchase terms first.');
                }
                const deploymentId = formText(values['deploymentId']);
                if (!options.some((item) => item.value === deploymentId)) {
                  throw new Error('Select an authorized deployment.');
                }
                const quantity = Number(values['quantity']);
                if (
                  !Number.isInteger(quantity) ||
                  quantity < 1 ||
                  quantity > 10000
                ) {
                  throw new Error(
                    'Quantity must be a whole number from 1 to 10000.',
                  );
                }
                return unwrap(
                  await client.POST('/api/v1/institutional-purchases', {
                    headers,
                    body: {
                      organizationId,
                      deploymentId,
                      priceId: formText(values['priceId']).trim(),
                      quantity,
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  }),
                );
              }}
              renderResult={(order) => (
                <RecordFacts
                  columns={1}
                  items={institutionalPurchaseFacts(order)}
                />
              )}
              successLabel="Purchase request accepted. Payment and fulfillment are separate."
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
      </Panel>
      <Panel
        title="Issue content license"
        description="The selected organization is the licensee. A license record is not evidence of payment or downstream course-access enforcement."
      >
        <OperationForm
          fields={[
            {
              name: 'courseVersionId',
              label: 'Agreed course version reference',
              required: true,
            },
            {
              name: 'validFrom',
              label: 'Valid from (local time)',
              type: 'datetime-local',
              required: true,
            },
            {
              name: 'validTo',
              label: 'Valid to (optional, local time)',
              type: 'datetime-local',
            },
            {
              name: 'confirmed',
              label: 'Confirm licensing authority and agreed terms',
              type: 'checkbox',
            },
          ]}
          submitLabel="Issue license"
          onSubmit={async (values) => {
            if (!values['confirmed']) {
              throw new Error('Confirm license terms first.');
            }
            const validFrom = dateTime(values['validFrom']);
            const validTo = formText(values['validTo'])
              ? dateTime(values['validTo'])
              : null;
            if (validTo && validTo <= validFrom) {
              throw new Error('The end date must follow the start date.');
            }
            return unwrap(
              await client.POST('/api/v1/content-licenses', {
                headers,
                body: {
                  courseVersionId: formText(values['courseVersionId']).trim(),
                  licenseeId: organizationId,
                  validFrom,
                  validTo,
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              }),
            );
          }}
        />
      </Panel>
    </PageFrame>
  );
}
