import {
  AttendancePage as AttendanceView,
  Inline,
  Link,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { Link as RouterLink } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { useDirectoryOrganization } from '../lib/directory-organization.js';
import { usePersonNames } from '../lib/person-names.js';
import { personLabel } from '../lib/person-record.js';
import { useSdkQuery } from '../lib/query.js';
import { localDateKey } from '../lib/school-operations.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { recordWindow } from '../lib/window-state.js';

type DailyAttendance =
  paths['/api/v1/daily-attendance']['get']['responses'][200]['content']['application/json']['items'][number];

export function SiteDayPage() {
  const { client, headers, scopeKey, operationId } = useScopedSdk();
  const personNames = usePersonNames(useDirectoryOrganization());
  const today = localDateKey(new Date());
  const attendance = useSdkQuery(
    `${scopeKey}:site-day:${operationId ?? 'none'}`,
    async (signal) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      return iterateCollection<DailyAttendance>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/daily-attendance', {
              headers,
              signal,
              params: {
                query: {
                  operationId,
                  limit: 50,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 10, signal },
      );
    },
  );
  const rows = (attendance.data?.items ?? []).filter(
    (item) => item.attendanceDate === today && item.isCurrent,
  );
  return (
    <AttendanceView
      frameId="main-content"
      context="Onsite school day"
      notices={
        <Inline>
          <Link asChild>
            <RouterLink to="/attendance">Official attendance</RouterLink>
          </Link>
          <Link asChild>
            <RouterLink to="/facilitation">
              Staff coverage and presence
            </RouterLink>
          </Link>
          <Link asChild>
            <RouterLink to="/student-services">
              Pickup and student services
            </RouterLink>
          </Link>
          <Link asChild>
            <RouterLink to="/teaching">Teaching day</RouterLink>
          </Link>
          <Link asChild>
            <RouterLink to="/field-trips">Field trips</RouterLink>
          </Link>
        </Inline>
      }
      state={recordWindow(attendance, () =>
        rows.map((item) => ({
          id: item.id,
          learner: personLabel(personNames, item.learnerId),
          date: item.attendanceDate,
          enrollment: item.enrollmentId,
          status: {
            label: item.state,
            tone: 'info' as const,
          },
          revision: item.supersedesId
            ? `Supersedes ${item.supersedesId}`
            : 'Initial record',
          currency: 'Current',
        })),
      )}
    />
  );
}
