import { Notice, ProductIcon } from '@becomuna/brentwood';
import {
  ClassRoomActivity,
  type ClassRoomAnswer,
} from '@becomuna/brentwood/pages';
import { unwrap } from '../lib/api.js';
import {
  classFocus,
  classResults,
  handsInVideo,
  type ClassActivity,
} from '../lib/class-activity.js';
import type { ClassroomState } from '../lib/classroom-state.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { ClassSessionMeeting } from './class-session-meeting.js';
import { ClassroomVideo } from './classroom-video.js';
import { SessionConversation } from './internal-messages-panel.js';

/** The class a learner has joined: the meeting with what the teacher shows,
 * the learner's answer and hand, and the class's messages. In the room it has
 * no camera or sound. Nothing here is attendance. */
export function LearnerClassRoom({
  state,
  title,
  inRoom,
  openNow,
  current,
  answerOf,
  refresh,
  onLeave,
  onActive,
}: {
  state: ClassroomState;
  title: string;
  inRoom: boolean;
  openNow: boolean;
  /** The connection was confirmed a moment ago, so answers can be sent. */
  current: boolean;
  answerOf: (activity: ClassActivity) => ClassRoomAnswer;
  refresh: () => Promise<void>;
  onLeave: () => void;
  onActive: (active: boolean) => void;
}) {
  const { client, headers } = useScopedSdk();
  const hand = useSdkMutation<unknown>(state.connectionId ?? '');
  const { activity, video } = classFocus(state);
  const { connectionId } = state;

  function raise(raised: boolean) {
    if (!connectionId) return;
    void hand.execute(
      async () =>
        unwrap(
          await client.PUT(
            '/api/v1/session-device-connections/{connectionId}/hand',
            {
              headers,
              params: { path: { connectionId } },
              body: { raised },
            },
          ),
        ),
      { intent: String(raised), refresh: [refresh] },
    );
  }

  return (
    <ClassSessionMeeting
      occurrenceId={state.occurrenceId}
      title={title}
      audience="learner"
      inRoom={inRoom}
      onActive={onActive}
      tools={{
        joinLabel: 'Open class',
        leaveLabel: 'Leave class',
        openNow,
        onLeave,
        ...(inRoom ? { note: 'You are in the room' } : {}),
        ...(activity || video
          ? {
              content: {
                label: 'Class activity',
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
                    results={classResults(activity)}
                    answer={answerOf(activity)}
                    closed={Boolean(activity.closedAt)}
                  />
                ) : null,
              },
            }
          : {}),
        hand: {
          on: Boolean(state.handRaisedAt),
          onChange: raise,
          pending: hand.pending || !current,
        },
        hands: handsInVideo(state),
        ...(hand.error != null
          ? {
              notice: (
                <Notice tone="attention">
                  Your hand could not be changed. Try again.
                </Notice>
              ),
            }
          : {}),
        panels: [
          {
            id: 'chat',
            label: 'Chat',
            icon: <ProductIcon name="communication" />,
            content: <SessionConversation runId={state.runId} live={current} />,
          },
        ],
      }}
    />
  );
}
