import { DisclosureSection, QueryState, Stack } from '@becomuna/brentwood';
import { unwrap } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { queryView } from '../../lib/page-state.js';
import { useSdkQuery } from '../../lib/query.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { LetterText } from '../attendance-letters.js';

/** Letters a school sent about a child's absences. */
export function ChildAttendanceLetters({ learnerId }: { learnerId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const letters = useSdkQuery(
    `${scopeKey}:my-attendance-letters:${learnerId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/attendance-letters', {
          headers,
          signal,
          params: { query: { learnerId } },
        }),
      ),
  );
  const items = letters.data?.items ?? [];
  if (letters.data && !items.length) return null;
  return (
    <QueryState
      state={queryView(letters, 'Loading letters.')}
      onRetry={() => void letters.refetch()}
    >
      <Stack>
        {items.map((item, index) => (
          <DisclosureSection
            key={item.letterId}
            title={`${item.title}, ${formatDate(item.letterDate)}`}
            description={`A letter from ${item.schoolName} about absences.`}
            headingLevel="h4"
            defaultOpen={index === 0}
          >
            <LetterText body={item.body} />
          </DisclosureSection>
        ))}
      </Stack>
    </QueryState>
  );
}
