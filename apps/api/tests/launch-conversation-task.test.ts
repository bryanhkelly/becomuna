import assert from 'node:assert/strict';
import test from 'node:test';
import { conversationSections } from '../src/modules/launch/conversation-sections.js';
import {
  prepareConversationTask,
  validateConversationOutput,
  type ConversationContext,
} from '../src/modules/launch/conversation-task.js';
import { workstreamKeys } from '../src/modules/launch/workspace-contracts.js';

const context: ConversationContext = {
  launchId: 'f1000000-0000-4000-8000-0000000000aa',
  workstream: 'site_identity',
  baseBriefRevision: 3,
  site: { name: 'Harbor Learning', kind: 'physical' },
  fields: {
    'site.name': { state: 'known', value: 'Harbor', basis: 'user_confirmed' },
  },
  decidedPaths: ['site.name'],
  turns: [
    { author: 'person', body: 'Hello' },
    { author: 'assistant', body: 'Welcome. What is the site called?' },
    { author: 'person', body: 'We serve working adults in Harbor County.' },
  ],
};

const answer = (digest: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    schema: 'launch-conversation/v1',
    taskDigest: digest,
    reply: 'Thanks.',
    changes: { set: {}, clear: [] },
    findings: [],
    ...extra,
  });

void test('every section has a conversation guide', () => {
  assert.deepEqual(
    Object.keys(conversationSections).sort(),
    [...workstreamKeys].sort(),
  );
  for (const section of Object.values(conversationSections)) {
    assert.ok(section.title && section.opening && section.guidance);
  }
});

void test('the task carries the conversation and binds its digest', () => {
  const task = prepareConversationTask(context);
  assert.match(task.taskDigest, /^[a-f0-9]{64}$/);
  assert.match(task.request.input, /working adults/);
  assert.match(task.request.instructions, /Your site/);
  assert.deepEqual(task.protectedPaths, ['site.name']);
  assert.equal(prepareConversationTask(context).taskDigest, task.taskDigest);
  assert.notEqual(
    prepareConversationTask({ ...context, baseBriefRevision: 4 }).taskDigest,
    task.taskDigest,
  );
  assert.throws(() =>
    prepareConversationTask({ ...context, turns: context.turns.slice(0, 2) }),
  );
});

void test('long conversations keep the newest turns within bounds', () => {
  const turns = Array.from({ length: 120 }, (_, index) => ({
    author: index % 2 ? ('assistant' as const) : ('person' as const),
    body: `turn ${index} ` + 'x'.repeat(900),
  }));
  turns.push({ author: 'person', body: 'latest message' });
  const task = prepareConversationTask({ ...context, turns });
  assert.ok(task.request.input.length < 28000);
  assert.match(task.request.input, /latest message/);
  assert.doesNotMatch(task.request.input, /turn 0 /);
});

void test('valid output becomes a reply with proposed changes', () => {
  const task = prepareConversationTask(context);
  const reply = validateConversationOutput(
    task,
    '```json\n' +
      answer(task.taskDigest, {
        changes: {
          set: {
            'community.served': {
              state: 'known',
              value: 'Working adults in Harbor County',
              basis: 'inferred',
              note: 'From your message.',
            },
          },
          clear: [],
        },
        findings: [
          {
            kind: 'question',
            message: 'Where do you meet?',
            path: 'location.address',
          },
        ],
      }) +
      '\n```',
  );
  assert.equal(reply.reply, 'Thanks.');
  assert.equal(reply.baseBriefRevision, 3);
  assert.deepEqual(Object.keys(reply.changes?.set ?? {}), ['community.served']);
  assert.equal(reply.findings.length, 1);
  assert.equal(
    validateConversationOutput(task, answer(task.taskDigest)).changes,
    null,
  );
});

void test('output that oversteps is refused before anything is recorded', () => {
  const task = prepareConversationTask(context);
  const field = (basis: string) => ({
    state: 'known',
    value: 'Elsewhere',
    basis,
    note: 'Guess.',
  });
  const refused = [
    'not json',
    answer('0'.repeat(64)),
    answer(task.taskDigest, { extra: true }),
    answer(task.taskDigest, { reply: 'x'.repeat(4001) }),
    // An approved decision cannot be changed by the assistant.
    answer(task.taskDigest, {
      changes: { set: { 'site.name': field('inferred') }, clear: [] },
    }),
    // Only a person can confirm a fact.
    answer(task.taskDigest, {
      changes: {
        set: { 'site.organization': field('user_confirmed') },
        clear: [],
      },
    }),
    // Fields belong to their own section.
    answer(task.taskDigest, {
      changes: { set: { 'brand.primaryColor': field('inferred') }, clear: [] },
    }),
    answer(task.taskDigest, {
      findings: [
        { kind: 'question', message: 'Color?', path: 'brand.primaryColor' },
      ],
    }),
  ];
  for (const text of refused) {
    assert.throws(
      () => validateConversationOutput(task, text),
      text.slice(0, 80),
    );
  }
});
