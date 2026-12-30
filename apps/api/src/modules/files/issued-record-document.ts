import type { FastifyInstance } from 'fastify';
import {
  withAttributedPrincipal,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
import {
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import type { DocumentDesign } from './document-design.js';
import type { DocumentContent } from './document-renderer.js';
import {
  createPdfDocumentRenderer,
  type PdfDocumentRenderer,
} from './pdf-renderer.js';

/** An issued transcript or diploma, as its permanent record holds it. */
export interface IssuedRecord {
  kind: string;
  issued_at: Date;
  issuer_name: string;
  student_name: string;
  student_number: string;
  snapshot: Record<string, unknown>;
  superseded: boolean;
}

const NOT_RECORDED = 'Not recorded';
const longDate = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'long',
  timeZone: 'UTC',
});

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : {};
}

function words(value: unknown): string {
  if (typeof value === 'number') return String(value);
  return typeof value === 'string' ? value.trim() : '';
}

/** Credits as the record keeps them, without trailing zeros. */
function creditText(value: unknown): string {
  const text = words(value);
  return /^\d+\.\d+$/.test(text) ? text.replace(/\.?0+$/, '') : text;
}

function gradeRows(snapshot: Record<string, unknown>) {
  const grades = Array.isArray(snapshot['grades']) ? snapshot['grades'] : [];
  return grades.map((entry) => {
    const grade = object(entry);
    const metadata = object(grade['metadata']);
    const awards = Array.isArray(metadata['credit_awards'])
      ? metadata['credit_awards'].map(object)
      : [];
    const result = grade['result'];
    return {
      term:
        [metadata['year_name'], metadata['term_name']]
          .map(words)
          .filter(Boolean)
          .join(', ') || NOT_RECORDED,
      cells: [
        words(metadata['class_title']) || NOT_RECORDED,
        awards
          .map((award) => words(award['subject']))
          .filter(Boolean)
          .join(', '),
        words(object(result)['grade'] ?? result) || NOT_RECORDED,
        creditText(metadata['recorded_credit_units'] ?? grade['credits']) ||
          '0',
      ],
      credits: awards.map((award) => words(award['credit_units'])),
    };
  });
}

/** Adds decimal credits exactly, to the six places they are stored with. */
export function totalCredits(values: readonly string[]): string {
  const total = values.reduce((sum, value) => {
    const [whole = '0', part = ''] = value.split('.');
    return sum + BigInt(whole + part.slice(0, 6).padEnd(6, '0'));
  }, 0n);
  const digits = total.toString().padStart(7, '0');
  return creditText(`${digits.slice(0, -6)}.${digits.slice(-6)}`);
}

/** The grade point average a transcript was issued with, if it has one. */
function averageLines(snapshot: Record<string, unknown>) {
  const average = object(snapshot['gpa']);
  const list = (key: string) =>
    Array.isArray(average[key]) ? average[key].map(object) : [];
  const over = (gpa: unknown, credits: unknown) =>
    `${words(gpa)} over ${creditText(credits)} credits`;
  const repeated = list('classes')
    .filter((item) => item['treatment'] === 'repeated')
    .map((item) => `${words(item['classTitle'])} (${words(item['grade'])})`);
  return {
    term: (name: string) =>
      list('terms')
        .filter((term) => term['name'] === name && words(term['gpa']))
        .map(
          (term) =>
            `Grade point average this term: ${over(term['gpa'], term['credits'])}`,
        ),
    total: words(average['cumulative'])
      ? [
          `Cumulative grade point average: ${over(average['cumulative'], average['credits'])}`,
          ...(repeated.length
            ? [
                `Repeated classes left out of the cumulative average: ${repeated.join(', ')}`,
              ]
            : []),
        ]
      : [],
  };
}

export function transcriptContent(record: IssuedRecord): DocumentContent {
  const rows = gradeRows(record.snapshot);
  const terms = [...new Set(rows.map((row) => row.term))].sort();
  const average = averageLines(record.snapshot);
  return {
    title: 'Academic transcript',
    issuer: record.issuer_name,
    accentColor: '#101d39',
    sections: [
      {
        heading: record.student_name,
        paragraphs: [
          `Student number: ${record.student_number}`,
          `Issued ${longDate.format(record.issued_at)}`,
          ...(record.superseded
            ? ['The school has replaced this transcript with a corrected one.']
            : []),
        ],
      },
      ...terms.map((term) => ({
        heading: term === NOT_RECORDED ? 'Term not recorded' : term,
        paragraphs: average.term(term),
        table: {
          headers: ['Class', 'Subject', 'Grade', 'Credits'],
          rows: rows.filter((row) => row.term === term).map((row) => row.cells),
        },
      })),
      {
        heading: 'Total',
        paragraphs: [
          `Credits earned: ${totalCredits(rows.flatMap((row) => row.credits))}`,
          ...average.total,
          'A transcript does not certify graduation.',
        ],
      },
    ],
  };
}

