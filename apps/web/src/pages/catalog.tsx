import {
  Button,
  DirectoryTable,
  EmptyState,
  Panel,
  WorkspaceShell,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { OperationForm } from '../components/operation-form';
import { apiHeaders, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

export function CatalogPage() {
  const { context, configured, client: api } = useApiContext();
  const { scopeKey } = useSession();
  const [programCursor, setProgramCursor] = useState<string>();
  const [offeringCursor, setOfferingCursor] = useState<string>();
  const programs = useSdkQuery(
    `${scopeKey}:catalog:programs:${programCursor || 'first'}`,
    async (signal) =>
      unwrap(
        await api.GET('/api/v1/programs', {
          params: {
            query: {
              limit: 50,
              ...(programCursor ? { cursor: programCursor } : {}),
            },
          },
          headers: apiHeaders(context),
          signal,
        }),
      ),
  );
  const offerings = useSdkQuery(
    `${scopeKey}:catalog:offerings:${offeringCursor || 'first'}`,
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
  const publisherByProgram = new Map(
    (programs.data?.items ?? []).map((row) => [row.id, row.publisherId]),
  );
  function refresh() {
    void programs.refetch();
    void offerings.refetch();
  }

  return (
    <WorkspaceShell
      eyebrow="APP-02 / Catalog"
      title="Programs and offerings"
      subtitle="Published institutional selections, immutable offering versions, and deployment-ready availability."
      width="wide"
      actions={
        <Button type="button" variant="secondary" onClick={refresh}>
          Refresh
        </Button>
      }
    >
      {!configured ? (
        <EmptyState
          title="Connect an authorized session"
          description="Set an API base URL and verified access credential in Session settings to load scoped catalog records."
        />
      ) : (
        <div className="catalog-stack">
          <Panel
            title="Published programs"
            description={`${programs.data?.items.length ?? 0} authorized records`}
          >
            <DirectoryTable
              label="Program catalog"
              caption="Programs visible to the current actor and operation scope."
              rows={programs.data?.items ?? []}
              loading={programs.loading ? 'Loading programs.' : false}
              {...(programs.error instanceof Error
                ? { error: programs.error.message }
                : {})}
              onRetry={() => void programs.refetch()}
              rowKey={(row) => row.id}
              columns={[
                {
                  id: 'title',
                  title: 'Program',
                  render: (row) => <strong>{row.title}</strong>,
                },
                {
                  id: 'status',
                  title: 'Status',
                  render: (row) => <StatusBadge>{row.status}</StatusBadge>,
                },
                {
                  id: 'publisher',
                  title: 'Publisher',
                  render: (row) => (
                    <Link to={organizationRecordLink(row.publisherId).href}>
                      <code>{row.publisherId}</code>
                    </Link>
                  ),
                },
              ]}
              empty={
                <EmptyState
                  title="No programs in scope"
                  description="Published programs will appear only after authorization and current scope permit them."
                />
              }
            />
            <div className="action-row" aria-label="program pagination">
              <Button
                type="button"
                variant="outline"
                disabled={!programCursor || programs.loading}
                onClick={() => setProgramCursor(undefined)}
              >
                First page
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!programs.data?.nextCursor || programs.loading}
                onClick={() =>
                  setProgramCursor(programs.data?.nextCursor || undefined)
                }
              >
                Next page
              </Button>
            </div>
          </Panel>

          <Panel
            title="Offering versions"
            description="The catalog does not imply local operating authority."
          >
            <DirectoryTable
              label="Offering versions"
              caption="Published and draft offering versions visible in the current context."
              rows={offerings.data?.items ?? []}
              loading={offerings.loading ? 'Loading offerings.' : false}
              {...(offerings.error instanceof Error
                ? { error: offerings.error.message }
                : {})}
              onRetry={() => void offerings.refetch()}
              rowKey={(row) => row.offeringVersionId}
              columns={[
                {
                  id: 'title',
                  title: 'Offering',
                  render: (row) => <strong>{row.title}</strong>,
                },
                {
                  id: 'version',
                  title: 'Version',
                  render: (row) => (
                    <>
                      r{row.revision} /{' '}
                      <StatusBadge>{row.versionState}</StatusBadge>
                    </>
                  ),
                },
                {
                  id: 'mode',
                  title: 'Participation',
                  render: (row) =>
                    row.creditEligible ? 'Credit eligible' : 'Noncredit',
                },
                {
                  id: 'program',
                  title: 'Program',
                  render: (row) => <code>{row.programId}</code>,
                },
                {
                  id: 'open',
                  title: 'Next',
                  render: (row) => (
                    <Link
                      to={`/deployments?offering=${encodeURIComponent(row.offeringVersionId)}`}
                    >
                      Deploy
                    </Link>
                  ),
                },
                {
                  id: 'prices',
                  title: 'Prices',
                  render: (row) => {
                    const publisherId = publisherByProgram.get(row.programId);
                    return publisherId ? (
                      <Link
                        to={`/catalog/organizations/${encodeURIComponent(publisherId)}/offering-versions/${encodeURIComponent(row.offeringVersionId)}/prices`}
                      >
                        Prices
                      </Link>
                    ) : (
                      'Publisher not loaded'
                    );
                  },
                },
              ]}
              empty={
                <EmptyState
                  title="No offering versions in scope"
                  description="Publish an offering with verified authority or adjust the institutional context."
                />
              }
            />
            <div className="action-row" aria-label="offering pagination">
              <Button
                type="button"
                variant="outline"
                disabled={!offeringCursor || offerings.loading}
                onClick={() => setOfferingCursor(undefined)}
              >
                First page
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!offerings.data?.nextCursor || offerings.loading}
                onClick={() =>
                  setOfferingCursor(offerings.data?.nextCursor || undefined)
                }
              >
                Next page
              </Button>
            </div>
          </Panel>

          <Panel
            title="Publish offering"
            description="Creates the authoritative program and offering version. Existing Classes keep their prior pins."
          >
            <OperationForm
              fields={[
                {
                  name: 'operationId',
                  label: 'Operation ID',
                  required: true,
                  initialValue: context.operationId,
                },
                {
                  name: 'programTitle',
                  label: 'Program title',
                  required: true,
                },
                {
                  name: 'offeringTitle',
                  label: 'Offering title',
                  required: true,
                },
                {
                  name: 'description',
                  label: 'Description',
                  required: true,
                  type: 'textarea',
                },
                {
                  name: 'revision',
                  label: 'Revision',
                  required: true,
                  type: 'number',
                  initialValue: 1,
                },
                {
                  name: 'creditEligible',
                  label: 'Credit eligible',
                  type: 'checkbox',
                },
              ]}
              submitLabel="Publish offering"
              onSubmit={async (values) =>
                unwrap(
                  await api.POST('/api/v1/offerings/publications', {
                    headers: apiHeaders(context),
                    body: {
                      operationId: String(values['operationId']),
                      programTitle: String(values['programTitle']),
                      offeringTitle: String(values['offeringTitle']),
                      description: String(values['description']),
                      revision: Number(values['revision']),
                      creditEligible: Boolean(values['creditEligible']),
                      idempotencyKey: String(values['idempotencyKey']),
                    },
                  }),
                )
              }
              onSuccess={() => {
                setProgramCursor(undefined);
                setOfferingCursor(undefined);
                refresh();
              }}
            />
          </Panel>
        </div>
      )}
    </WorkspaceShell>
  );
}
