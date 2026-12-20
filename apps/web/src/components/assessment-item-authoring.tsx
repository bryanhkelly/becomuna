import {
  Button,
  Inline,
  Notice,
  Panel,
  RecordFacts,
  Stack,
  StatusBadge,
  Typography,
  type QuestionDefinition,
} from '@becomuna/brentwood';
import { useRef, useState } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';
import { requestId, unwrap } from '../lib/api.js';
import {
  authoringIssues,
  itemBody,
  itemSignature,
  pendingQuestions,
  questionPoints,
  withItemReceipt,
  type AssessmentLifecycle,
  type ItemReceipt,
} from '../lib/assessment-authoring.js';
import { AssessmentItemEditor, newItem } from './assessment-item-editor.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type Update = (
  next: (current: AssessmentLifecycle) => AssessmentLifecycle,
) => void;

/** Author items in an item bank and publish their versions. */
export function AssessmentItemAuthoring({
  lifecycle,
  update,
}: {
  lifecycle: AssessmentLifecycle;
  update: Update;
}) {
  const { client, headers } = useScopedSdk();
  const [bankId, setBankId] = useState('');
  const [questions, setQuestions] = useState<readonly QuestionDefinition[]>([
    newItem,
  ]);
  const [checked, setChecked] = useState(false);
  const [pending, setPending] = useState<'author' | 'publish'>();
  const [error, setError] = useState<string>();
  // One retry key per question payload, kept across an ambiguous retry.
  const keys = useRef(new Map<string, string>());
  const issues = authoringIssues(bankId, questions);
  const toAuthor = pendingQuestions(questions, bankId, lifecycle.items);
  const drafts = lifecycle.items.filter((item) => item.state === 'draft');
  const locked = Boolean(lifecycle.form);

  async function author() {
    setChecked(true);
    if (issues.length || pending) return;
    setPending('author');
    setError(undefined);
    try {
      for (const question of toAuthor) {
        const signature = itemSignature(bankId, question);
        const key = keys.current.get(signature) ?? requestId();
        keys.current.set(signature, key);
        const receipt = unwrap(
          await client.POST('/api/v1/assessment-item-banks/{bankId}/items', {
            headers,
            params: { path: { bankId: bankId.trim() } },
            body: { ...itemBody(question), idempotencyKey: key },
          }),
        );
        const item: ItemReceipt = {
          questionId: question.id,
          title: question.title.trim(),
          itemId: receipt.itemId,
          versionId: receipt.versionId,
          maxPoints: questionPoints(question),
          signature,
          state: 'draft',
        };
        update((state) => ({
          ...state,
          items: withItemReceipt(state.items, item),
        }));
      }
    } catch (cause) {
      setError(requestErrorMessage(cause, 'The item was not authored.'));
    } finally {
      setPending(undefined);
    }
  }

  async function publish() {
    if (pending) return;
    setPending('publish');
    setError(undefined);
    try {
      for (const item of drafts) {
        unwrap(
          await client.POST(
            '/api/v1/assessment-item-versions/{versionId}/publish',
            { headers, params: { path: { versionId: item.versionId } } },
          ),
        );
        update((state) => ({
          ...state,
          items: withItemReceipt(state.items, { ...item, state: 'published' }),
        }));
      }
    } catch (cause) {
      setError(
        requestErrorMessage(cause, 'The item version was not published.'),
      );
    } finally {
      setPending(undefined);
    }
  }

  return (
    <Panel
      title="Assessment items"
      description="Author items in an organization item bank, then publish each item version. Published versions are immutable and can be composed into an assessment."
    >
      <Stack>
        {lifecycle.items.length ? (
          <RecordFacts
            columns={1}
            items={lifecycle.items.map((item, index) => ({
              id: item.versionId,
              label: `Item ${index + 1} · ${item.maxPoints} points`,
              value: (
                <Inline>
                  <Typography as="span">{item.title}</Typography>
                  <StatusBadge
                    tone={item.state === 'published' ? 'success' : 'neutral'}
                  >
                    {item.state === 'published' ? 'Published' : 'Draft'}
                  </StatusBadge>
                </Inline>
              ),
            }))}
          />
        ) : null}
        {locked ? null : (
          <AssessmentItemEditor
            questions={questions}
            onQuestionsChange={setQuestions}
            bankId={bankId}
            onBankIdChange={setBankId}
            issues={checked ? issues : []}
          />
        )}
        {error ? (
          <Notice tone="danger" announcement="assertive">
            <strong>Changes were not saved.</strong> {error} Retrying sends the
            same unchanged items again.
          </Notice>
        ) : null}
        {locked ? null : (
          <Inline>
            <Button
              onClick={() => void author()}
              loading={pending === 'author'}
              disabled={Boolean(pending) || !toAuthor.length}
            >
              {toAuthor.length > 1
                ? `Author ${toAuthor.length} assessment items`
                : 'Author assessment item'}
            </Button>
            <Button
              variant="outline"
              onClick={() => void publish()}
              loading={pending === 'publish'}
              disabled={Boolean(pending) || !drafts.length}
            >
              {drafts.length > 1
                ? `Publish ${drafts.length} item versions`
                : 'Publish item version'}
            </Button>
          </Inline>
        )}
      </Stack>
    </Panel>
  );
}
