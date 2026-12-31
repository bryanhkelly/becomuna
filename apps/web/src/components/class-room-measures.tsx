import {
  Button,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  Stack,
  Typography,
} from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { measureText } from '../lib/class-room-measures.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

const sessions = (count: number) =>
  count === 1 ? '1 session' : `${String(count)} sessions`;

/** How each room of one class is doing, beside the class as a whole. */
export function ClassRoomMeasures({ classId }: { classId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const query = useSdkQuery(
    `${scopeKey}:class:${classId}:room-measures`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/room-measures', {
          headers,
          signal,
          params: { path: { classId } },
        }),
      ),
  );
  const { data } = query;
  return (
    <Panel
      title="How each room is doing"
      description="Compare the rooms of this class. With few learners in a room, one person changes the numbers a lot."
    >
      <Stack gap="standard">
        {query.error != null ? (
          <Notice tone="danger">
            The rooms could not be loaded.{' '}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void query.refetch()}
            >
              Try again
            </Button>
          </Notice>
        ) : !data ? (
          <Typography as="p" role="status">
            Loading the rooms.
          </Typography>
        ) : data.sessions === 0 ? (
          <Notice tone="info">
            No session of this class has finished yet. The rooms appear here
            after the first one.
          </Notice>
        ) : (
          <>
            <p>
              {data.complete
                ? `From ${sessions(data.sessions)} that finished.`
                : `From the latest ${sessions(data.sessions)} that finished. Earlier ones are not counted.`}
            </p>
            <RecordList label="Rooms of this class">
              <RecordRow
                title="Whole class"
                detail={measureText(data.overall, data.gradesShown).join('. ')}
              />
              {data.rooms.map((room) => (
                <RecordRow
                  key={room.spaceId ?? room.place}
                  title={
                    room.place === 'room'
                      ? [room.name, room.siteName].filter(Boolean).join(', ')
                      : room.place === 'online'
                        ? 'Online'
                        : 'Room not recorded'
                  }
                  detail={[
                    ...measureText(room, data.gradesShown),
                    ...(room.connectionTrouble
                      ? [
                          `Connection trouble reported in ${sessions(room.connectionTrouble)}`,
                        ]
                      : []),
                    ...(room.equipmentTrouble
                      ? [
                          `Equipment trouble reported in ${sessions(room.equipmentTrouble)}`,
                        ]
                      : []),
                    ...(room.helpCalls
                      ? [`Asked for help in ${sessions(room.helpCalls)}`]
                      : []),
                  ].join('. ')}
                />
              ))}
            </RecordList>
            {data.gradesShown ? (
              <p>
                Grades count for the room a learner was in last, and only where
                you may open that learner&apos;s grades.
              </p>
            ) : null}
          </>
        )}
      </Stack>
    </Panel>
  );
}
