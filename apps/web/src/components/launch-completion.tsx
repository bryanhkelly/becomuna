import { Notice, Panel, Stack } from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { siteSettingsHref } from '../lib/site-paths.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import type { LaunchTarget } from './launch-foundation-workspace.js';
import { OperationForm } from './operation-form.js';

/** Finishing a site's launch, and what a finished launch means. */
export function LaunchCompletion({
  target,
  state,
  tasksLeft,
  refresh,
}: {
  target: LaunchTarget;
  state: string;
  /** Launch tasks not done yet, once they are counted. */
  tasksLeft: number | undefined;
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client } = useScopedSdk();
  if (state === 'completed')
    return (
      <Notice tone="success">
        This launch is finished. Its answers stay here to read.{' '}
        <Link to={siteSettingsHref(target)}>
          Change the site in site settings
        </Link>
        .
      </Notice>
    );
  if (state === 'cancelled') return null;
  return (
    <Panel
      title="Finish the launch"
      description="Finish once the site has launch approval and every launch task is done. The launch then becomes read-only, and the site is no longer listed as unfinished setup."
    >
      <Stack>
        {tasksLeft ? (
          <Notice tone="info">
            {tasksLeft === 1
              ? '1 launch task is not done yet.'
              : `${String(tasksLeft)} launch tasks are not done yet.`}
          </Notice>
        ) : null}
        <OperationForm
          fields={[]}
          submitLabel="Finish launch"
          successLabel="Launch finished."
          refresh={refresh}
          onSubmit={async () =>
            unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/completion',
                {
                  headers: {
                    'x-becomuna-organization': target.organizationId,
                  },
                  params: { path: target },
                },
              ),
            )
          }
        />
      </Stack>
    </Panel>
  );
}
