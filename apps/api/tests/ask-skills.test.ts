import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  askActionKinds,
  askActions,
  askGroup,
  askLookups,
  askNeeds,
  askSources,
  type AskActionSkill,
  type AskLookup,
} from '../src/modules/assistant/ask-skills.js';
import {
  prepareAnswer,
  prepareUnderstanding,
} from '../src/modules/assistant/ask-task.js';
import { offeredActions } from '../src/modules/assistant/contracts.js';
import { textProviders } from '../src/modules/ai/provider-catalog.js';

interface Operation {
  operationId: string;
  tags: string[];
  requestBody?: {
    content: {
      'application/json': {
        schema: { properties: Record<string, Record<string, unknown>> };
      };
    };
  };
}
const contract = JSON.parse(
  readFileSync(
    new URL(
      '../../../packages/contracts/openapi/openapi.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as { paths: Record<string, Record<string, Operation>> };
const operations = new Map(
  Object.values(contract.paths).flatMap((methods) =>
    Object.entries(methods).map(
      ([method, operation]) =>
        [operation.operationId, { method, ...operation }] as const,
    ),
  ),
);
const lookups = Object.entries<AskLookup>(askLookups);
const actions = Object.entries<AskActionSkill>(askActions);

void test('every entry names operations that exist, and its module has a group', () => {
  for (const [name, { command, page, say }] of [...lookups, ...actions]) {
    const operation = operations.get(command);
    assert.ok(operation, `${name}: ${command}`);
    assert.ok(askGroup(operation.tags[0] ?? ''), `${name}: ${command}`);
    assert.ok(page && say.length >= 2, name);
  }
  for (const [name, { command }] of lookups)
    assert.equal(operations.get(command)?.method, 'get', name);
  for (const [name, { command, undo, verify }] of actions) {
    assert.notEqual(operations.get(command)?.method, 'get', name);
    assert.equal(operations.get(verify)?.method, 'get', name);
    if (undo) assert.notEqual(operations.get(undo)?.method ?? 'get', 'get');
  }
});

void test('an action asks for, or chooses, whatever may be missing', () => {
  for (const [name, entry] of actions) {
    assert.ok(entry.not.length >= 2, name);
    assert.ok(entry.button && entry.confirm && entry.does, name);
    for (const [field, { shape }] of Object.entries(entry.fields))
      if (shape.safeParse(null).success)
        assert.ok(
          field in entry.ask || field in entry.defaults,
          `${name}: ${field}`,
        );
    if (entry.find) assert.ok(entry.find.lookup in askLookups, name);
    for (const need of entry.needs) assert.ok(askNeeds.includes(need), name);
  }
});

void test('a field the command also takes has the limits of its contract', () => {
  for (const [name, { command, fields }] of actions) {
    const body =
      operations.get(command)?.requestBody?.content['application/json'].schema
        .properties ?? {};
    for (const [field, { shape }] of Object.entries(fields)) {
      const taken = body[field];
      if (!taken) continue;
      const accepts = (value: unknown) => shape.safeParse(value).success;
      const { maxLength, enum: choices } = taken as {
        maxLength?: number;
        enum?: string[];
      };
      assert.ok(
        maxLength ?? choices,
        `${name}: ${field} has no limit to check`,
      );
      if (maxLength)
        assert.deepEqual(
          [accepts('x'.repeat(maxLength)), accepts('x'.repeat(maxLength + 1))],
          [true, false],
          `${name}: ${field}`,
        );
      for (const choice of choices ?? []) assert.ok(accepts(choice));
      if (choices) assert.ok(!accepts('something else'));
    }
  }
});

void test('no entry names a provider', () => {
  const list = JSON.stringify([askLookups, askActions]).toLowerCase();
  for (const provider of [
    ...Object.keys(textProviders),
    'claude',
    'resend',
    'stripe',
    'livekit',
    'cloudflare',
  ])
    assert.ok(!new RegExp(`\\b${provider}\\b`).test(list), provider);
});

const question = {
  turnId: '00000000-0000-4000-8000-000000000001',
  question: 'What is due this week?',
  earlier: [],
  today: '2026-12-31',
  timeZone: 'America/New_York',
  todayLabel: 'Thursday, December 31, 2026',
};

void test('the model is told of every skill briefly, and of one in full', () => {
  const plan = prepareUnderstanding(question).request;
  for (const name of [...askSources, ...askActionKinds])
    assert.ok(plan.instructions.includes(`"${name}"`), name);
  // Short enough for many more entries beside the longest question.
  assert.ok(plan.instructions.length < 5000, `${plan.instructions.length}`);
  const means = (kind: string) =>
    Object.values(
      askActions[kind as keyof typeof askActions].fields as Record<
        string,
        { means?: string }
      >,
    ).flatMap((field) => field.means ?? []);
  for (const chosen of [null, ...askActionKinds]) {
    const { instructions, input } = prepareAnswer(question, [], chosen).request;
    assert.ok(instructions.length < 5500, `${chosen} ${instructions.length}`);
    for (const kind of askActionKinds) {
      assert.equal(instructions.includes(`"kind":"${kind}"`), kind === chosen);
      if (kind === chosen)
        for (const text of means(kind)) assert.ok(instructions.includes(text));
    }
    // What is chosen changes the instructions and nothing else that is sent.
    assert.deepEqual(
      { ...(JSON.parse(input) as object), taskDigest: null },
      {
        ...(JSON.parse(prepareAnswer(question, []).request.input) as object),
        taskDigest: null,
      },
    );
  }
});

void test('only the chosen action can be proposed', () => {
  const action = {
    kind: 'add_appointment',
    title: 'Dentist',
    date: null,
    time: null,
    minutes: null,
    extras: [],
  };
  const propose = (chosen: 'add_appointment' | null) => {
    const task = prepareAnswer(question, [], chosen);
    return task.validate(
      JSON.stringify({
        schema: 'ask-answer/v1',
        taskDigest: task.taskDigest,
        blocks: [{ kind: 'paragraph', text: 'Here.', records: [] }],
        action,
      }),
    ).action;
  };
  assert.deepEqual(propose('add_appointment'), action);
  assert.throws(() => propose(null), { reason: 'wrong_shape' });
});

void test('a service that is not set up is named, and only by what it does', () => {
  for (const action of offeredActions(() => true))
    assert.deepEqual(action.missing, []);
  for (const action of offeredActions(() => false))
    assert.deepEqual(action.missing, askActions[action.kind].needs);
});
