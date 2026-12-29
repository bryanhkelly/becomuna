import { Combobox } from '@becomuna/brentwood';
import { useState, type FormEvent } from 'react';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useDebounced } from '../lib/use-debounced.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';
import { RecordAction, RecordList } from './school-operations.js';

/** Finds an active site by its name or its organization's. */
function HomeSiteChoice({
  id,
  value,
  onChange,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<{ value: string; label: string }>();
  const search = useDebounced(text.trim());
  const found = useSdkQuery(
    `${scopeKey}:home-site-choices:${search}`,
    async (signal) =>
      search.length < 3
        ? { items: [] }
        : unwrap(
            await client.GET('/api/v1/me/home-site-choices', {
              headers,
              signal,
              params: { query: { query: search } },
            }),
          ),
  );
  const listed = (found.data?.items ?? []).map((item) => ({
    value: item.siteId,
    label: item.siteName,
    description: [item.organizationName, item.locality]
      .filter(Boolean)
      .join(', '),
  }));
  const options =
    chosen &&
    chosen.value === value &&
    !listed.some((item) => item.value === value)
      ? [chosen, ...listed]
      : listed;
  return (
    <div
      onInput={(event: FormEvent<HTMLDivElement>) => {
        if (event.target instanceof HTMLInputElement)
          setText(event.target.value);
      }}
    >
      <Combobox
        id={id}
        options={options}
        value={value}
        onValueChange={(next) => {
          setChosen(options.find((option) => option.value === next));
          onChange(next);
        }}
        placeholder="Type its name"
        emptyMessage={
          search.length < 3
            ? 'Type at least three letters.'
            : found.loading
              ? 'Searching…'
              : found.error
                ? 'The search did not work. Try again.'
                : 'Nothing found. It may not be on Becomuna yet.'
        }
        disabled={disabled}
        required
      />
    </div>
  );
}

/** The optional home church or community of the person and their children. */
export function AccountHomeSites() {
  const { client, headers, scopeKey } = useScopedSdk();
  const homes = useSdkQuery(`${scopeKey}:home-sites`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/home-sites', { headers, signal })),
  );
  const people = homes.data?.items ?? [];
  const nameOf = (person: (typeof people)[number]) =>
    person.isSelf ? 'You' : `${person.givenName} ${person.familyName}`;
  const save = async (personId: string, siteId: string | null) =>
    unwrap(
      await client.PUT('/api/v1/me/home-sites/{personId}', {
        headers,
        params: { path: { personId } },
        body: { siteId },
      }),
    );
  return (
    <section>
      <h3>Home church or community</h3>
      <p>
        Optional. It counts you as one of its members in its reports. It sees
        only a number, not your name or what you take part in.
      </p>
      <RecordList
        query={homes}
        items={homes.data?.items}
        empty="No one to show."
      >
        {(person) => (
          <div key={person.personId}>
            <p>
              {nameOf(person)}:{' '}
              {person.home
                ? `${person.home.siteName}, ${person.home.organizationName}`
                : 'None chosen'}
            </p>
            {person.home ? (
              <RecordAction
                label={`Remove ${person.home.siteName} for ${person.isSelf ? 'yourself' : person.givenName}`}
                accepted="Removed."
                secondary
                refresh={[homes.refetch]}
                run={() => save(person.personId, null)}
              />
            ) : null}
          </div>
        )}
      </RecordList>
      {people.length ? (
        <OperationForm
          fields={[
            ...(people.length > 1
              ? [
                  {
                    name: 'personId' as const,
                    label: 'For',
                    type: 'select' as const,
                    required: true,
                    options: people.map((person) => ({
                      value: person.personId,
                      label: nameOf(person),
                    })),
                  },
                ]
              : []),
            {
              name: 'siteId' as const,
              label: 'Church or community',
              required: true,
              renderControl: ({ id, value, onChange, disabled }) => (
                <HomeSiteChoice
                  id={id}
                  value={formText(value)}
                  onChange={onChange}
                  disabled={disabled}
                />
              ),
            },
          ]}
          submitLabel="Save home"
          successLabel="Home saved."
          refresh={[homes.refetch]}
          onSubmit={async (values) => {
            await save(
              formText(values['personId']) || (people[0]?.personId ?? ''),
              formText(values['siteId']),
            );
          }}
        />
      ) : null}
    </section>
  );
}
