import {
  Button,
  EmptyState,
  Field,
  Inline,
  Input,
  Notice,
  Panel,
  QueryState,
  Radio,
  RecordFacts,
  Select,
  Stack,
  Textarea,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useId, useState, type FormEvent } from 'react';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import {
  aboutAnswers,
  knowAnswers,
  learnerAnswersProblem,
  learnerReport,
  safeAnswers,
  toldLimit,
  whatLimit,
  type LearnerAnswers,
} from '../lib/learner-safety-report.js';
import { useSdkQuery } from '../lib/query.js';
import { useSafeguardingSubmission } from '../lib/safeguarding-submission.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

const blank: LearnerAnswers = {
  what: '',
  safe: '',
  about: '',
  know: '',
  when: '',
  told: '',
};

/**
 * A learner's own safety report, in words a child can use. Two questions are
 * needed; the rest are optional. It is stored as the same safeguarding record
 * staff reports are.
 */
export function LearnerReportForm({
  operationId,
  personId,
}: {
  operationId: string;
  personId: string;
}) {
  const safeId = useId();
  const [answers, setAnswers] = useState(blank);
  const { attempt, receipt, pending, error, setError, send } =
    useSafeguardingSubmission(
      'self',
      'We can’t tell if your report was sent. You can try again, and it will only be sent once. If you need help now, talk to an adult you trust.',
      'Your report was not sent. It can’t be sent from here right now, so please tell an adult you trust. What you wrote is still on this page.',
    );
  const locked = pending || Boolean(attempt);
  const answer = (name: keyof LearnerAnswers, value: string) => {
    setAnswers((current) => ({ ...current, [name]: value }));
    setError('');
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const accepted = await send(() => {
      const problem = learnerAnswersProblem(answers, Date.now());
      if (problem) {
        setError(problem);
        return undefined;
      }
      return {
        ...learnerReport(answers, Date.now()),
        operationId,
        personId,
        contextKind: 'self',
        contextId: null,
        idempotencyKey: crypto.randomUUID(),
      };
    });
    if (accepted) setAnswers(blank);
  }

  if (receipt) {
    return (
      <Stack>
        <Notice tone="success" announcement="polite">
          We got your report. Thank you for telling us.
        </Notice>
        <p>
          The safeguarding team can read it now, but we can’t say when they
          will. If you need help now, talk to an adult you trust.
        </p>
        <RecordFacts
          columns={1}
          items={[
            { label: 'Report number', value: receipt.reportId },
            { label: 'Sent', value: formatDateTime(receipt.receivedAt) },
          ]}
        />
        <p>Keep the number if you want to check your report later.</p>
      </Stack>
    );
  }

  return (
    <form noValidate onSubmit={(event) => void submit(event)}>
      <Stack>
        <Field label="What happened?" required>
          <Textarea
            required
            maxLength={whatLimit}
            value={answers.what}
            disabled={locked}
            onChange={(event) => answer('what', event.target.value)}
          />
        </Field>
        <div role="radiogroup" aria-labelledby={safeId} aria-required="true">
          <Stack gap="compact">
            <span id={safeId}>Are you safe right now?</span>
            <Inline wrap>
              {safeAnswers.map((item) => (
                <label key={item.value}>
                  <Radio
                    name={safeId}
                    value={item.value}
                    checked={answers.safe === item.value}
                    disabled={locked}
                    onChange={() => answer('safe', item.value)}
                  />{' '}
                  {item.label}
                </label>
              ))}
            </Inline>
          </Stack>
        </div>
        {answers.safe === 'no' || answers.safe === 'unsure' ? (
          <Notice tone="danger" announcement="assertive">
            Get help now. Go to an adult you trust, or call your local emergency
            number. Don’t wait for an answer to this report.
          </Notice>
        ) : null}
        <p>You can skip any of these questions.</p>
        <Field label="What is it about? (optional)">
          <Select
            value={answers.about}
            disabled={locked}
            onChange={(event) => answer('about', event.target.value)}
          >
            <option value="">Skip</option>
            {aboutAnswers.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="How do you know about it? (optional)">
          <Select
            value={answers.know}
            disabled={locked}
            onChange={(event) => answer('know', event.target.value)}
          >
            <option value="">Skip</option>
            {knowAnswers.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="When did it happen? (optional)">
          <Input
            type="datetime-local"
            value={answers.when}
            disabled={locked}
            onChange={(event) => answer('when', event.target.value)}
          />
        </Field>
        <Field label="Have you told anyone, or done anything about it? (optional)">
          <Textarea
            maxLength={toldLimit}
            value={answers.told}
            disabled={locked}
            onChange={(event) => answer('told', event.target.value)}
          />
        </Field>
        {error ? (
          <Notice tone="danger" announcement="assertive">
            {error}
          </Notice>
        ) : null}
        <Button type="submit" disabled={pending} loading={pending}>
          {pending ? 'Sending...' : attempt ? 'Try again' : 'Send report'}
        </Button>
      </Stack>
    </form>
  );
}

/** Finds which school the report goes to, asking only when there are several. */
export function LearnerSafetyReport() {
  const { client, session, scopeKey } = useScopedSdk();
  const [chosenId, setChosenId] = useState('');
  const choices = useSdkQuery(scopeKey + ':safeguarding-placements', (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/me/participation', {
            signal,
            params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
          }),
        ),
      { maxPages: 10, signal },
    ),
  );
  const active = (choices.data?.items ?? []).filter(
    (item) =>
      item.state === 'active' &&
      (!item.startsAt || Date.parse(item.startsAt) <= Date.now()) &&
      (!item.endsAt || Date.parse(item.endsAt) > Date.now()),
  );
  // Every class of one operation reports to the same team.
  const oneTeam =
    choices.data?.complete === true &&
    new Set(active.map((item) => item.operationId)).size === 1;
  const selected = oneTeam
    ? active[0]
    : active.find((item) => item.id === chosenId);
  return (
    <Panel
      title="Tell us about something unsafe"
      description="Use this if something is making you or someone else feel unsafe."
    >
      <QueryState
        loading={choices.loading ? 'Getting your classes.' : undefined}
        error={choices.error ? 'We could not get your classes.' : undefined}
        onRetry={() => void choices.refetch()}
        isEmpty={!choices.loading && active.length === 0}
        empty={
          <EmptyState
            title="You can’t send a report here right now"
            description="You need to be in a class to send one. Talk to an adult you trust instead."
          />
        }
      >
        <Stack>
          <Notice tone="attention">
            If you are in danger, don’t use this form. Go to an adult you trust,
            or call your local emergency number.
          </Notice>
          <p>
            <strong>Who will read this?</strong> Only the safeguarding team can
            open your report in Becomuna. Their job is to help keep people safe.
            They will see your name, and they may need to tell someone else to
            help you.
          </p>
          {oneTeam ? null : (
            <Field label="Which class are you in?" required>
              <Select
                value={chosenId}
                onChange={(event) => setChosenId(event.target.value)}
              >
                <option value="">Pick a class</option>
                {active.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {choices.data && !choices.data.complete ? (
            <Notice tone="info">
              Some of your classes may be missing from this list. If yours is
              not here, talk to an adult you trust.
            </Notice>
          ) : null}
          {selected && session ? (
            <LearnerReportForm
              key={scopeKey + ':' + selected.operationId}
              operationId={selected.operationId}
              personId={session.actor.personId}
            />
          ) : null}
        </Stack>
      </QueryState>
    </Panel>
  );
}
