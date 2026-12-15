import { Button, Notice, Panel } from '@becomuna/brentwood';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createBecomunaClient } from '@becomuna/sdk';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { webConfiguration } from '../lib/config.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { type Playback, projectedPosition } from '../lib/classroom-playback.js';

export function ClassroomVideo({
  runId,
  playback,
  presentation = false,
  pairingToken,
}: {
  runId: string;
  playback: Playback;
  presentation?: boolean;
  pairingToken?: string;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const publicClient = useMemo(
    () =>
      createBecomunaClient({
        baseUrl: webConfiguration.apiBaseUrl.replace(/\/$/, ''),
      }),
    [],
  );
  const client = useMemo(() => createApi(context), [context]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [muted, setMuted] = useState(true);
  const [retries, setRetries] = useState(0);
  const observed = useMemo(() => performance.now(), [playback]);
  const assetId = playback.assetId;
  const source = useSdkQuery(
    pairingToken
      ? `presentation-media:${runId}:${assetId}`
      : `${scopeKey}:classroom-media:${runId}:${assetId}`,
    async (signal) => {
      const result = unwrap(
        pairingToken
          ? await publicClient.POST(
              '/api/v1/class-runs/{runId}/presentation/media/{assetId}/download',
              {
                signal,
                params: { path: { runId, assetId } },
                body: { pairingToken },
              },
            )
          : await client.POST(
              '/api/v1/class-runs/{runId}/media/{assetId}/download',
              {
                headers,
                signal,
                params: { path: { runId, assetId } },
              },
            ),
      );
      if (
        result.assetId !== assetId ||
        new URL(result.url).protocol !== 'https:'
      ) {
        throw new Error('Media authorization unavailable.');
      }
      return result.url;
    },
  );

  const synchronize = useCallback(() => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    const target = Math.min(
      video.duration,
      projectedPosition(playback, performance.now() - observed),
    );
    if (Math.abs(video.currentTime - target) > 1.25 || !playback.playing) {
      video.currentTime = target;
    }
    if (playback.playing && target < video.duration) {
      void video
        .play()
        .then(() => setBlocked(false))
        .catch(() => setBlocked(true));
    } else {
      video.pause();
    }
  }, [observed, playback]);

  useEffect(() => {
    synchronize();
  }, [synchronize, source.data]);

  const { error, loading, refetch } = source;
  useEffect(() => {
    if ((!error && !mediaError) || loading || retries >= 3) return;
    const timer = window.setTimeout(
      () => {
        setRetries((count) => count + 1);
        setMediaError(false);
        void refetch();
      },
      1000 * 2 ** retries,
    );
    return () => window.clearTimeout(timer);
  }, [error, loading, mediaError, refetch, retries]);

  const video = (
    <>
      {source.error || mediaError ? (
        <Notice tone="attention">
          Video unavailable. Request a fresh authorized video link.
        </Notice>
      ) : null}
      {source.data && !mediaError && !source.loading ? (
        presentation ? (
          <video
            ref={videoRef}
            className="classroom-video classroom-video-presentation"
            src={source.data}
            aria-label={playback.title}
            muted={muted}
            playsInline
            preload="metadata"
            onLoadedMetadata={synchronize}
            onPlaying={() => setRetries(0)}
            onError={() => setMediaError(true)}
          />
        ) : (
          <video
            ref={videoRef}
            className="classroom-video classroom-video-console"
            src={source.data}
            aria-label={playback.title}
            muted={muted}
            playsInline
            preload="metadata"
            onLoadedMetadata={synchronize}
            onPlaying={() => setRetries(0)}
            onError={() => setMediaError(true)}
          />
        )
      ) : null}
      <div className="action-row">
        <Button
          type="button"
          variant="secondary"
          onClick={() => setMuted((value) => !value)}
        >
          {muted ? 'Enable sound' : 'Mute sound'}
        </Button>
        {blocked && (
          <Button type="button" onClick={synchronize}>
            Enable playback
          </Button>
        )}
        {(source.error || mediaError) && (
          <Button
            type="button"
            onClick={() => {
              setRetries(0);
              setMediaError(false);
              source.setData(undefined);
              void source.refetch();
            }}
          >
            Retry video
          </Button>
        )}
      </div>
      {!presentation ? (
        <p>
          {playback.playing
            ? 'Following classroom playback'
            : 'Paused by facilitator'}
        </p>
      ) : null}
    </>
  );

  if (presentation) {
    return (
      <div>
        <h3 className="classroom-presentation-title">{playback.title}</h3>
        {video}
      </div>
    );
  }

  return <Panel title={playback.title}>{video}</Panel>;
}
