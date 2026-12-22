import {
  Button,
  EmptyState,
  InstructionalMedia,
  Notice,
  Panel,
  QueryState,
} from '@becomuna/brentwood';
import { useRef, useState } from 'react';
import { unwrap } from '../lib/api.js';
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
  const { client } = useApiContext();
  const { headers, scopeKey } = useSession();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [previewAssetId, setPreviewAssetId] = useState<string>();
  const [previewError, setPreviewError] = useState('');
  const media = useSdkQuery(
    `${scopeKey}:classroom-rehearsal:${occurrenceId}:${enabled ? 'on' : 'off'}`,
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
    `${scopeKey}:classroom-rehearsal-preview:${occurrenceId}:${previewAssetId ?? ''}:${enabled ? 'on' : 'off'}`,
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
          loading={media.loading ? 'Loading rehearsal media.' : undefined}
          error={
            media.error
              ? messageOf(media.error, 'Rehearsal unavailable.')
              : undefined
          }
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
              <InstructionalMedia
                title={selected.title}
                showTitle={false}
                state={
                  preview.error
                    ? {
                        kind: 'error',
                        message: messageOf(
                          preview.error,
                          'Preview unavailable.',
                        ),
                      }
                    : previewError
                      ? { kind: 'error', message: previewError }
                      : preview.data
                        ? { kind: 'ready', src: preview.data }
                        : { kind: 'loading' }
                }
                onActivate={() => {
                  setPreviewError('');
                  void preview.refetch();
                }}
                videoRef={videoRef}
                onError={() => setPreviewError('Playback failed.')}
              />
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
