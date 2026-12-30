import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createIssuedRecordRenderer,
  diplomaContent,
  totalCredits,
  transcriptContent,
  type IssuedRecord,
} from '../src/modules/files/issued-record-document.js';
import { createPdfDocumentRenderer } from '../src/modules/files/pdf-renderer.js';

type Renderer = ReturnType<typeof createPdfDocumentRenderer>;

const grade = (title: string, term: string, credits: string) => ({
  result: { grade: 'A' },
  credits,
  metadata: {
    class_title: title,
    year_name: '2026-2027',
    term_name: term,
    recorded_credit_units: credits,
    credit_awards: [{ subject: 'English', credit_units: credits }],
  },
});
const transcript: IssuedRecord = {
  kind: 'transcript',
  issued_at: new Date('2026-12-01T12:00:00Z'),
  issuer_name: 'Fields School',
  student_name: 'Synthetic Learner',
  student_number: 'F-1',
  superseded: false,
  snapshot: {
    grades: [
      grade('Writing', 'Fall', '0.100000'),
      grade('Reading', 'Fall', '0.200000'),
      grade('Speech', 'Spring', '1'),
      { result: null },
    ],
  },
};

void test('a transcript lists each term and adds credits exactly', () => {
  const { sections } = transcriptContent(transcript);
  assert.deepEqual(
    sections.map((section) => section.heading),
    [
      'Synthetic Learner',
      '2026-2027, Fall',
      '2026-2027, Spring',
      'Term not recorded',
      'Total',
    ],
  );
  assert.deepEqual(sections[1]?.table?.rows[0], [
    'Writing',
    'English',
    'A',
    '0.1',
  ]);
  assert.equal(sections.at(-1)?.paragraphs[0], 'Credits earned: 1.3');
  assert.equal(totalCredits([]), '0');
});

void test('a transcript shows the average it was issued with', () => {
  const { sections } = transcriptContent({
    ...transcript,
    snapshot: {
      ...transcript.snapshot,
      gpa: {
        cumulative: '2.75',
        credits: '12',
        terms: [
          { name: '2026-2027, Fall', gpa: '2.44', credits: '9' },
          { name: '2026-2027, Spring', gpa: null, credits: '0' },
        ],
        classes: [
          { classTitle: 'Writing', grade: 'F', treatment: 'repeated' },
          { classTitle: 'Reading', grade: 'A', treatment: 'counted' },
        ],
      },
    },
  });
  assert.deepEqual(sections[1]?.paragraphs, [
    'Grade point average this term: 2.44 over 9 credits',
  ]);
  assert.deepEqual(sections[2]?.paragraphs, []);
  assert.deepEqual(sections.at(-1)?.paragraphs.slice(1, 3), [
    'Cumulative grade point average: 2.75 over 12 credits',
    'Repeated classes left out of the cumulative average: Writing (F)',
  ]);
});

void test('a diploma says who graduated, where and when', () => {
  const [section] = diplomaContent({
    ...transcript,
    kind: 'diploma',
    snapshot: { graduatedOn: '2026-11-30' },
  }).sections;
  assert.equal(section?.heading, 'Synthetic Learner');
  assert.ok(
    section.paragraphs.includes('Graduation approved November 30, 2026'),
  );
});

void test('files are made one at a time and a failure does not stop the next', async () => {
  let running = 0;
  let calls = 0;
  const renderer = {
    render: async () => {
      assert.equal(++running, 1);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      calls += 1;
      if (calls === 1) throw new Error('no browser');
      return { bytes: new Uint8Array([1]), sha256: 'a'.repeat(64) };
    },
  } as unknown as Renderer;
  const render = createIssuedRecordRenderer(renderer);
  const results = await Promise.allSettled([
    render('one', transcript),
    render('two', transcript),
    render('three', { ...transcript, kind: 'diploma' }),
  ]);
  assert.deepEqual(
    results.map((result) => result.status),
    ['rejected', 'fulfilled', 'fulfilled'],
  );
  const [failed] = results;
  assert.ok(failed?.status === 'rejected');
  assert.equal((failed.reason as { statusCode?: number }).statusCode, 503);
  await assert.rejects(render('four', { ...transcript, kind: 'report_card' }));
});
