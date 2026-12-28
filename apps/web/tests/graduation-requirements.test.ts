import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatGraduationRequirements,
  parseGraduationRequirements,
} from '../src/lib/graduation-requirements.js';

void test('reads credits, a total, another name and what staff confirm', () => {
  assert.deepEqual(
    parseGraduationRequirements(
      'English, 4\nLanguage arts = Reading, 1.5\n\nTotal credits, 24\nService hours',
    ),
    {
      items: [
        { title: 'English', credits: '4', subject: 'English' },
        { title: 'Language arts', credits: '1.5', subject: 'Reading' },
        { title: 'Total credits', credits: '24' },
        { title: 'Service hours' },
      ],
    },
  );
});

void test('writes a published list back as it was typed', () => {
  const text =
    'English, 4\nLanguage arts = Reading, 1.5\nTotal credits, 24\nService hours';
  const parsed = parseGraduationRequirements(text);
  assert.ok('items' in parsed);
  assert.equal(
    formatGraduationRequirements(
      parsed.items.map(({ title, subject, credits }) => ({
        title,
        subject: subject ?? null,
        credits: credits ?? null,
      })),
    ),
    text,
  );
});

void test('refuses lists that would mislead', () => {
  for (const text of [
    '',
    'English, 4\nenglish, 2',
    'English, 4\nLanguage arts = english, 1',
    'English, 0',
    'English, 2000',
    'Total credits',
    ', 4',
  ])
    assert.ok('error' in parseGraduationRequirements(text), text);
});
