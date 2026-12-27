import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { useState } from 'react';
import { installTestDom } from './dom.js';
import { useAdministrationForm } from '../src/lib/administration-form.js';
import {
  studioDraftKey,
  useStudioAdvance,
} from '../src/lib/program-studio-step.js';
import { clearQueryCache, useSdkQuery } from '../src/lib/query.js';

const dom = installTestDom();
const { act, cleanup, renderHook, waitFor } =
  await import('@testing-library/react');
afterEach(() => {
  cleanup();
  clearQueryCache();
});
after(() => dom.window.close());

interface Saved {
  revision: number;
  outcomes: string;
  rules: string;
}

/** Two studio steps over one settings record whose reads the test releases. */
async function studio() {
  let server: Saved = { revision: 1, outcomes: '', rules: '' };
  let reads: { finish: () => void; fail: () => void }[] = [];
  const sent: { step: string; expectedRevision: number; answer: string }[] = [];
  const save = (
    step: 'outcomes' | 'rules',
    revision: number,
    answer: string,
  ) => {
    sent.push({ step, expectedRevision: revision, answer });
    if (revision !== server.revision)
      return Promise.reject(new Error('Settings changed.'));
    server = { ...server, revision: revision + 1, [step]: answer };
    return Promise.resolve(server);
  };
  const { result } = renderHook(() => {
    const [step, setStep] = useState<string | null>('outcomes');
    const query = useSdkQuery<Saved>(
      'studio',
      () =>
        new Promise((resolve, reject) => {
          reads.push({
            finish: () => resolve(server),
            fail: () => reject(new Error('Read unavailable')),
          });
        }),
    );
    const settings = query.data;
    const advance = useStudioAdvance(step, setStep);
    const revision = settings?.revision ?? 1;
    const outcomesDraft = { answer: settings?.outcomes ?? '' };
    const outcomes = useAdministrationForm({
      initial: outcomesDraft,
      draftKey: studioDraftKey('version', outcomesDraft),
      commandScope: 'version',
      validate: () => ({}),
      submit: (draft) => save('outcomes', revision, draft.answer),
      onAccepted: advance('rules', [query.refetch]),
    });
    const rulesDraft = { answer: settings?.rules ?? '' };
    const rules = useAdministrationForm({
      initial: rulesDraft,
      draftKey: studioDraftKey('version', rulesDraft),
      commandScope: 'version',
      validate: () => ({}),
      submit: (draft) => save('rules', revision, draft.answer),
      onAccepted: advance('calendar', [query.refetch]),
    });
    return { step, setStep, settings, outcomes, rules };
  });
  const release = async (how: 'finish' | 'fail' = 'finish') => {
    await waitFor(() => assert.ok(reads.length));
    await act(async () => {
      const waiting = reads;
      reads = [];
      for (const read of waiting) read[how]();
      await Promise.resolve();
    });
  };
  await release();
  await waitFor(() => assert.equal(result.current.settings?.revision, 1));
  const type = (form: 'outcomes' | 'rules', answer: string) =>
    act(() => result.current[form].onDraftChange({ answer }));
  const submit = (form: 'outcomes' | 'rules') =>
    act(async () => {
      result.current[form].onSubmit();
      await Promise.resolve();
    });
  return {
    result,
    sent,
    release,
    type,
    submit,
    /** Another author's save, seen at the next read. */
    elsewhere: (change: Partial<Saved>) => {
      server = { ...server, ...change, revision: server.revision + 1 };
    },
  };
}

void test('a saved step opens the next one only when the refreshed settings are in', async () => {
  const { result, sent, release, type, submit } = await studio();
  type('outcomes', 'credit');
  await submit('outcomes');
  await waitFor(() => assert.equal(sent.length, 1));
  assert.equal(result.current.step, 'outcomes');
  assert.equal(result.current.outcomes.command.kind, 'pending');

  await release();
  await waitFor(() => assert.equal(result.current.step, 'rules'));
  assert.equal(result.current.settings?.revision, 2);

  type('rules', 'daily');
  await submit('rules');
  await release();
  await waitFor(() => assert.equal(result.current.step, 'calendar'));
  assert.deepEqual(sent[1], {
    step: 'rules',
    expectedRevision: 2,
    answer: 'daily',
  });
});

void test('answers typed in another step during a save survive the new revision', async () => {
  const { result, sent, release, type, submit } = await studio();
  type('outcomes', 'credit');
  await submit('outcomes');
  act(() => result.current.setStep('pricing'));
  type('rules', 'daily');

  await release();
  await waitFor(() => assert.equal(result.current.settings?.revision, 2));
  await waitFor(() =>
    assert.equal(result.current.outcomes.command.kind, 'accepted'),
  );
  assert.equal(result.current.rules.draft.answer, 'daily');
  assert.equal(result.current.rules.dirty, true);
  // The person chose where to go; the save does not move them.
  assert.equal(result.current.step, 'pricing');

  await submit('rules');
  assert.equal(sent[1]?.expectedRevision, 2);
});

void test("another author's answers to the same step replace the draft", async () => {
  const { result, release, type, submit, elsewhere } = await studio();
  type('rules', 'daily');
  type('outcomes', 'credit');
  await submit('outcomes');
  elsewhere({ rules: 'per session' });
  await release();
  await waitFor(() => assert.equal(result.current.settings?.revision, 3));
  assert.equal(result.current.rules.draft.answer, 'per session');
  assert.equal(result.current.rules.dirty, false);
});

void test('a failed readback keeps the saved step open and says it was saved', async () => {
  const { result, release, type, submit } = await studio();
  type('outcomes', 'credit');
  await submit('outcomes');
  await release('fail');
  await waitFor(() =>
    assert.equal(result.current.outcomes.command.kind, 'accepted'),
  );
  assert.equal(result.current.step, 'outcomes');
});
