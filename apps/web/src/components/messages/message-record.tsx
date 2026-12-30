import {
  Button,
  Inline,
  Link,
  Notice,
  Stack,
  Typography,
} from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  messageRecordPath,
  recordMessageHref,
  type MessageRecord,
  type MessageRecordRef,
} from '../../lib/message-records.js';
import { useMessageRecord } from '../../lib/use-message-record.js';

/** "About Essay one", opening the record itself, above a conversation. */
export function AboutRecord({
  record,
  children,
}: {
  record: MessageRecord;
  /** Something else the reader is told about this conversation. */
  children?: ReactNode;
}) {
  return (
    <Stack gap="compact">
      <span>
        About{' '}
        <Link asChild>
          <RouterLink to={messageRecordPath(record)}>{record.title}</RouterLink>
        </Link>
      </span>
      {children ? <span>{children}</span> : null}
    </Stack>
  );
}

/** What a new message will mention, which the writer can take off. */
export function ComposeRecord({
  title,
  problem,
  pending,
  onRemove,
}: {
  title: string | undefined;
  problem: string | undefined;
  pending: boolean;
  onRemove: () => void;
}) {
  return (
    <Notice tone="info">
      <Inline justify="between">
        <Stack gap="compact">
          {title ? (
            <span>
              About <strong>{title}</strong>
            </span>
          ) : null}
          {problem ? <Typography tone="inherit">{problem}</Typography> : null}
        </Stack>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={title ? `Remove ${title}` : 'Remove the link'}
          disabled={pending}
          onClick={onRemove}
        >
          Remove
        </Button>
      </Inline>
    </Notice>
  );
}

/**
 * Starts a message about a record from the record itself. It shows only when
 * the server names someone the reader may write to about it. `unavailable`
 * says why not, where a missing button would leave the reader wondering.
 */
export function RecordMessageLink({
  record,
  personId,
  classId,
  unavailable,
  children,
}: {
  record: MessageRecordRef;
  /** The one person this page is about, when it is about one. */
  personId?: string;
  classId?: string;
  unavailable?: string;
  children: ReactNode;
}) {
  const { data } = useMessageRecord(record);
  if (!data) return null;
  const href = recordMessageHref(
    record,
    data.people.filter((item) => !personId || item.personId === personId),
    classId,
  );
  if (!href)
    return unavailable ? (
      <Typography tone="muted">{unavailable}</Typography>
    ) : null;
  return (
    <Button asChild size="sm" variant="secondary">
      <RouterLink to={href}>{children}</RouterLink>
    </Button>
  );
}
