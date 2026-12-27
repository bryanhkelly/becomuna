import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import type { useScopedSdk } from './use-scoped-sdk.js';

type Sdk = Pick<ReturnType<typeof useScopedSdk>, 'client' | 'headers'>;

/** Every learner whose attendance may be recorded in the operation on a day. */
export function attendanceRoster(
  { client, headers }: Sdk,
  operationId: string,
  date: string,
  signal?: AbortSignal,
) {
  return iterateCollection(
    async (cursor) =>
      unwrap(
        await client.GET('/api/v1/daily-attendance/recording-roster', {
          headers,
          ...(signal ? { signal } : {}),
          params: {
            query: {
              operationId,
              date,
              limit: 99,
              ...(cursor ? { cursor } : {}),
            },
          },
        }),
      ),
    { maxPages: 20, ...(signal ? { signal } : {}) },
  );
}

/** The arrivals that show the learner was there, which a state other than
 * absent or excused must name. */
export async function presenceEvidence(
  sdk: Sdk,
  record: { operationId: string; attendanceDate: string; enrollmentId: string },
): Promise<string[]> {
  const roster = await attendanceRoster(
    sdk,
    record.operationId,
    record.attendanceDate,
  );
  const presence =
    roster.items.find((item) => item.enrollmentId === record.enrollmentId)
      ?.presenceIds ?? [];
  if (!presence.length)
    throw new Error(
      'No arrival was recorded for this learner that day, so they can only be absent or excused.',
    );
  return presence;
}
