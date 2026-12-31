import assert from 'node:assert/strict';
import test from 'node:test';
import { futureInstant } from '../src/lib/future-instant.js';
import { surveyCode } from '../src/lib/survey-input.js';
import {
  organizationAccess,
  organizationSectionPath,
  partnerOf,
  partnerStage,
  referenceError,
  waitingPartners,
} from '../src/lib/organization-sections.js';

const own = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const workspace = (capabilities: string[], extra = {}) => ({
  organizationId: own,
  capabilities,
  ...extra,
});
const relationship = (state: string, sourceId: string, targetId: string) => ({
  id: `${sourceId}:${targetId}`,
  typeCode: 'affiliated_with',
  state,
  sourceKind: 'organization',
  sourceId,
  targetKind: 'organization',
  targetId,
});

void test('a section and its view have one address on the organization', () => {
  assert.equal(
    organizationSectionPath(own, 'settings', 'go-links'),
    `/organizations/${own}?section=settings&view=go-links`,
  );
});

void test('sections open only for those who may use them', () => {
  const member = organizationAccess(workspace([]), own);
  assert.equal(member.sections.includes('communications'), false);
  assert.equal(member.sections.includes('finance'), false);
  assert.equal(member.sections.includes('partners'), true);
  assert.equal(member.sections.includes('history'), false);

  const finance = organizationAccess(workspace(['read_finance']), own);
  assert.equal(finance.sections.includes('finance'), true);
  assert.equal(finance.funding, false);

  const manager = organizationAccess(workspace(['manage_organization']), own);
  assert.equal(manager.sections.includes('communications'), true);
  assert.equal(manager.sections.includes('finance'), true);
  assert.equal(manager.sections.includes('history'), true);
  assert.equal(manager.invoices, false);
  assert.equal(manager.fundingDecisions, false);
});

void test('permissions in one organization open nothing in another', () => {
  const access = organizationAccess(
    workspace(['manage_organization', 'write_finance']),
    other,
  );
  assert.equal(access.manage, false);
  assert.equal(access.sections.includes('communications'), false);
  assert.equal(access.sections.includes('finance'), false);
});

void test('a leader of one site does not change organization settings', () => {
  const access = organizationAccess(
    workspace(['manage_organization'], { siteScoped: true }),
    own,
  );
  assert.equal(access.manage, true);
  assert.equal(access.manageWide, false);
  assert.equal(access.sections.includes('history'), false);
});

void test('only the organization that was asked accepts a relationship', () => {
  const incoming = relationship('proposed', other, own);
  const outgoing = relationship('proposed', own, other);
  const accepted = relationship('accepted', other, own);
  const ended = relationship('revoked', other, own);
  assert.deepEqual(
    waitingPartners([incoming, outgoing, accepted, ended], own),
    [incoming],
  );
  assert.equal(partnerStage(outgoing, own).canEnd, true);
  assert.equal(partnerStage(accepted, own).canEnd, true);
  assert.equal(partnerStage(ended, own).canEnd, false);
  assert.equal(partnerOf(incoming, own).id, other);
  assert.equal(partnerOf(outgoing, own).id, other);
});

void test('a partner reference is complete or left empty', () => {
  assert.equal(referenceError(''), undefined);
  assert.equal(referenceError(` ${own} `), undefined);
  assert.ok(referenceError('10000000'));
});

void test('a deadline must be a real time still to come', () => {
  const now = Date.parse('2027-01-01T00:00:00Z');
  assert.equal(
    futureInstant('2027-01-02T00:00:00Z', now),
    '2027-01-02T00:00:00.000Z',
  );
  assert.throws(() => futureInstant('2026-12-31T00:00:00Z', now));
  assert.throws(() => futureInstant('soon', now));
});

void test('a survey title becomes a code the database accepts', () => {
  const id = 'ABCDEF01-0000-4000-8000-000000000001';
  assert.equal(
    surveyCode('Family feedback, 2027!', id),
    'family_feedback_2027_abcdef01',
  );
  for (const title of ['2027 plans', '¿?', 'x'.repeat(200)])
    assert.match(surveyCode(title, id), /^[a-z][a-z0-9_]{1,63}$/);
});
