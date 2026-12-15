import {
  Button,
  EmptyState,
  Notice,
  Panel,
  QueryState,
} from '@becomuna/brentwood';
import { useMemo, useRef, useState } from 'react';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function isPlayable(contentType: string): boolean {
  return contentType.startsWith('video/') || contentType.startsWith('audio/');
}

export function ClassroomRehearsalPanel({
  occurrenceId,
  enabled,
}: {
  occurrenceId: string;
  enabled: boolean;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [previewAssetId, setPreviewAssetId] = useState<string>();
  const [previewError, setPreviewError] = useState('');
  const media = useSdkQuery(
    `${scopeKey}:classroom-rehearsal:${occurrenceId}`,
    async (signal) => {
      if (!enabled) return null;
      return unwrap(
        await client.GET(
          '/api/v1/class-sessions/{occurrenceId}/rehearsal/media',
          {
            headers,
            signal,
            params: { path: { occurrenceId } },
          },
        ),
      );
    },
  );
  const preview = useSdkQuery(
    `${scopeKey}:classroom-rehearsal-preview:${occurrenceId}:${previewAssetId ?? ''}`,
    async (signal) => {
      if (!enabled || !previewAssetId) return null;
      const result = unwrap(
        await client.POST(
          '/api/v1/class-sessions/{occurrenceId}/rehearsal/media/{assetId}/download',
          {
            headers,
            signal,
            params: { path: { occurrenceId, assetId: previewAssetId } },
          },
        ),
      );
      if (
        result.assetId !== previewAssetId ||
        new URL(result.url).protocol !== 'https:'
      ) {
        throw new Error('Rehearsal media unavailable.');
      }
      return result.url;
    },
  );

  const selected = media.data?.items.find(
    (item) => item.assetId === previewAssetId,
  );

  return (
    <Panel
      title="Session rehearsal"
      description="Preview authorized instructional video before opening the live classroom run."
    >
      {!enabled ? (
        <Notice tone="info">
          Rehearsal is available only while this session is scheduled and no
          live run is open.
        </Notice>
      ) : (
        <QueryState
          loading={
            media.loading ? 'Loading rehearsal media.' : undefined
          }
          error={media.error ? messageOf(media.error, 'Rehearsal unavailable.') : undefined}
          onRetry={() => void media.refetch()}
          isEmpty={!media.loading && !media.data?.items.length}
          empty={
            <EmptyState
              title="No rehearsal media"
              description="This session has no authorized instructional video to preview yet."
            />
          }
        >
          <ul className="workspace-list">
            {media.data?.items.map((item) => (
              <li key={item.assetId}>
                <strong>{item.title}</strong>
                <small>{item.contentType}</small>
                <div className="action-row">
                  <Button
                    type="button"
                    variant={
                      previewAssetId === item.assetId ? 'default' : 'secondary'
                    }
                    disabled={!isPlayable(item.contentType)}
                    onClick={() => {
                      setPreviewError('');
                      setPreviewAssetId(item.assetId);
                    }}
                  >
                    {previewAssetId === item.assetId ? 'Previewing' : 'Preview'}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          {selected && isPlayable(selected.contentType) ? (
            <div className="form-stack">
              {preview.loading ? <p>Loading preview…</p> : null}
              {preview.error ? (
                <Notice tone="attention">
                  {messageOf(preview.error, 'Preview unavailable.')}
                </Notice>
              ) : null}
              {preview.data ? (
                <video
                  ref={videoRef}
                  controls
                  playsInline
                  preload="metadata"
                  src={preview.data}
                  aria-label={selected.title}
                  onError={() => setPreviewError('Playback failed.')}
                  style={{ width: '100%', maxHeight: '24rem' }}
                />
              ) : null}
              {previewError ? (
                <Notice tone="attention">{previewError}</Notice>
              ) : null}
              <Notice tone="info">
                Rehearsal preview does not open pairing, record attendance, or
                start synchronized classroom playback.
              </Notice>
            </div>
          ) : null}
        </QueryState>
      )}
    </Panel>
  );
}