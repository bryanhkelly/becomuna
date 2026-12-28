import {
  EmptyState,
  Notice,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
import { formatLevelLimits, parseLevelLimits } from '../lib/level-limits.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';

const sitesPath = '/api/v1/deployments/{deploymentId}/sites' as const;
const levelsPath =
  '/api/v1/deployments/{deploymentId}/admission-levels' as const;

/** Where an offered program runs, for staff who may offer programs. */
export function DeploymentSites({ deploymentId }: { deploymentId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const params = { path: { deploymentId } };
  const query = useSdkQuery(
    `${scopeKey}:deployment-sites:${deploymentId}`,
    async (signal) =>
      unwrap(await client.GET(sitesPath, { headers, signal, params })),
  );
  const sites = query.data?.items ?? [];
  return (
    <Panel
      title="Sites"
      description="Where this program runs. Daily attendance is taken at these sites."
    >
      <QueryState
        state={queryView(query, 'Loading sites.')}
        onRetry={() => void query.refetch()}
      >
        <OperationForm
          compact
          draftKey={sites
            .map((site) => `${site.siteId}:${site.delivers}`)
            .join()}
          fields={sites.map((site) => ({
            name: site.siteId,
            label: site.name,
            type: 'checkbox' as const,
            initialValue: site.delivers,
            ...(site.inUse
              ? {
                  description: 'Classes of this program meet here.',
                  validate: (value: unknown) =>
                    value === true
                      ? undefined
                      : 'Move or cancel the sessions held here first.',
                }
              : {}),
          }))}
          submitLabel="Save sites"
          successLabel="Sites saved."
          refresh={[query.refetch]}
          onSubmit={async (values) => {
            const siteIds = sites
              .filter((site) => values[site.siteId] === true)
              .map((site) => site.siteId);
            if (!siteIds.length) throw new Error('Choose at least one site.');
            return unwrap(
              await client.PUT(sitesPath, {
                headers,
                params,
                body: { siteIds },
              }),
            );
          }}
        />
      </QueryState>
    </Panel>
  );
}

/** Seats for each grade or level, for staff who enroll. */
export function AdmissionLevels({ deploymentId }: { deploymentId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const params = { path: { deploymentId } };
  const query = useSdkQuery(
    `${scopeKey}:admission-levels:${deploymentId}`,
    async (signal) =>
      unwrap(await client.GET(levelsPath, { headers, signal, params })),
  );
  const items = query.data?.items ?? [];
  return (
    <Panel
      title="Seats by grade"
      description="Once a grade is full, no more offers can be made for it. When grades are configured, applicants must select one of them."
    >
      <QueryState
        state={queryView(query, 'Loading seats.')}
        onRetry={() => void query.refetch()}
      >
        <Stack>
          <RecordList
            label="Seats by grade"
            presentation="plain"
            empty={
              <EmptyState
                title="No limits"
                description="Any number of offers can be made."
              />
            }
          >
            {items.map((item) => (
              <RecordRow
                key={item.level}
                title={item.level}
                context={`${item.taken} of ${item.seats} seats offered or accepted`}
                detail={`${item.waiting} waiting for a decision`}
              />
            ))}
          </RecordList>
          {items.some((item) => item.taken > item.seats) ? (
            <Notice tone="attention">
              A grade has more offers than seats. Those offers stay; no new ones
              can be made for it.
            </Notice>
          ) : null}
          <OperationForm
            compact
            draftKey={formatLevelLimits(items)}
            fields={[
              {
                name: 'levels',
                label: 'Grades and seats',
                description:
                  'One on each line, with the number of seats last, such as: Grade 4, 20. Applicants choose from these. Leave it empty for no limits.',
                type: 'textarea',
                initialValue: formatLevelLimits(items),
                validate: (value) => {
                  const parsed = parseLevelLimits(formText(value));
                  return 'error' in parsed ? parsed.error : undefined;
                },
              },
            ]}
            submitLabel="Save seats"
            successLabel="Seats saved."
            refresh={[query.refetch]}
            onSubmit={async (values) => {
              const parsed = parseLevelLimits(formText(values['levels']));
              if ('error' in parsed) throw new Error(parsed.error);
              return unwrap(
                await client.PUT(levelsPath, {
                  headers,
                  params,
                  body: { items: parsed.items },
                }),
              );
            }}
          />
        </Stack>
      </QueryState>
    </Panel>
  );
}
