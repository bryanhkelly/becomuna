import {
  DirectoryTable,
  EmptyState,
  Panel,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { formatDateTime } from '../lib/format.js';
import { recordPath } from '../lib/record-routes.js';
import {
  recognitionSources,
  type RecognitionRequest,
} from '../lib/requirement-recognitions.js';
import { useRecognitionRequests } from '../lib/requirement-recognition-queries.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CursorPages, useCursorPages } from './cursor-pages.js';

/** Learners who ask to count learning done elsewhere, the longest wait
 * first. Staff decide on the learner's own program record. */
export function RecognitionRequests({ operationId }: { operationId: string }) {
  const { session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? '';
  const pages = useCursorPages();
  const query = useRecognitionRequests(operationId, pages.cursor);
  const columns: DirectoryColumn<RecognitionRequest>[] = [
    {
      id: 'person',
      title: 'Learner',
      render: (item) => (
        <Link
          to={recordPath({
            kind: 'program-enrollment',
            organizationId,
            personId: item.personId,
            enrollmentId: item.enrollmentId,
          })}
        >
          {item.personName}
        </Link>
      ),
    },
    {
      id: 'requirement',
      title: 'Requirement',
      render: (item) => `${item.title} · ${item.deploymentName}`,
    },
    {
      id: 'source',
      title: 'Earlier learning',
      render: (item) => recognitionSources[item.source],
    },
    {
      id: 'files',
      title: 'Files',
      render: (item) => String(item.files),
    },
    {
      id: 'asked',
      title: 'Asked',
      render: (item) => formatDateTime(item.askedAt),
    },
  ];
  return (
    <Panel
      title="Earlier learning"
      description="Learners who ask to count something they learned elsewhere toward their program. Open the learner to see what they sent and decide."
    >
      <Stack>
        <DirectoryTable
          label="Requests to count earlier learning"
          caption="The longest wait comes first."
          rows={query.error ? [] : (query.data?.items ?? [])}
          columns={columns}
          rowKey={(item) => item.recognitionId}
          rowLabel={(item) => item.personName}
          loading={query.loading ? 'Loading requests.' : false}
          {...(query.error ? { error: 'Requests could not be loaded.' } : {})}
          onRetry={() => void query.refetch()}
          empty={<EmptyState title="Nothing to decide" kind="records" />}
        />
        <CursorPages
          pages={pages}
          nextCursor={query.data?.nextCursor}
          loading={query.loading}
        />
      </Stack>
    </Panel>
  );
}
