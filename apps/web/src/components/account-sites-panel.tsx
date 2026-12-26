import { Stack } from '@becomuna/brentwood';
import { OperationForm, formText } from './operation-form.js';
import { RecordAction, RecordList } from './school-operations.js';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

const purposes = {
  enrollment: 'Enrollment',
  family_contact: 'Family contact',
  staff_contact: 'Staff contact',
} as const;
type Purpose = keyof typeof purposes;

export function AccountSitesPanel() {
  const { client, headers, scopeKey } = useScopedSdk();
  const favorites = useSdkQuery(`${scopeKey}:favorite-sites`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/favorite-sites', { headers, signal })),
  );
  const shares = useSdkQuery(
    `${scopeKey}:site-contact-shares`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/site-contact-shares', { headers, signal }),
      ),
  );
  const related = useSdkQuery(`${scopeKey}:related-sites`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/related-sites', { headers, signal })),
  );
  const siteOptions = [
    ...new Map(
      [...(related.data?.items ?? []), ...(favorites.data?.items ?? [])].map(
        (item) => [item.siteId, item],
      ),
    ).values(),
  ].map((item) => ({
    value: item.siteId,
    label: `${item.siteName}, ${item.organizationName}`,
  }));
  return (
    <Stack>
      <OperationForm
        fields={[
          {
            name: 'siteId',
            label: 'Site',
            type: 'select',
            required: true,
            options: siteOptions,
          },
          {
            name: 'favorite',
            label: 'Save this site',
            type: 'select',
            required: true,
            options: [
              { value: 'true', label: 'Save' },
              { value: 'false', label: 'Remove' },
            ],
          },
        ]}
        submitLabel="Update saved sites"
        successLabel="Saved sites updated."
        refresh={[favorites.refetch]}
        onSubmit={async (values) =>
          unwrap(
            await client.POST('/api/v1/me/favorite-sites/{siteId}', {
              headers,
              params: { path: { siteId: formText(values['siteId']).trim() } },
              body: { favorite: formText(values['favorite']) === 'true' },
            }),
          )
        }
      />
      <RecordList
        query={favorites}
        items={favorites.data?.items}
        empty="No saved sites."
      >
        {(item) => (
          <p key={item.siteId}>
            {item.siteName}, {item.organizationName}
          </p>
        )}
      </RecordList>
      <OperationForm
        fields={[
          {
            name: 'siteId',
            label: 'Site',
            type: 'select',
            required: true,
            options: siteOptions,
          },
          {
            name: 'purpose',
            label: 'Purpose',
            type: 'select',
            required: true,
            options: Object.entries(purposes).map(([value, label]) => ({
              value,
              label,
            })),
          },
          {
            name: 'decision',
            label: 'Decision',
            type: 'select',
            required: true,
            options: [
              { value: 'granted', label: 'Share contact details' },
              { value: 'revoked', label: 'Stop sharing' },
            ],
          },
        ]}
        submitLabel="Update contact sharing"
        successLabel="Contact sharing updated."
        refresh={[shares.refetch]}
        onSubmit={async (values) =>
          unwrap(
            await client.POST('/api/v1/me/site-contact-shares', {
              headers,
              body: {
                siteId: formText(values['siteId']).trim(),
                purpose: formText(values['purpose']) as Purpose,
                decision: formText(values['decision']) as 'granted' | 'revoked',
                idempotencyKey: String(values.idempotencyKey),
              },
            }),
          )
        }
      />
      <RecordList
        query={shares}
        items={shares.data?.items}
        empty="Contact details are not shared with a site."
      >
        {(item) => (
          <Stack key={item.id}>
            <p>
              {item.siteName}: {purposes[item.purpose as Purpose]} ({item.state}
              )
            </p>
            {item.state === 'granted' ? (
              <RecordAction
                label={`Stop sharing with ${item.siteName}`}
                accepted="Sharing stopped."
                secondary
                refresh={[shares.refetch]}
                run={async () =>
                  unwrap(
                    await client.POST('/api/v1/me/site-contact-shares', {
                      headers,
                      body: {
                        siteId: item.siteId,
                        purpose: item.purpose as Purpose,
                        decision: 'revoked',
                        shareId: item.id,
                        idempotencyKey: crypto.randomUUID(),
                      },
                    }),
                  )
                }
              />
            ) : null}
          </Stack>
        )}
      </RecordList>
    </Stack>
  );
}