export function diplomaContent(record: IssuedRecord): DocumentContent {
  const graduated = words(record.snapshot['graduatedOn']);
  return {
    title: 'Diploma',
    issuer: record.issuer_name,
    accentColor: '#101d39',
    sections: [
      {
        heading: record.student_name,
        paragraphs: [
          `${record.issuer_name} certifies that this student has met the requirements for graduation.`,
          ...(/^\d{4}-\d{2}-\d{2}$/.test(graduated)
            ? [
                `Graduation approved ${longDate.format(new Date(graduated + 'T00:00:00Z'))}`,
              ]
            : []),
          `Issued ${longDate.format(record.issued_at)}`,
          `Student number: ${record.student_number}`,
          'The school’s own record shows whether this diploma is still valid.',
        ],
      },
    ],
  };
}

function requireFile(record: IssuedRecord) {
  if (record.kind !== 'transcript' && record.kind !== 'diploma')
    throw new ApiError(404, 'not_found', 'This record has no file.');
}

const waiting = 8;

/** Renders one file at a time; past a few waiting, asks to try again. */
export function createIssuedRecordRenderer(
  renderer: PdfDocumentRenderer = createPdfDocumentRenderer(),
) {
  let last: Promise<unknown> = Promise.resolve();
  let pending = 0;
  return async (id: string, record: IssuedRecord) => {
    const transcript = record.kind === 'transcript';
    requireFile(record);
    const unavailable = () =>
      new ApiError(
        503,
        'unavailable',
        'The file could not be made. Try again in a minute.',
      );
    if (pending >= waiting) throw unavailable();
    pending += 1;
    const design: DocumentDesign = {
      footerText: `Record ${id}`,
      ...(transcript
        ? { watermark: record.superseded ? 'REPLACED' : '' }
        : { pageNumbers: false, fontFamily: 'serif' }),
    };
    const next = last.then(() =>
      renderer.render(
        transcript ? transcriptContent(record) : diplomaContent(record),
        design,
      ),
    );
    last = next.catch(() => undefined);
    try {
      const file = await next;
      return {
        filename: `${record.kind}-${id}.pdf`,
        contentType: 'application/pdf' as const,
        sha256: file.sha256,
        contentBase64: Buffer.from(file.bytes).toString('base64'),
      };
    } catch (cause) {
      throw Object.assign(unavailable(), { cause });
    } finally {
      pending -= 1;
    }
  };
}

const response = {
  200: recordSchemaOf({
    filename: { type: 'string' },
    contentType: { type: 'string', enum: ['application/pdf'] },
    sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    contentBase64: { type: 'string' },
  }),
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;
const shared = { tags: ['Files'], security: [{ bearerAuth: [] }], response };

export function registerIssuedRecordDocumentRoutes(
  server: FastifyInstance,
  database: Database,
  renderer?: PdfDocumentRenderer,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const render = createIssuedRecordRenderer(renderer);

  app.get(
    '/api/v1/academic-records/:issuanceId/file',
    {
      schema: {
        ...shared,
        operationId: 'downloadIssuedRecord',
        description:
          'An issued transcript or diploma as a PDF, for the student, a verified guardian and staff who keep records. A revoked diploma has no file.',
        params: recordSchemaOf({ issuanceId: uuidSchema }),
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { issuanceId } = request.params;
      const record = await withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) =>
          requireVisibleResult(
            (
              await sql.query<IssuedRecord>(
                'SELECT * FROM becomuna_auth.issued_record_document($1)',
                [issuanceId],
              )
            ).rows,
          ),
      );
      return render(issuanceId, record);
    },
  );

  app.post(
    '/api/v1/credential-releases/:releaseId/file',
    {
      schema: {
        ...shared,
        operationId: 'downloadReleasedRecord',
        description:
          'A transcript or diploma the school released to the signed-in person, as a PDF. The school sees that it was opened.',
        params: recordSchemaOf({ releaseId: uuidSchema }),
        body: { type: 'object', additionalProperties: false, properties: {} },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { releaseId } = request.params;
      const record = await withAttributedPrincipal(
        database,
        bearerCredential(request.headers.authorization),
        false,
        async (sql, principal) => {
          const opened = requireVisibleResult(
            (
              await sql.query<IssuedRecord>(
                `SELECT kind, issued_at, coalesce(snapshot->>'issuerName',
                   snapshot->'metadata'->>'issuer_name', issuer_name) AS issuer_name,
                   coalesce(snapshot->>'studentName',
                     snapshot->'metadata'->>'student_name', 'Student') AS student_name,
                   coalesce(snapshot->>'studentNumber', snapshot->>'student_number', '') AS student_number,
                   snapshot, false AS superseded
                 FROM becomuna_auth.open_credential_release($1,$2,$3)`,
                [principal.sessionId, principal.digest, releaseId],
              )
            ).rows,
          );
          // Refused before the opening is recorded.
          requireFile(opened);
          return opened;
        },
      );
      return render(releaseId, record);
    },
  );
}
