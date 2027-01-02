import {
  Button,
  Field,
  Input,
  Notice,
  ProductIcon,
  Stack,
  Textarea,
} from '@becomuna/brentwood';
import {
  ClassRoomActivities,
  ClassRoomActivity,
  ClassRoomAttendance,
} from '@becomuna/brentwood/pages';
import { useRef, useState } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';
import { requestId, unwrap } from '../lib/api.js';
import {
  classFocus,
  classResults,
  handsInVideo,
} from '../lib/class-activity.js';
import type { ClassroomState } from '../lib/classroom-state.js';
import { projectedPosition } from '../lib/classroom-playback.js';
import { needsAbsenceReason } from '../lib/session-rooms.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { ClassroomVideo } from './classroom-video.js';
import { SessionConversation } from './internal-messages-panel.js';
import type { MeetingTools } from './native-media-room.js';

type Prompt = {
  title: string;
  body: string;
  kind?: 'poll';
  options?: string[];
};

/** Commands of a running class. A retry of the same command repeats its
 * identity, so nothing is done twice. */
function useClassCommands(state: ClassroomState, refresh: () => Promise<void>) {
  const { client, headers } = useScopedSdk();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const sending = useRef(false);
  const retries = useRef(
    new Map<string, { id: string; eventId: string; requestId: string }>(),
  );
  const path = { runId: state.runId };

  async function send(
    intent: string,
    command: (ids: {
      id: string;
      eventId: string;
      requestId: string;
    }) => Promise<unknown>,
  ): Promise<boolean> {
    if (sending.current) return false;
    sending.current = true;
    setBusy(true);
    setError(undefined);
    const ids = retries.current.get(intent) ?? {
      id: requestId(),
      eventId: requestId(),
      requestId: requestId(),
    };
    retries.current.set(intent, ids);
    let accepted = false;
    try {
      await command(ids);
      retries.current.delete(intent);
      accepted = true;
    } catch (cause) {
      setError(
        requestErrorMessage(cause, 'That did not go through. Try again.'),
      );
    }
    await refresh().catch(() => undefined);
    sending.current = false;
    setBusy(false);
    return accepted;
  }

  const close = async (
    releaseId: string,
    ids: { eventId: string; requestId: string },
  ) =>
    unwrap(
      await client.POST('/api/v1/activity-releases/{releaseId}/close', {
        headers,
        params: { path: { releaseId } },
        body: ids,
      }),
    );

  return {
    busy,
    error,
    /** Shows an activity to everyone. */
    show: (prompt: Prompt, sessionActivityId?: string) =>
      send(
        JSON.stringify(['show', prompt, sessionActivityId ?? null]),
        async ({ id, ...ids }) => {
          const shown = unwrap(
            await client.POST('/api/v1/class-runs/{runId}/activities', {
              headers,
              params: { path },
              body: {
                releaseId: id,
                ...ids,
                prompt,
                ...(sessionActivityId ? { sessionActivityId } : {}),
              },
            }),
          );
          // Everyone looks at one thing at a time.
          for (const before of state.activities)
            if (!before.closedAt && before.id !== id)
              await close(before.id, {
                eventId: requestId(),
                requestId: requestId(),
              });
          return shown;
        },
      ),
    close: (releaseId: string) =>
      send(`close:${releaseId}`, ({ eventId, requestId: key }) =>
        close(releaseId, { eventId, requestId: key }),
      ),
    results: (releaseId: string, shown: boolean) =>
      send(`results:${releaseId}:${String(shown)}`, async () =>
        unwrap(
          await client.PUT('/api/v1/activity-releases/{releaseId}/results', {
            headers,
            params: { path: { releaseId } },
            body: { shown },
          }),
        ),
      ),
    lowerHand: (connectionId: string) =>
      send(`hand:${connectionId}`, async () =>
        unwrap(
          await client.PUT(
            '/api/v1/session-device-connections/{connectionId}/hand',
            {
              headers,
              params: { path: { connectionId } },
              body: { raised: false },
            },
          ),
        ),
      ),
    playback: (
      assetId: string,
      command: 'play' | 'pause',
      positionSeconds: number,
    ) =>
      send(
        `${command}:${assetId}:${state.playback?.sequence ?? 0}`,
        async ({ eventId, requestId: key }) =>
          unwrap(
            await client.POST('/api/v1/class-runs/{runId}/media-control', {
              headers,
              params: { path },
              body: {
                assetId,
                command,
                positionSeconds: Math.round(positionSeconds * 100) / 100,
                eventId,
                requestId: key,
              },
            }),
          ),
      ),
  };
}

