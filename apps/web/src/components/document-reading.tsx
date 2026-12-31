import { Drawer } from '@becomuna/brentwood';
import type { MyDocument } from '../lib/my-documents.js';
import { WritingHelp, type WritingChoice } from './writing-help.js';

const readingChoices: readonly WritingChoice[] = [
  { action: 'summary', label: 'Summarize it' },
  { action: 'key_points', label: 'List the key points' },
  { action: 'to_do', label: 'List what it asks someone to do' },
  { action: 'plain_language', label: 'Say it in plain language' },
];

/** Help with reading one document. Offer it where `documentCanBeRead`. */
export function DocumentReading({
  document,
  onClose,
}: {
  document: MyDocument | undefined;
  onClose: () => void;
}) {
  return (
    <Drawer
      title={document?.title ?? 'Document'}
      description="A summary, the key points, what to do, or plainer words."
      open={Boolean(document)}
      size="wide"
      onClose={onClose}
    >
      {document?.organizationId ? (
        <WritingHelp
          key={document.documentId}
          organizationId={document.organizationId}
          target={{ kind: 'document', subjectId: document.documentId }}
          title="Help me read this"
          startOpen
          choices={readingChoices}
          parts={[{ name: 'text', label: 'Result', text: '' }]}
        />
      ) : null}
    </Drawer>
  );
}
