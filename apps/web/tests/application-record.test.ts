import assert from 'node:assert/strict';
import test from 'node:test';
import {
  answerError,
  applicationFileError,
  documentKind,
} from '../src/lib/application-record.js';

void test('an answer is required only when the details are signed', () => {
  const needed = { max: 5, needed: true };
  assert.equal(answerError(needed, ' ', false), undefined);
  assert.match(answerError(needed, ' ', true) ?? '', /before you sign/);
  assert.equal(answerError(needed, ' 12345 ', true), undefined);
  assert.match(answerError(needed, '123456', false) ?? '', /5 characters/);
  assert.equal(answerError({ max: 5 }, '', true), undefined);
});

void test('a document is a PDF or picture of a known kind', () => {
  const file = (type: string) => new File(['x'], 'copy', { type });
  assert.equal(applicationFileError(file('application/pdf')), undefined);
  assert.match(applicationFileError(file('text/html')) ?? '', /PDF/);
  assert.match(applicationFileError('') ?? '', /Choose/);
  assert.equal(documentKind('proof_of_age'), 'proof_of_age');
  assert.equal(documentKind('toString'), undefined);
});
