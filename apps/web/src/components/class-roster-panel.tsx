import {
  Button,
  EmptyState,
  Field,
  Inline,
  Input,
  Notice,
  Panel,
  Select,
} from '@becomuna/brentwood';
import { CollectionState } from './collection-state.js';
import { useState } from 'react';
import type { paths } from '@becomuna/sdk';
import { PersonRecordLinks } from './person-record-links.js';
import { formatDateTime } from '../lib/format.js';
import type { QueryResult } from '../lib/query.js';
import type { SharedRecords } from '../lib/shared-records.js';

type Roster =
  paths['/api/v1/classes/{classId}/roster']['get']['responses'][200]['content']['application/json'];

export function ClassRosterPanel({
  classId,
  roster,
  shared,
  personPageOrganization,
}: {
  classId: string;
  /** From `usePersonPageOrganization`, to open the pages the viewer can. */
  personPageOrganization?: (personId: string) => string | undefined;
  /** From `useSharedRecords`, for the class's own teachers. */
  shared?: SharedRecords;
  roster: Pick<
    QueryResult<Roster & { complete?: boolean }>,
    'data' | 'loading' | 'error' | 'refetch'
  >;
}) {
  const [search, setSearch] = useState('');
  const [state, setState] = useState('');
  const items = roster.data?.items ?? [];
  const states = [...new Set(items.map((item) => item.state))].sort();
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const matches = items.filter(
    (item) =>
      (!state || item.state === state) &&
      (!normalizedSearch ||
        `${item.givenName} ${item.familyName}`
          .toLocaleLowerCase()
          .includes(normalizedSearch)),
  );
  return (
    <Panel
      title="Class roster"
      description="Only learner records permitted for the current teaching or facilitation context are shown."
    >
      <CollectionState
        query={{
          ...roster,
          data: roster.data
            ? {
                complete:
                  roster.data.complete ?? roster.data.nextCursor === null,
              }
            : undefined,
        }}
        itemCount={roster.data?.items.length ?? 0}
        loadingLabel="Loading roster."
        emptyLabel="No one is on this roster yet"
        emptyDescription="A learner appears here after sharing their record with you, on My Learning under Records. Follow up lists everyone who is enrolled."
        incompleteLabel="More roster records may exist than are shown here."
      >
        {items.length ? (
          <Inline>
            <Field label="Find a learner">
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </Field>
            <Field label="Enrollment status">
              <Select
                value={state}
                onChange={(event) => setState(event.target.value)}
              >
                <option value="">All statuses</option>
                {states.map((value) => (
                  <option key={value} value={value}>
                    {value.replaceAll('_', ' ')}
                  </option>
                ))}
              </Select>
            </Field>
            <Button
              variant="ghost"
              disabled={!search && !state}
              onClick={() => {
                setSearch('');
                setState('');
              }}
            >
              Clear filters
            </Button>
          </Inline>
        ) : null}
        {items.length > 0 && matches.length === 0 ? (
          <EmptyState title="No matching learners in the loaded roster" />
        ) : null}
        {shared?.failed ? (
          <Notice tone="attention">
            Which records are shared with you could not be loaded.
          </Notice>
        ) : null}
        <ul className="workspace-list">
          {matches.map((item) => (
            <li key={item.id}>
              <strong>{`${item.givenName} ${item.familyName}`}</strong>
              <span>{item.state}</span>
              <small>{item.creditMode}</small>
              {shared?.until.has(item.personId) ? (
                <small>
                  Shared with you until{' '}
                  {formatDateTime(shared.until.get(item.personId))}
                </small>
              ) : null}
              <PersonRecordLinks
                personId={item.personId}
                classId={classId}
                organizationId={personPageOrganization?.(item.personId)}
                label={`Records for ${item.givenName} ${item.familyName}`}
              />
            </li>
          ))}
        </ul>
      </CollectionState>
    </Panel>
  );
}
