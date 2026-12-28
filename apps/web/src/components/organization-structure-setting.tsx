import { Button, Notice, Panel, QueryState, Stack } from '@becomuna/brentwood';
import { Link, useSearchParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { launchReturnHref } from '../lib/launch-setup.js';
import { organizationStructurePath } from '../lib/organization-structure.js';
import { useOrganizationStructure } from '../lib/use-organization-structure.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';

const answers = [
  { value: 'no', label: 'No' },
  { value: 'yes', label: 'Yes' },
] as const;

/**
 * The two setup questions about how the organization is arranged. A No keeps
 * that level out of every screen; it can become a Yes at any time.
 */
export function OrganizationStructureSetting({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client } = useScopedSdk();
  const structure = useOrganizationStructure(organizationId);
  const current = structure.data;
  const [search] = useSearchParams();
  const returnHref = launchReturnHref(search);
  return (
    <Panel
      title="Locations and programs"
      description="Tells Becomuna what to leave out. You can change an answer later, and nothing you have set up is lost."
    >
      <QueryState
        loading={
          structure.loading && !current ? 'Loading your answers.' : undefined
        }
        error={
          structure.error && !current
            ? 'Your answers could not be read.'
            : undefined
        }
        onRetry={() => void structure.refetch()}
      >
        {current ? (
          <Stack>
            {returnHref ? (
              <Button asChild variant="outline">
                <Link to={returnHref}>Back to Launch Studio</Link>
              </Button>
            ) : null}
            {current.siteCount > 1 || current.operationCount > 1 ? (
              <Notice tone="info">
                {[
                  current.siteCount > 1
                    ? `You have ${current.siteCount} locations open.`
                    : '',
                  current.operationCount > 1
                    ? `You have ${current.operationCount} separately run programs open.`
                    : '',
                  'Close the others before answering No.',
                ]
                  .filter(Boolean)
                  .join(' ')}
              </Notice>
            ) : null}
            <OperationForm
              compact
              draftKey={`structure:${organizationId}:${current.multipleSites}:${current.multipleOperations}`}
              fields={[
                {
                  name: 'sites',
                  label: 'Will you teach at more than one location?',
                  type: 'select',
                  required: true,
                  options: answers,
                  initialValue: current.multipleSites ? 'yes' : 'no',
                },
                {
                  name: 'operations',
                  label:
                    'Will you run separate programs with their own staff, enrollment and records?',
                  description:
                    'For example, a district that runs an adult school and a summer academy.',
                  type: 'select',
                  required: true,
                  options: answers,
                  initialValue: current.multipleOperations ? 'yes' : 'no',
                },
              ]}
              submitLabel="Save answers"
              successLabel="Answers saved."
              renderResult={() => null}
              onSubmit={async (values) =>
                unwrap(
                  await client.PUT(organizationStructurePath, {
                    headers: { 'x-becomuna-organization': organizationId },
                    params: { path: { organizationId } },
                    body: {
                      multipleSites: formText(values['sites']) === 'yes',
                      multipleOperations:
                        formText(values['operations']) === 'yes',
                    },
                  }),
                )
              }
              refresh={[structure.refetch]}
            />
          </Stack>
        ) : null}
      </QueryState>
    </Panel>
  );
}
