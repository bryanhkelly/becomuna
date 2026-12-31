import {
  Button,
  CheckboxField,
  DisclosureSection,
  Field,
  Grid,
  Inline,
  Notice,
  Select,
  Stack,
  StatusBadge,
  Textarea,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { scopedResourceKey, useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import {
  providerNames,
  writingFailures,
  writingHelpPath,
  type WritingAsk,
  type WritingDraft,
} from '../lib/writing-help.js';

export interface WritingPart {
  name: WritingAsk['wanted'][number];
  label: string;
  /** What the person has now. */
  text: string;
  /** Puts a draft in the person's own form. Left out where there is no form. */
  use?: (text: string) => void;
  /** What is written here is never sent, only drafted for. */
  stays?: boolean;
}

export interface WritingChoice {
  action: WritingAsk['action'];
  label: string;
}

/** What a draft can do with text that is being written. */
const formChoices: readonly WritingChoice[] = [
  { action: 'draft', label: 'Write a first draft' },
  { action: 'improve', label: 'Improve what is there' },
  { action: 'shorten', label: 'Make it shorter' },
  { action: 'simplify', label: 'Use simpler words' },
];

/**
 * Asks for a draft and shows it beside the person's own text. A draft only
 * ever fills the form around it: the person edits it, puts it in and saves
 * the form themselves.
 */
export function WritingHelp({
  organizationId,
  target,
  parts,
  choices = formChoices,
  context = {},
  title = 'Help me write',
  notePlaceholder,
  disabled = false,
  startOpen = false,
}: {
  organizationId: string;
  target: Pick<WritingAsk, 'kind' | 'subjectId' | 'operationId'>;
  parts: readonly WritingPart[];
  choices?: readonly WritingChoice[];
  /** Other words of the form that help, by field, which get no draft. */
  context?: Partial<Record<WritingPart['name'], string>>;
  title?: string;
  notePlaceholder?: string;
  disabled?: boolean;
  startOpen?: boolean;
}) {
  const { client, headers: scoped, scopeKey } = useScopedSdk();
  const headers = { ...scoped, 'x-becomuna-organization': organizationId };
  const params = { path: { organizationId } };
  const help = useSdkQuery(
    scopedResourceKey(scopeKey, 'writing-help', [organizationId]),
    async (signal) =>
      unwrap(await client.GET(writingHelpPath, { headers, signal, params })),
  );
  const [action, setAction] = useState(choices[0]?.action ?? 'draft');
  const [only, setOnly] = useState<string>('');
  const [note, setNote] = useState('');
  const [sure, setSure] = useState(false);
  const ask = useSdkMutation<WritingDraft>();
  const [edited, setEdited] = useState<Record<string, string>>({});
  const [used, setUsed] = useState<readonly string[]>([]);
  // A draft that was still being written when the answer came.
  const [later, setLater] = useState<WritingDraft>();
  const [checking, setChecking] = useState(false);
  const noForm = parts.every((part) => !part.use);

  // Someone who may not write here sees nothing about help with writing.
  if (help.error || !help.data) return null;
  const { available, provider, left } = help.data;
  if (!available)
    return noForm ? (
      <Notice tone="info">
        Help from AI is not turned on here yet. Nothing has been sent.
      </Notice>
    ) : (
      <p>Help with writing from AI is not turned on here yet.</p>
    );

  const receiver = providerNames[provider ?? ''] ?? 'the AI provider';
  const sendable = parts.filter((part) => !part.stays && part.text.trim());
  // Only text that may be sent can be improved; anything can be drafted.
  const chosen = (noForm || action === 'draft' ? parts : sendable).filter(
    (part) => !only || part.name === only,
  );
  const staying = parts.filter((part) => part.stays && part.text.trim());
  const nothingYet = !chosen.length;
  const nothingToSay =
    action === 'draft' &&
    target.kind !== 'program' &&
    !note.trim() &&
    ![...sendable.map((part) => part.text), ...Object.values(context)].some(
      (text) => text?.trim(),
    );
  const busy = ask.pending;
  const result = later ?? ask.result;

  const lookAgain = async (requestId: string) => {
    setChecking(true);
    try {
      setLater(
        unwrap(
          await client.GET(`${writingHelpPath}/requests/{requestId}`, {
            headers,
            params: { path: { organizationId, requestId } },
          }),
        ),
      );
    } catch {
      // What is on screen still holds; they can look again.
    } finally {
      setChecking(false);
    }
  };
  const clear = () => {
    ask.reset();
    setLater(undefined);
    setEdited({});
    setUsed([]);
  };
  const request = () =>
    ask.execute(
      async (idempotencyKey) => {
        setEdited({});
        setUsed([]);
        setLater(undefined);
        return unwrap(
          await client.POST(`${writingHelpPath}/requests`, {
            headers,
            params,
            body: {
              ...target,
              action,
              wanted: chosen.map((part) => part.name),
              written: [
                ...Object.entries(context).map(([name, text]) => ({
                  name: name as WritingPart['name'],
                  text,
                })),
                ...sendable.map(({ name, text }) => ({ name, text })),
              ].filter((item) => item.text.trim()),
              note,
              notAboutALearner: true,
              idempotencyKey,
            },
          }),
        );
      },
      { refresh: [help.refetch] },
    );

  return (
    <DisclosureSection
      title={title}
      defaultOpen={startOpen}
      description="AI writes a draft. You decide what to keep."
    >
      <Stack>
        <Grid columns={parts.length > 1 ? 2 : 1}>
          <Field label="What the draft should do">
            <Select
              value={action}
              disabled={busy || disabled}
              onChange={(event) => {
                setAction(event.target.value as WritingAsk['action']);
                clear();
              }}
            >
              {choices.map((choice) => (
                <option key={choice.action} value={choice.action}>
                  {choice.label}
                </option>
              ))}
            </Select>
          </Field>
          {parts.length > 1 ? (
            <Field label="For">
              <Select
                value={only}
                disabled={busy || disabled}
                onChange={(event) => {
                  setOnly(event.target.value);
                  clear();
                }}
              >
                <option value="">Every part</option>
                {parts.map((part) => (
                  <option key={part.name} value={part.name}>
                    {part.label}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </Grid>
        <Field
          label="What it should know (optional)"
          description="A few words on the topic, the people it is for and the tone."
        >
          <Textarea
            value={note}
            maxLength={1000}
            rows={2}
            placeholder={notePlaceholder}
            disabled={busy || disabled}
            onChange={(event) => {
              setNote(event.target.value);
              clear();
            }}
          />
        </Field>
        <p>
          {target.kind === 'document'
            ? `The words of this document and your note are sent to ${receiver}.`
            : `What you have written here${
                target.kind === 'program' && target.subjectId
                  ? ', what is saved about the program'
                  : ''
              } and your note are sent to ${receiver}.`}{' '}
          Email addresses, telephone numbers and identity numbers are left out.
          {staying.length
            ? ` What you wrote under ${staying.map((part) => `“${part.label}”`).join(' and ')} is not sent.`
            : null}
        </p>
        <CheckboxField
          label="Nothing here is about a learner, an applicant, a guardian or a child"
          description="Leave out names, needs, health and family details, even without a name."
          checked={sure}
          disabled={busy || disabled}
          onChange={(event) => setSure(event.target.checked)}
        />
        <Inline>
          <Button
            type="button"
            variant="secondary"
            loading={busy}
            disabled={
              busy ||
              disabled ||
              !sure ||
              left === 0 ||
              nothingYet ||
              nothingToSay
            }
            onClick={() => void request()}
          >
            {busy ? 'Writing a draft...' : 'Get a draft'}
          </Button>
          <span>
            {left === 0
              ? 'No more drafts can be made here today. Try again tomorrow.'
              : nothingYet
                ? staying.length
                  ? 'What is written there is not sent, so only a first draft is possible.'
                  : 'Write something first, or ask for a first draft.'
                : nothingToSay
                  ? 'Say in a few words what it should be about.'
                  : left <= 10
                    ? `${left} more today.`
                    : null}
          </span>
        </Inline>
        {ask.error != null ? (
          <Notice tone="danger" announcement="assertive">
            <strong>There is no draft.</strong>{' '}
            {requestErrorMessage(ask.error, 'Try again in a moment.')}
          </Notice>
        ) : null}
        {result?.state === 'working' ? (
          <Notice tone="info" announcement="polite">
            Your draft is still being written.{' '}
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={checking}
              onClick={() => void lookAgain(result.requestId)}
            >
              Look again
            </Button>
          </Notice>
        ) : null}
        {result?.state === 'failed' ? (
          <Notice tone="attention" announcement="polite">
            <strong>There is no draft.</strong>{' '}
            {writingFailures[result.failure ?? ''] ?? writingFailures.uncertain}
          </Notice>
        ) : null}
        {result?.state === 'ready' ? (
          <section aria-label="Draft from AI">
            <Stack>
              <Notice tone="info" announcement="polite">
                <strong>This is a draft from AI, and it can be wrong.</strong>{' '}
                {noForm
                  ? 'Read it against the document. It is not kept with it.'
                  : 'Change what you like, then put it in the form. Nothing is saved until you save the form.'}
              </Notice>
              {result.drafts.map((draft) => {
                const part = parts.find((item) => item.name === draft.name);
                if (!part) return null;
                const text = edited[draft.name] ?? draft.text;
                const rows = Math.min(
                  16,
                  Math.max(3, Math.ceil(text.length / 60)),
                );
                const { use } = part;
                return (
                  <Stack key={draft.name} gap="compact">
                    <Grid columns={use ? 2 : 1}>
                      {use ? (
                        <Field label={`${part.label}: yours now`}>
                          <Textarea
                            readOnly
                            rows={rows}
                            value={part.text}
                            placeholder="Nothing yet"
                          />
                        </Field>
                      ) : null}
                      <Field label={`${part.label}: AI draft`}>
                        <Textarea
                          rows={rows}
                          value={text}
                          onChange={(event) => {
                            const next = event.target.value;
                            setEdited((all) => ({
                              ...all,
                              [draft.name]: next,
                            }));
                            setUsed((all) =>
                              all.filter((name) => name !== draft.name),
                            );
                          }}
                        />
                      </Field>
                    </Grid>
                    {use ? (
                      <Inline>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={disabled || !text.trim()}
                          aria-label={`Use this draft for ${part.label}`}
                          onClick={() => {
                            use(text);
                            setUsed((all) => [...all, draft.name]);
                          }}
                        >
                          {part.text.trim()
                            ? 'Replace mine with this'
                            : 'Use this'}
                        </Button>
                        {used.includes(draft.name) ? (
                          <StatusBadge tone="info">
                            In the form, not saved yet
                          </StatusBadge>
                        ) : null}
                      </Inline>
                    ) : (
                      <Inline>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() =>
                            void navigator.clipboard
                              .writeText(text)
                              .then(() =>
                                setUsed((all) => [...all, draft.name]),
                              )
                              .catch(() => undefined)
                          }
                        >
                          Copy
                        </Button>
                        {used.includes(draft.name) ? (
                          <StatusBadge tone="info">Copied</StatusBadge>
                        ) : null}
                      </Inline>
                    )}
                  </Stack>
                );
              })}
              <Lines title="Check before you use it" items={result.check} />
              <Lines title="Based on" items={result.basedOn} />
            </Stack>
          </section>
        ) : null}
      </Stack>
    </DisclosureSection>
  );
}

function Lines({ title, items }: { title: string; items: readonly string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <strong>{title}</strong>
      <ul>
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
