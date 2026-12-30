import type { LearnerReportCardPeriod } from '@becomuna/brentwood/pages';
import { formatDate } from './format.js';
import type {
  LearnerCredential as Credential,
  ReportCardGrade as Grade,
} from './learner-record-queries.js';
import { recordPath } from './record-routes.js';

/** A recorded date, or that none was recorded. */
export function recordedDate(value: string | null) {
  return formatDate(value, { empty: 'Not recorded' });
}

function gradeLabel(result: Grade['result']) {
  const grade = result['grade'] ?? result['letterGrade'];
  return typeof grade === 'string' || typeof grade === 'number'
    ? String(grade)
    : 'Not recorded';
}

/** Finalized grades grouped by the grading period that finalized them. */
export function reportCardPeriods(
  items: readonly Grade[],
): LearnerReportCardPeriod[] {
  const groups = new Map<string, Grade[]>();
  for (const item of items) {
    const key = [
      item.issuerId,
      item.yearId,
      item.termId,
      item.gradingPeriodId,
    ].join(':');
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return [...groups.entries()].map(([key, rows]) => {
    const first = rows[0]!;
    return {
      id: key,
      title:
        [first.yearName, first.termName, first.gradingPeriodTitle]
          .filter(Boolean)
          .join(' · ') || 'Academic records without a mapped period',
      issuerName: first.issuerName,
      grades: rows.map((row) => ({
        id: row.id,
        classTitle: row.classTitle,
        classHref: recordPath({
          kind: 'class',
          classId: row.classId,
          view: { as: 'learner' },
        }),
        checkpointTitle: row.checkpointTitle,
        grade: gradeLabel(row.result),
        checkpointKind: row.checkpointKind,
        finalized: recordedDate(row.finalizedAt),
        corrected: Boolean(row.supersedesId),
      })),
    };
  });
}

/** How a credential is presented, from how it was earned. */
export function credentialKind(
  item: Pick<Credential, 'kind' | 'source'>,
): 'digital_badge' | 'participation_certificate' | 'completion_certificate' {
  if (item.kind === 'digital_badge') return 'digital_badge';
  return item.source === 'verified_activity_time'
    ? 'participation_certificate'
    : 'completion_certificate';
}
