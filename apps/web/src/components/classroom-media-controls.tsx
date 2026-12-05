import { Button, WorkspaceNotice, WorkspacePanel } from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { projectedPosition } from '../lib/classroom-playback.js';
import type { ClassroomState } from '../lib/classroom-state.js';
import { useSession } from '../lib/session.js';

type Command = 'play' | 'pause' | 'seek';

export function ClassroomMediaControls({
  state,
  onAccepted,
}: {
  state: ClassroomState;
  onAccepted: () => void;
}) {
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [selection, setSelection] = useState('');
  const [seek, setSeek] = useState('0');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState<{
    assetId: string;
    command: Command;
    positionSeconds: number;
    eventId: string;
    requestId: string;
  }>();
  const current = state.playback;
  const selected = state.media.find((item) => item.assetId === selection);
  const seekPosition = Number(seek);
  const canControl = state.state === 'running' && state.role === 'facilitator';

  async function send(
    assetId: string,
    command: Command,
    positionSeconds: number,
  ) {
    if (
      !canControl ||
      pending ||
      !Number.isFinite(positionSeconds) ||
      positionSeconds < 0 ||
      positionSeconds > 86400
    )
      return;
    const body = {
      assetId,
      command,
      positionSeconds: Math.round(positionSeconds * 100) / 100,
    };
    const next =
      attempt?.assetId === body.assetId &&
      attempt.command === body.command &&
      attempt.positionSeconds === body.positionSeconds
        ? attempt
        : { ...body, eventId: requestId(), requestId: requestId() };
    setAttempt(next);
    setPending(true);
    setError('');
    try {
      unwrap(
        await client.POST('/api/v1/class-runs/{runId}/media-control', {
          headers,
          params: { path: { runId: state.runId } },
          body: next,
        }),
      );
      setAttempt(undefined);
      onAccepted();
    } catch {
      setError(
        'Playback command not confirmed. Retry or refresh classroom state.',
      );
      onAccepted();
    } finally {
      setPending(false);
    }
  }

  return (
    <WorkspacePanel
      title="Synchronized instructional video"
      description="Select a verified video assigned to this session, then control playback on connected displays."
    >
      {state.media.length ? (
        <div className="form-stack">
          <label>
            Session video
            <select
              value={selection}
              onChange={(event) => setSelection(event.target.value)}
            >
              <option value="">Choose a video</option>
              {state.media.map((item) => (
                <option key={item.assetId} value={item.assetId}>
                  {item.title}
                </option>
              ))}
            </select>
          </label>
          <Button
            type="button"
            disabled={!selected || !canControl || pending}
            onClick={() => selected && void send(selected.assetId, 'pause', 0)}
          >
            Load video
          </Button>
          {current && (
            <>
              <p>
                {current.title} · {current.playing ? 'Playing' : 'Paused'} ·{' '}
                {Math.round(projectedPosition(current))} seconds
              </p>
              <div className="action-row">
                <Button
                  type="button"
                  disabled={!canControl || pending || current.playing}
                  onClick={() =>
                    void send(
                      current.assetId,
                      'play',
                      projectedPosition(current),
                    )
                  }
                >
                  Play
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!canControl || pending || !current.playing}
                  onClick={() =>
                    void send(
                      current.assetId,
                      'pause',
                      projectedPosition(current),
                    )
                  }
                >
                  Pause
                </Button>
              </div>
              <label>
                Seek to seconds
                <input
                  type="number"
                  min={0}
                  max={86400}
                  step={1}
                  value={seek}
                  onChange={(event) => setSeek(event.target.value)}
                />
              </label>
              <Button
                type="button"
                variant="secondary"
                disabled={
                  !canControl ||
                  pending ||
                  !seek.trim() ||
                  !Number.isFinite(seekPosition) ||
                  seekPosition < 0 ||
                  seekPosition > 86400
                }
                onClick={() => void send(current.assetId, 'seek', seekPosition)}
              >
                Seek
              </Button>
            </>
          )}
        </div>
      ) : (
        <p>
          No rights-cleared video is assigned to this instructional session.
        </p>
      )}
      {error && <WorkspaceNotice tone="danger">{error}</WorkspaceNotice>}
    </WorkspacePanel>
  );
}