/** A question made up in class: answered in words, or from choices. */
function QuickQuestion({
  busy,
  onAsk,
}: {
  busy: boolean;
  onAsk: (prompt: Prompt) => Promise<boolean>;
}) {
  const [question, setQuestion] = useState('');
  const [choices, setChoices] = useState('');
  const [checked, setChecked] = useState(false);
  const title = question.trim();
  const options = choices
    .split('\n')
    .map((choice) => choice.trim())
    .filter(Boolean);
  const questionProblem = title ? undefined : 'Write the question first.';
  const choicesProblem =
    options.length === 1
      ? 'Give at least two choices, or none.'
      : options.length > 8
        ? 'Give at most eight choices.'
        : new Set(options).size !== options.length
          ? 'Each choice must be different.'
          : options.some((option) => option.length > 200)
            ? 'Keep each choice under 200 characters.'
            : undefined;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setChecked(true);
        if (questionProblem || choicesProblem || busy) return;
        void onAsk({
          title,
          body: title,
          ...(options.length ? { kind: 'poll' as const, options } : {}),
        }).then((accepted) => {
          if (!accepted) return;
          setQuestion('');
          setChoices('');
          setChecked(false);
        });
      }}
    >
      <Stack>
        <Field
          label="Question"
          {...(checked && questionProblem ? { error: questionProblem } : {})}
        >
          <Input
            value={question}
            maxLength={250}
            onChange={(event) => setQuestion(event.target.value)}
          />
        </Field>
        <Field
          label="Choices, one on each line"
          description="Leave this empty for an answer in words."
          {...(checked && choicesProblem ? { error: choicesProblem } : {})}
        >
          <Textarea
            rows={3}
            value={choices}
            onChange={(event) => setChoices(event.target.value)}
          />
        </Field>
        <Button type="submit" disabled={busy}>
          Ask everyone
        </Button>
      </Stack>
    </form>
  );
}

const plannedKind = (item: ClassroomState['planned'][number]) =>
  item.assetId
    ? { kind: 'video' as const, name: 'Video' }
    : /quiz|poll|question|assessment/i.test(item.kind)
      ? { kind: 'question' as const, name: 'Question' }
      : { kind: 'task' as const, name: 'Activity' };

