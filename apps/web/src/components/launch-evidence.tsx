import { Button, Notice, QueryState, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import type { paths } from '@becomuna/sdk';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

const inputPath =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/inputs/{inputId}' as const;
type Target = Omit<
  paths[typeof inputPath]['get']['parameters']['path'],
  'inputId'
>;
type Anchor = {
  inputId: string;
  start?: number | undefined;
  end?: number | undefined;
};

export function LaunchEvidence({
  target,
  anchors,
}: {
  target: Target;
  anchors: readonly Anchor[] | undefined;
}) {
  const [open, setOpen] = useState(false);
  if (!anchors?.length) return null;
  return (
    <Stack>
      <Button
        variant="outline"
        size="sm"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Hide evidence' : `Inspect evidence (${anchors.length})`}
      </Button>
      {open
        ? anchors.map((anchor, index) => (
            <EvidencePassage
              key={`${anchor.inputId}:${anchor.start}:${anchor.end}:${index}`}
              target={target}
              anchor={anchor}
            />
          ))
        : null}
    </Stack>
  );
}
function EvidencePassage({
  target,
  anchor,
}: {
  target: Target;
  anchor: Anchor;
}) {
  const { client, scopeKey } = useScopedSdk();
  const source = useSdkQuery(
    JSON.stringify([scopeKey, 'launch-evidence', target, anchor.inputId]),
    async (signal) =>
      unwrap(
        await client.GET(inputPath, {
          headers: { 'x-becomuna-organization': target.organizationId },
          params: { path: { ...target, inputId: anchor.inputId } },
          signal,
        }),
      ),
  );
  const input = source.data;
  const characters = [...(input?.content ?? '')];
  const start = anchor.start;
  const end = anchor.end;
  const valid =
    start !== undefined &&
    end !== undefined &&
    Number.isSafeInteger(start) &&
    Number.isSafeInteger(end) &&
    start >= 0 &&
    end > start &&
    end <= characters.length;
  return (
    <QueryState
      loading={source.loading ? 'Loading retained evidence.' : undefined}
      error={source.error instanceof Error ? source.error.message : undefined}
      onRetry={() => void source.refetch()}
    >
      {input ? (
        input.redactedAt ? (
          <Notice tone="attention">
            The cited source was redacted. Its original passage is no longer
            available.
          </Notice>
        ) : (
          <Stack>
            <strong>{input.label}</strong>
            <small>
              Rights basis: {input.rightsBasis.replaceAll('_', ' ')}
            </small>
            {valid ? (
              <blockquote>{characters.slice(start, end).join('')}</blockquote>
            ) : (
              <p>
                {input.kind === 'text'
                  ? 'Exact passage unavailable; inspect the retained source.'
                  : 'Reference only; extracted passage is not available.'}
              </p>
            )}
          </Stack>
        )
      ) : null}
    </QueryState>
  );
}
