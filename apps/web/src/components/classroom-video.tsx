import {
  Button,
  Inline,
  InstructionalMedia,
  Panel,
  Stack,
  Typography,
  type InstructionalMediaState,
} from '@becomuna/brentwood';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { publicApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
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
  const { client } = useApiContext();
  const { headers, scopeKey } = useSession();
  const publicClient = publicApi();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [muted, setMuted] = useState(true);
  const [retries, setRetries] = useState(0);
  const observed = useMemo(() => performance.now(), [playback]);
  const assetId = playback.assetId;
  const pairingScope = useMemo(
    () => (pairingToken ? crypto.randomUUID() : undefined),
    [pairingToken],
  );
  const source = useSdkQuery(
    pairingToken
      ? `presentation-media:${pairingScope}:${runId}:${assetId}`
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

  // Captions are optional: without them the video still plays.
  const captions = useSdkQuery(
    pairingToken
      ? `presentation-captions:${pairingScope}:${runId}:${assetId}`
      : `${scopeKey}:classroom-captions:${runId}:${assetId}`,
    async (signal) =>
      unwrap(
        pairingToken
          ? await publicClient.POST(
              '/api/v1/class-runs/{runId}/presentation/media/{assetId}/captions',
              {
                signal,
                params: { path: { runId, assetId } },
                body: { pairingToken },
              },
            )
          : await client.GET(
              '/api/v1/class-runs/{runId}/media/{assetId}/captions',
              { headers, signal, params: { path: { runId, assetId } } },
            ),
      ).captions,
  );
  const captionText = captions.data;
  const [captionUrl, setCaptionUrl] = useState<string>();
  useEffect(() => {
    if (!captionText) {
      setCaptionUrl(undefined);
      return;
    }
    const url = URL.createObjectURL(
      new Blob([captionText], { type: 'text/vtt' }),
    );
    setCaptionUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [captionText]);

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

  function retryVideo() {
    setRetries(0);
    setMediaError(false);
    source.setData(undefined);
    void source.refetch();
  }

  const mediaState: InstructionalMediaState =
    source.error || mediaError
      ? {
          kind: 'error',
          message: 'Video unavailable. Ask for a new video link.',
        }
      : source.data && !source.loading
        ? {
            kind: 'ready',
            src: source.data,
            ...(captionUrl
              ? {
                  captions: [
                    {
                      src: captionUrl,
                      // The file does not say which language it is in.
                      language: 'und',
                      label: 'Captions',
                      default: true,
                    },
                  ],
                }
              : {}),
          }
        : { kind: 'loading' };

  const video = (
    <Stack gap="standard">
      <InstructionalMedia
        title={playback.title}
        showTitle={false}
        state={mediaState}
        onActivate={retryVideo}
        videoRef={videoRef}
        controls={false}
        muted={muted}
        onLoadedMetadata={synchronize}
        onPlay={() => setRetries(0)}
        onError={() => setMediaError(true)}
      />
      <Inline gap="compact">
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
          <Button type="button" onClick={retryVideo}>
            Retry video
          </Button>
        )}
      </Inline>
      {!presentation ? (
        <Typography as="p">
          {playback.playing
            ? 'Following classroom playback'
            : 'Paused by facilitator'}
        </Typography>
      ) : null}
    </Stack>
  );

  if (presentation) {
    return (
      <Stack gap="standard">
        <Typography as="h3" variant="page">
          {playback.title}
        </Typography>
        {video}
      </Stack>
    );
  }

  return <Panel title={playback.title}>{video}</Panel>;
}
