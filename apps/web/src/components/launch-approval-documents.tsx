import {
  Button,
  DashboardPanel,
  Notice,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { queryView } from '../lib/page-state.js';
import { complianceDate } from '../lib/site-compliance.js';
import { useLaunchApprovalDocuments } from '../lib/site-launch-approval.js';

const statusLabels = {
  valid: 'Current',
  expiring: 'Expires soon',
  expired: 'Expired',
};

/** The site's documents, read by the person who decides its launch. */
export function LaunchApprovalDocuments({
  applicationId,
}: {
  applicationId: string;
}) {
  const { documents, open, failed } = useLaunchApprovalDocuments(applicationId);
  const items = documents.data?.documents ?? [];
  const missing = documents.data?.missing ?? [];
  return (
    <DashboardPanel title="Documents">
      <QueryState
        state={queryView(documents, "Loading the site's documents.")}
        onRetry={() => void documents.refetch()}
      >
        <Stack gap="compact">
          {items.length ? (
            <RecordList label="Documents" presentation="plain">
              {items.map((item) => (
                <RecordRow
                  key={item.id}
                  title={item.title}
                  detail={[
                    item.typeLabel,
                    statusLabels[item.status],
                    item.expiresOn
                      ? `Expires ${complianceDate(item.expiresOn)}`
                      : 'No expiry',
                  ].join(' · ')}
                  actions={
                    item.hasFile ? (
                      <Button
                        variant="ghost"
                        aria-label={`Open ${item.title}`}
                        onClick={() => open(item.id)}
                      >
                        Open
                      </Button>
                    ) : undefined
                  }
                />
              ))}
            </RecordList>
          ) : null}
          {missing.length ? (
            <Notice tone="attention">
              Recommended for this site and not on file: {missing.join(', ')}.
            </Notice>
          ) : null}
          {failed ? (
            <Notice tone="danger">
              The copy could not be opened. Try again.
            </Notice>
          ) : null}
        </Stack>
      </QueryState>
    </DashboardPanel>
  );
}
