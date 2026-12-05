import {
  Button,
  DirectoryTable,
  EmptyState,
  QueryState,
  WorkspacePanel,
  WorkspaceShell,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { OperationForm } from '../components/operation-form';
import { apiHeaders, createApi, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { useApiQuery } from '../lib/use-api-query';

export function CatalogPage() {
  const { context, configured } = useApiContext();
  const api = createApi(context);
  const query = useApiQuery(
    `catalog:${context.organizationId}:${context.operationId}`,
    async () => {
      const [programs, offerings] = await Promise.all([
        api.GET('/api/v1/programs', {
          params: { query: { limit: 100 } },
          headers: apiHeaders(context),
        }),
        api.GET('/api/v1/offerings', {
          params: { query: { limit: 100 } },
          headers: apiHeaders(context),
        }),
      ]);
      return {
        programs: unwrap(programs),
        offerings: unwrap(offerings),
      };
    },
  );

  return (
    <WorkspaceShell
      eyebrow="APP-02 / Catalog"
      title="Programs and offerings"
      subtitle="Published institutional selections, immutable offering versions, and deployment-ready availability."
      width="wide"
      actions={
        <Button type="button" variant="secondary" onClick={query.refresh}>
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
        <QueryState
          loading={query.loading ? 'Loading the scoped catalog...' : undefined}
          error={query.error instanceof Error ? query.error.message : undefined}
          onRetry={query.refresh}
        >
          <div className="catalog-stack">
            <WorkspacePanel
              title="Published programs"
              description={`${query.data?.programs.items.length ?? 0} authorized records`}
            >
              <DirectoryTable
                label="Program catalog"
                caption="Programs visible to the current actor and operation scope."
                rows={query.data?.programs.items ?? []}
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
                    render: (row) => (
                      <span className="status-pill">{row.status}</span>
                    ),
                  },
                  {
                    id: 'publisher',
                    title: 'Publisher',
                    render: (row) => <code>{row.publisherId}</code>,
                  },
                ]}
                empty={
                  <EmptyState
                    title="No programs in scope"
                    description="Published programs will appear only after authorization and current scope permit them."
                  />
                }
              />
            </WorkspacePanel>

            <WorkspacePanel
              title="Offering versions"
              description="The catalog does not imply local operating authority."
            >
              <DirectoryTable
                label="Offering versions"
                caption="Published and draft offering versions visible in the current context."
                rows={query.data?.offerings.items ?? []}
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
                        <span className="status-pill">{row.versionState}</span>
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
                        className="text-link"
                        to={`/deployments?offering=${encodeURIComponent(row.offeringVersionId)}`}
                      >
                        Deploy
                      </Link>
                    ),
                  },
                ]}
                empty={
                  <EmptyState
                    title="No offering versions in scope"
                    description="Publish an offering with verified authority or adjust the institutional context."
                  />
                }
              />
            </WorkspacePanel>

            <WorkspacePanel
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
                onSuccess={query.refresh}
              />
            </WorkspacePanel>
          </div>
        </QueryState>
      )}
    </WorkspaceShell>
  );
}
