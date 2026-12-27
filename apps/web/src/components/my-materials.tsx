import { Button, Panel, RecordList, RecordRow } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import { useMyMaterials } from '../lib/materials.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

/** Files the person bought or was bought, shown once there is one. */
export function MyMaterials() {
  const { client, headers } = useScopedSdk();
  const materials = useMyMaterials();
  const download = useSdkMutation<string>();
  const items = materials.data?.items ?? [];
  if (!items.length) return null;
  return (
    <Panel title="Materials" description="Files you can download at any time.">
      <MutationNotice
        error={download.error}
        refreshError={undefined}
        accepted={undefined}
      />
      <RecordList label="Materials" presentation="plain">
        {items.map((item) => (
          <RecordRow
            key={item.entitlementId}
            title={item.title}
            detail={`${item.forName ? `For ${item.forName} · ` : ''}${item.fileName} · ${formatDate(item.receivedAt)}`}
            actions={
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={`Download ${item.title}`}
                disabled={download.pending}
                onClick={() =>
                  void download.execute(
                    async () =>
                      unwrap(
                        await client.POST(
                          '/api/v1/me/materials/{entitlementId}/download',
                          {
                            headers,
                            params: {
                              path: { entitlementId: item.entitlementId },
                            },
                          },
                        ),
                      ).url,
                    {
                      intent: item.entitlementId,
                      onAccepted: (url) => window.location.assign(url),
                    },
                  )
                }
              >
                Download
              </Button>
            }
          />
        ))}
      </RecordList>
    </Panel>
  );
}
