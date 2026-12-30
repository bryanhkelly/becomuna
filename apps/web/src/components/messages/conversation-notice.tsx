import type { MessagePane } from '@becomuna/brentwood/pages';
import type { MessageRecord } from '../../lib/message-records.js';
import { AboutRecord } from './message-record.js';

type Notice = NonNullable<
  Extract<MessagePane, { kind: 'conversation' }>['notice']
>;

/** Says what the conversation is about, with anything else it already says. */
export function withRecord(
  record: MessageRecord | null,
  notice: Notice | undefined,
): Notice | undefined {
  if (!record) return notice;
  return {
    tone: notice?.tone ?? 'info',
    text: <AboutRecord record={record}>{notice?.text}</AboutRecord>,
  };
}