function Activities({
  state,
  refresh,
  ending,
  endProblem,
  onEnd,
}: {
  state: ClassroomState;
  refresh: () => Promise<void>;
  ending: boolean;
  /** Why the class did not end. */
  endProblem?: string;
  onEnd: () => void;
}) {
  const commands = useClassCommands(state, refresh);
  const { activity, video } = classFocus(state);
  const answered = activity?.responseCount ?? 0;
  const current = video
    ? {
        title: video.title,
        detail: video.playing ? 'Video, playing' : 'Video, paused',
        commands: [
          {
            label: video.playing ? 'Pause' : 'Play',
            primary: true,
            onSelect: () =>
              void commands.playback(
                video.assetId,
                video.playing ? 'pause' : 'play',
                projectedPosition(
                  video,
                  Math.max(0, Date.now() - Date.parse(video.serverTime)),
                ),
              ),
          },
        ],
      }
    : activity
      ? {
          title: activity.title,
          detail: [
            `${answered} ${answered === 1 ? 'person has' : 'people have'} answered`,
            ...(activity.resultsShown ? ['the class sees the results'] : []),
          ].join(', '),
          commands: [
            ...(activity.options.length
              ? [
                  {
                    label: activity.resultsShown
                      ? 'Hide results'
                      : 'Show results',
                    primary: !activity.resultsShown,
                    onSelect: () =>
                      void commands.results(
                        activity.id,
                        !activity.resultsShown,
                      ),
                  },
                ]
              : []),
            ...(activity.closedAt
              ? []
              : [
                  {
                    label: 'Close question',
                    onSelect: () => void commands.close(activity.id),
                  },
                ]),
          ],
        }
      : undefined;
  return (
    <ClassRoomActivities
      {...(current ? { current } : {})}
      hands={state.raisedHands.flatMap(({ connectionId, name }) =>
        connectionId
          ? {
              id: connectionId,
              name,
              onLower: () => void commands.lowerHand(connectionId),
            }
          : [],
      )}
      planned={state.planned.map((item) => {
        const { kind, name } = plannedKind(item);
        const { assetId } = item;
        return {
          id: item.sessionActivityId,
          title: item.title,
          detail: item.releasedAt ? `${name}, already shown` : name,
          kind,
          action: {
            label: assetId ? 'Play' : 'Show',
            onSelect: () =>
              void (assetId
                ? commands.playback(assetId, 'play', 0)
                : commands.show(
                    {
                      title: item.title,
                      body: item.instructions || item.title,
                    },
                    item.sessionActivityId,
                  )),
          },
        };
      })}
      composer={
        <QuickQuestion
          busy={commands.busy}
          onAsk={(prompt) => commands.show(prompt)}
        />
      }
      busy={commands.busy || ending}
      notice={
        (commands.error ?? endProblem) ? (
          <Notice tone="danger" announcement="assertive">
            {commands.error ?? endProblem}
          </Notice>
        ) : undefined
      }
      onEnd={onEnd}
    />
  );
}

/** The marks a session has now, as the attendance panel needs them. */
export interface ClassAttendance {
  people: readonly { id: string; givenName: string; familyName: string }[];
  recorded: ReadonlyMap<
    string,
    { revisionId: string; state: string; reason: string | null }
  >;
  /** Why attendance cannot be recorded now. */
  closed?: string;
  /** The exact run the record must name, when the session needs it. */
  runId: string | null;
  refresh: () => Promise<void>;
}

const marks = [
  { value: 'present', label: 'Present' },
  { value: 'late', label: 'Late' },
  { value: 'absent', label: 'Absent' },
] as const;

