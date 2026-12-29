import { Stack } from '@becomuna/brentwood';
import { AccountHomeSites } from './account-home-sites.js';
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

const relationships = {
  current: 'Enrolled',
  pending: 'Applied or waiting for a place',
  on_record: 'The school has a record of you or your child',
  past: 'Past',
} as const;

function FollowSite({
  item,
  following,
  refresh,
}: {
  item: { siteId: string; siteName: string };
  following: boolean;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  return (
    <RecordAction
      label={`${following ? 'Stop following' : 'Follow'} ${item.siteName}`}
      accepted={following ? 'You no longer follow this site.' : 'Following.'}
      secondary
      refresh={[refresh]}
      run={async () =>
        unwrap(
          await client.POST('/api/v1/me/favorite-sites/{siteId}', {
            headers,
            params: { path: { siteId: item.siteId } },
            body: { favorite: !following },
          }),
        )
      }
    />
  );
}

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
  const followed = new Set(favorites.data?.items.map((item) => item.siteId));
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
      <AccountHomeSites />
      <section>
        <h3>Your sites</h3>
        <RecordList
          query={related}
          items={related.data?.items}
          empty="No sites yet. A site appears here when you apply to or join a program there."
        >
          {(item) => (
            <Stack key={item.siteId}>
              <p>
                {item.siteName}, {item.organizationName}:{' '}
                {relationships[item.relationship]}
              </p>
              <FollowSite
                item={item}
                following={followed.has(item.siteId)}
                refresh={favorites.refetch}
              />
            </Stack>
          )}
        </RecordList>
      </section>
      <section>
        <h3>Sites you follow</h3>
        <p>
          Following is private to you. It does not enroll you or share your
          details with the site.
        </p>
        <RecordList
          query={favorites}
          items={favorites.data?.items}
          empty="You do not follow any sites."
        >
          {(item) => (
            <Stack key={item.siteId}>
              <p>
                {item.siteName}, {item.organizationName}
              </p>
              <FollowSite item={item} following refresh={favorites.refetch} />
            </Stack>
          )}
        </RecordList>
      </section>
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
