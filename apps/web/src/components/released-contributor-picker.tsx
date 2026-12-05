import {
  Button,
  EmptyState,
  Inline,
  PersonMark,
  QueryState,
  Select,
  Stack,
  Typography,
  WorkspaceNotice,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import {
  featuredRoleOptions,
  type FeaturedRole,
} from '../lib/featured-people.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type WebsiteScope = {
  organizationId: string;
  operationId: string;
  siteId: string;
  websiteId: string;
};

interface ContributorSelection {
  consentId: string;
  profileVersionId: string;
  displayName: string;
  title: string;
  role: FeaturedRole;
}

function isSelection(value: unknown): value is ContributorSelection {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const row = value as Record<string, unknown>;
  return (
    typeof row['consentId'] === 'string' &&
    typeof row['profileVersionId'] === 'string' &&
    typeof row['displayName'] === 'string' &&
    typeof row['title'] === 'string' &&
    featuredRoleOptions.some((option) => option.value === row['role'])
  );
}

function selections(value: unknown): ContributorSelection[] {
  return Array.isArray(value) ? value.filter(isSelection).slice(0, 30) : [];
}

/** Persist only ordered consent, version and role references. */
export function websiteContributorReferences(value: unknown) {
  return selections(value).map(({ consentId, profileVersionId, role }) => ({
    consentId,
    profileVersionId,
    role,
  }));
}

export function ReleasedContributorPicker({
  scope,
  id,
  value,
  onChange,
  disabled,
}: {
  scope: WebsiteScope;
  id: string;
  value: unknown;
  onChange: (value: unknown) => void;
  disabled: boolean;
}) {
  const { context } = useApiContext();
  const { scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const cursor = cursors[cursors.length - 1];
  const approved = useSdkQuery(
    `${scopeKey}:website:${scope.websiteId}:released-profiles:${cursor ?? 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/professional-profiles',
          {
            headers: { 'x-becomuna-organization': scope.organizationId },
            params: {
              path: scope,
              query: { limit: 50, ...(cursor ? { cursor } : {}) },
            },
            signal,
            cache: 'no-store',
          },
        ),
      ),
  );
  const selected = selections(value);
  const locked = disabled || approved.loading;

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= selected.length) return;
    const item = selected[index];
    const other = selected[target];
    if (!item || !other) return;
    const next = [...selected];
    next[index] = other;
    next[target] = item;
    onChange(next);
  }

  return (
    <Stack id={id} gap="standard">
      <WorkspaceNotice tone="info">
        Only profiles released to this website can be featured. These selections
        do not assign teaching authority. Withdrawn permissions are checked
        again when the draft is created or published.
      </WorkspaceNotice>
      <QueryState
        loading={
          approved.loading ? 'Loading approved contributors.' : undefined
        }
        error={
          approved.error instanceof Error ? approved.error.message : undefined
        }
        onRetry={() => void approved.refetch()}
        isEmpty={!approved.loading && approved.data?.items.length === 0}
        empty={<EmptyState title="No profiles released to this website" />}
      >
        {!approved.loading && !approved.error ? (
          <ul className="workspace-list">
            {approved.data?.items.map((item) => {
              const added = selected.some(
                (entry) => entry.consentId === item.consentId,
              );
              return (
                <li key={item.consentId}>
                  <Inline align="start">
                    <PersonMark name={item.profile.displayName} />
                    <Stack gap="compact">
                      <strong>{item.profile.displayName}</strong>
                      <Typography as="p" tone="muted">
                        {item.profile.title}
                      </Typography>
                    </Stack>
                  </Inline>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={locked || added || selected.length >= 30}
                    onClick={() =>
                      onChange([
                        ...selected,
                        {
                          consentId: item.consentId,
                          profileVersionId: item.profileVersionId,
                          displayName: item.profile.displayName,
                          title: item.profile.title,
                          role: 'faculty',
                        },
                      ])
                    }
                  >
                    {added ? 'Added' : 'Feature contributor'}
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </QueryState>
      <Inline>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={locked || cursors.length <= 1}
          onClick={() => setCursors((current) => current.slice(0, -1))}
        >
          Previous
        </Button>
        <span>Page {cursors.length}</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={locked || !approved.data?.nextCursor}
          onClick={() => {
            const next = approved.data?.nextCursor;
            if (next) setCursors((current) => [...current, next]);
          }}
        >
          Next
        </Button>
      </Inline>
      <Typography as="h3" variant="subheading">
        Featured contributors ({selected.length}/30)
      </Typography>
      {selected.length === 0 ? (
        <p>No contributors selected.</p>
      ) : (
        <ol className="workspace-list">
          {selected.map((item, index) => (
            <li key={item.consentId}>
              <strong>{item.displayName}</strong>
              <Typography as="p" tone="muted">
                {item.title}
              </Typography>
              <Select
                aria-label={`Presentation role for ${item.displayName}`}
                disabled={disabled}
                value={item.role}
                onChange={(event) => {
                  const role = featuredRoleOptions.find(
                    (option) => option.value === event.target.value,
                  )?.value;
                  if (!role) return;
                  onChange(
                    selected.map((entry) =>
                      entry.consentId === item.consentId
                        ? { ...entry, role }
                        : entry,
                    ),
                  );
                }}
              >
                {featuredRoleOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
              <Inline>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={disabled || index === 0}
                  aria-label={`Move ${item.displayName} earlier`}
                  onClick={() => move(index, -1)}
                >
                  Move up
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={disabled || index === selected.length - 1}
                  aria-label={`Move ${item.displayName} later`}
                  onClick={() => move(index, 1)}
                >
                  Move down
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  aria-label={`Remove ${item.displayName}`}
                  onClick={() =>
                    onChange(
                      selected.filter(
                        (entry) => entry.consentId !== item.consentId,
                      ),
                    )
                  }
                >
                  Remove
                </Button>
              </Inline>
            </li>
          ))}
        </ol>
      )}
    </Stack>
  );
}