function Attendance({
  state,
  attendance,
}: {
  state: ClassroomState;
  attendance: ClassAttendance;
}) {
  const { client, headers } = useScopedSdk();
  const [drafts, setDrafts] = useState<
    Record<string, { mark?: string; reason?: string }>
  >({});
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ failed: number }>();
  const revisions = useRef(new Map<string, string>());
  const { recorded, runId } = attendance;
  const here = new Set(state.connections.map((item) => item.participantId));
  const people = attendance.people.map((person) => {
    const before = recorded.get(person.id);
    const draft = drafts[person.id];
    const mark = draft?.mark ?? before?.state;
    const reason = draft?.reason ?? before?.reason ?? '';
    const shown = marks.some((item) => item.value === mark);
    return {
      id: person.id,
      name: `${person.givenName} ${person.familyName}`,
      place: [
        here.has(person.id) ? 'Joined' : 'Not joined',
        // Marks made elsewhere that have no button here.
        ...(mark && !shown ? [`marked ${mark}`] : []),
      ].join(', '),
      ...(mark ? { mark } : {}),
      reason,
      needsReason: needsAbsenceReason(mark),
      changed:
        mark !== undefined &&
        (mark !== before?.state ||
          (needsAbsenceReason(mark) && reason.trim() !== before.reason)),
    };
  });
  const change = (id: string, next: { mark?: string; reason?: string }) => {
    setResult(undefined);
    setDrafts((current) => ({ ...current, [id]: { ...current[id], ...next } }));
  };

  async function save() {
    const changed = people.filter((person) => person.changed);
    setSaving(true);
    setResult(undefined);
    let failed = 0;
    for (const person of changed) {
      const mark = marks.find((item) => item.value === person.mark)?.value;
      const kept = person.mark === 'excused' ? 'excused' : undefined;
      const next = mark ?? kept;
      if (!next) continue;
      const expectedHead = recorded.get(person.id)?.revisionId ?? null;
      const explanation = person.needsReason ? person.reason.trim() : undefined;
      // The same decision retries under the same revision.
      const intent = JSON.stringify([
        person.id,
        next,
        expectedHead,
        explanation,
      ]);
      const revisionId = revisions.current.get(intent) ?? requestId();
      revisions.current.set(intent, revisionId);
      try {
        unwrap(
          await client.POST(
            '/api/v1/session-participants/{participantId}/attendance',
            {
              headers,
              params: { path: { participantId: person.id } },
              body: {
                revisionId,
                expectedHead,
                state: next,
                ...(runId ? { runId } : {}),
                ...(explanation ? { explanation } : {}),
              },
            },
          ),
        );
        setDrafts((current) => {
          const rest = { ...current };
          delete rest[person.id];
          return rest;
        });
      } catch {
        failed += 1;
      }
    }
    await attendance.refresh().catch(() => undefined);
    setSaving(false);
    setResult({ failed });
  }

  return (
    <ClassRoomAttendance
      people={people}
      marks={marks}
      onMark={(id, mark) => change(id, { mark })}
      onReason={(id, reason) => change(id, { reason })}
      onSave={() => void save()}
      saving={saving}
      disabled={Boolean(attendance.closed)}
      notice={
        attendance.closed ? (
          <Notice tone="attention">{attendance.closed}</Notice>
        ) : result?.failed ? (
          <Notice tone="danger" announcement="assertive">
            {result.failed === 1
              ? 'One mark was not saved. Save again.'
              : `${String(result.failed)} marks were not saved. Save again.`}
          </Notice>
        ) : result ? (
          <Notice tone="success">Attendance saved.</Notice>
        ) : undefined
      }
    />
  );
}

/** What the teacher has in the live class: what everyone sees, activities,
 * attendance and messages. */
export function teacherTools({
  state,
  attendance,
  current,
  openNow,
  ending,
  endProblem,
  refresh,
  onEnd,
}: {
  state: ClassroomState;
  attendance: ClassAttendance;
  current: boolean;
  openNow: boolean;
  ending: boolean;
  /** Why the class did not end. */
  endProblem?: string;
  refresh: () => Promise<void>;
  onEnd: () => void;
}): MeetingTools {
  const { activity, video } = classFocus(state);
  const answered = activity?.responseCount ?? 0;
  const hands = state.raisedHands.length;
  return {
    joinLabel: 'Open class',
    leaveLabel: 'Leave without ending the class',
    openNow,
    initialPanel: 'activities',
    hands: handsInVideo(state),
    ...(video || activity
      ? {
          content: {
            label: 'What everyone sees',
            content: video ? (
              <ClassroomVideo
                key={video.assetId}
                runId={state.runId}
                playback={video}
              />
            ) : activity ? (
              <ClassRoomActivity
                key={activity.id}
                title={activity.title}
                text={activity.body}
                choices={activity.options}
                {...(answered || activity.resultsShown
                  ? { results: classResults(activity) }
                  : {})}
                answered={`${String(answered)} of ${String(attendance.people.length)} people have answered`}
                closed={Boolean(activity.closedAt)}
              />
            ) : null,
          },
        }
      : {}),
    panels: [
      {
        id: 'activities',
        label: 'Activities',
        icon: <ProductIcon name="class" />,
        ...(hands ? { badge: hands } : {}),
        content: (
          <Activities
            state={state}
            refresh={refresh}
            ending={ending}
            {...(endProblem ? { endProblem } : {})}
            onEnd={onEnd}
          />
        ),
      },
      {
        id: 'attendance',
        label: 'Attendance',
        icon: <ProductIcon name="attendance" />,
        content: <Attendance state={state} attendance={attendance} />,
      },
      {
        id: 'chat',
        label: 'Chat',
        icon: <ProductIcon name="communication" />,
        content: <SessionConversation runId={state.runId} live={current} />,
      },
    ],
  };
}
