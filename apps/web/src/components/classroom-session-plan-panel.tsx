import {
  Button,
  EmptyState,
  Notice,
  Panel,
  QueryState,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

type PlanItem = {
  sessionActivityId: string;
  activityId: string;
  title: string;
  kind: string;
  position: number;
};

export function ClassroomSessionPlanPanel({
  occurrenceId,
  enabled,
  onPlanUpdated,
}: {
  occurrenceId: string;
  enabled: boolean;
  onPlanUpdated?: () => void;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [pending, setPending] = useState<'sync' | 'save'>();
  const [order, setOrder] = useState<PlanItem[]>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();

  const plan = useSdkQuery(
    `${scopeKey}:session-activity-plan:${occurrenceId}`,
    async (signal) => {
      if (!enabled) return null;
      return unwrap(
        await client.GET(
          '/api/v1/class-sessions/{occurrenceId}/activity-plan',
          {
            headers,
            signal,
            params: { path: { occurrenceId } },
          },
        ),
      );
    },
  );

  const items = order ?? plan.data?.items ?? [];
  const dirty =
    Boolean(order) &&
    Boolean(plan.data?.items) &&
    (order!.length !== plan.data!.items.length ||
      order!.some(
        (item, index) =>
          plan.data!.items[index]?.activityId !== item.activityId,
      ));

  async function syncFromAdoption() {
    setPending('sync');
    setError(undefined);
    setNotice(undefined);
    try {
      const result = unwrap(
        await client.POST(
          '/api/v1/class-sessions/{occurrenceId}/activity-plan/sync',
          { headers, params: { path: { occurrenceId } } },
        ),
      );
      setOrder(undefined);
      await plan.refetch();
      setNotice(
        result.items.length
          ? `Session plan updated with ${result.items.length} planned activities from the adopted curriculum.`
          : 'No activities were available from the adopted curriculum.',
      );
      onPlanUpdated?.();
    } catch (cause) {
      setError(
        messageOf(cause, 'The session activity plan could not be synchronized.'),
      );
    } finally {
      setPending(undefined);
    }
  }

  async function saveOrder() {
    if (!dirty || !order?.length) return;
    setPending('save');
    setError(undefined);
    setNotice(undefined);
    try {
      const result = unwrap(
        await client.PUT(
          '/api/v1/class-sessions/{occurrenceId}/activity-plan',
          {
            headers,
            params: { path: { occurrenceId } },
            body: { activityIds: order.map((item) => item.activityId) },
          },
        ),
      );
      setOrder(undefined);
      await plan.refetch();
      setNotice(
        `Session plan saved with ${result.items.length} activities in the chosen order.`,
      );
      onPlanUpdated?.();
    } catch (cause) {
      setError(messageOf(cause, 'The session activity plan could not be saved.'));
    } finally {
      setPending(undefined);
    }
  }

  function move(activityId: string, direction: -1 | 1) {
    const base = order ?? plan.data?.items ?? [];
    const index = base.findIndex((item) => item.activityId === activityId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= base.length) return;
    const next = [...base];
    const [row] = next.splice(index, 1);
    if (!row) return;
    next.splice(target, 0, row);
    setOrder(
      next.map((item, position) => ({ ...item, position: position + 1 })),
    );
  }

  return (
    <Panel
      title="Session activity plan"
      description="Choose which adopted curriculum activities belong to this scheduled occurrence before rehearsal, video playback, or opening the live run."
      actions={
        enabled ? (
          <div className="action-row">
            <Button
              type="button"
              variant="secondary"
              loading={pending === 'sync'}
              disabled={Boolean(pending)}
              onClick={() => void syncFromAdoption()}
            >
              Sync from adopted curriculum
            </Button>
            <Button
              type="button"
              loading={pending === 'save'}
              disabled={!dirty || Boolean(pending)}
              onClick={() => void saveOrder()}
            >
              Save order
            </Button>
          </div>
        ) : undefined
      }
    >
      {!enabled ? (
        <Notice tone="info">
          The activity plan can only be edited while this session is scheduled
          and no live run is open.
        </Notice>
      ) : (
        <>
          {notice ? <Notice tone="success">{notice}</Notice> : null}
          {error ? <Notice tone="attention">{error}</Notice> : null}
          {!items.length ? (
            <Notice tone="attention">
              No activities are planned yet. Sync from the class curriculum
              adoption before rehearsal or opening the run.
            </Notice>
          ) : null}
          <QueryState
            loading={
              plan.loading ? 'Loading the session activity plan.' : undefined
            }
            error={
              plan.error
                ? messageOf(plan.error, 'Session plan unavailable.')
                : undefined
            }
            onRetry={() => void plan.refetch()}
            isEmpty={!plan.loading && !items.length}
            empty={
              <div className="page-stack">
                <EmptyState
                  title="No planned activities"
                  description="Sync from the adopted curriculum to plan this occurrence."
                />
                <Button
                  type="button"
                  variant="secondary"
                  loading={pending === 'sync'}
                  disabled={Boolean(pending)}
                  onClick={() => void syncFromAdoption()}
                >
                  Sync from adopted curriculum
                </Button>
              </div>
            }
          >
            <ul className="workspace-list">
              {items.map((item, index) => (
                <li key={item.sessionActivityId ?? item.activityId}>
                  <strong>
                    {item.position}. {item.title}
                  </strong>
                  <small>
                    {item.kind} · activity {item.activityId}
                  </small>
                  {items.length > 1 ? (
                    <div className="action-row">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={index === 0 || Boolean(pending)}
                        onClick={() => move(item.activityId, -1)}
                      >
                        Move up
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={
                          index === items.length - 1 || Boolean(pending)
                        }
                        onClick={() => move(item.activityId, 1)}
                      >
                        Move down
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </QueryState>
        </>
      )}
    </Panel>
  );
}