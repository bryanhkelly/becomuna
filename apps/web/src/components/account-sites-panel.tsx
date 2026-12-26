import { Button, Stack } from '@becomuna/brentwood';
import { OperationForm, formText } from './operation-form.js';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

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
  return (
    <Stack>
      <OperationForm
        fields={[
          { name: 'siteId', label: 'Site', required: true },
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
      <ul>
        {(favorites.data?.items ?? []).map((item) => (
          <li key={item.siteId}>
            {item.siteName} · {item.organizationName}
          </li>
        ))}
      </ul>
      <OperationForm
        fields={[
          { name: 'siteId', label: 'Site', required: true },
          {
            name: 'purpose',
            label: 'Purpose',
            type: 'select',
            required: true,
            options: [
              { value: 'enrollment', label: 'Enrollment' },
              { value: 'family_contact', label: 'Family contact' },
              { value: 'staff_contact', label: 'Staff contact' },
            ],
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
                purpose: formText(values['purpose']) as
                  'enrollment' | 'family_contact' | 'staff_contact',
                decision: formText(values['decision']) as 'granted' | 'revoked',
                idempotencyKey: String(values.idempotencyKey),
              },
            }),
          )
        }
      />
      <ul>
        {(shares.data?.items ?? []).map((item) => (
          <li key={item.id}>
            {item.siteName}: {item.purpose} ({item.state})
            {item.state === 'granted' ? (
              <Button
                variant="secondary"
                onClick={() =>
                  void (async () => {
                    unwrap(
                      await client.POST('/api/v1/me/site-contact-shares', {
                        headers,
                        body: {
                          siteId: item.siteId,
                          purpose: item.purpose as
                            'enrollment' | 'family_contact' | 'staff_contact',
                          decision: 'revoked',
                          shareId: item.id,
                          idempotencyKey: crypto.randomUUID(),
                        },
                      }),
                    );
                    await shares.refetch();
                  })()
                }
              >
                Stop sharing
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </Stack>
  );
}
