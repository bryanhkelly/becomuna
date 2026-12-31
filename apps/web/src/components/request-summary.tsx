import { RecordFacts, Stack, StatusBadge } from '@becomuna/brentwood';
import { formatDateTime } from '../lib/format.js';
import type { RequestStatus } from '../lib/request-status.js';

/**
 * Where a request stands, the same way on every approval: its status, who
 * asked, when, what was decided and what happens next. Only what the caller's
 * own read already returned is shown.
 */
export function RequestSummary({
  status,
  askedBy,
  askedAt,
  decidedAt,
  reason,
  next,
}: {
  status: RequestStatus;
  askedBy?: string | null | undefined;
  askedAt?: string | null | undefined;
  decidedAt?: string | null | undefined;
  /** The reason given with the decision, where this person may read it. */
  reason?: string | null | undefined;
  next?: string | null | undefined;
}) {
  const facts = [
    ...(askedBy ? [{ label: 'Asked by', value: askedBy }] : []),
    ...(askedAt ? [{ label: 'Asked', value: formatDateTime(askedAt) }] : []),
    ...(decidedAt
      ? [{ label: 'Decided', value: formatDateTime(decidedAt) }]
      : []),
    ...(reason ? [{ label: 'Reason', value: reason }] : []),
    ...(next ? [{ label: 'What happens next', value: next }] : []),
  ];
  return (
    <Stack gap="compact">
      <span>
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
      </span>
      {facts.length ? <RecordFacts items={facts} /> : null}
    </Stack>
  );
}
