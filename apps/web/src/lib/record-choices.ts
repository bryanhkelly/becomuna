import type { paths } from '@becomuna/sdk';
import { formatDate, formatDateTime } from './format.js';

export const choicesPath =
  '/api/v1/organizations/{organizationId}/record-choices' as const;
export type RecordChoiceKind =
  paths[typeof choicesPath]['get']['parameters']['query']['kind'];
export type RecordChoice =
  paths[typeof choicesPath]['get']['responses'][200]['content']['application/json']['items'][number];

/** What a person calls each kind of record. */
export const choiceNouns: Record<RecordChoiceKind, string> = {
  admission_offer: 'learner',
  assessment_administration: 'assessment',
  assessment_result: 'learner',
  assessment_version: 'assessment',
  brand_version: 'brand',
  class_calendar: 'calendar',
  class_grade: 'class',
  class_placement: 'learner',
  class_room: 'room',
  class_session: 'session',
  cohort: 'cohort',
  competency_version: 'competency',
  course_version: 'course',
  coverage_attestation: 'metric',
  coverage_proposal: 'metric',
  curriculum_file: 'file name',
  direct_license: 'curriculum',
  distribution_grant: 'file name',
  document_version: 'document',
  funding_allocation: 'organization',
  funding_application: 'organization',
  funding_claim: 'organization',
  funding_opportunity: 'title',
  graduation_decision: 'student',
  graduation_requirement: 'program',
  item_bank: 'item bank',
  item_version: 'question',
  metric_observation: 'metric',
  network: 'network',
  official_grade: 'student',
  participation_policy: 'policy',
  prior_class_enrollment: 'learner',
  program_enrollment: 'learner',
  recruitment_list: 'list',
  registered_file: 'file type',
  repeat_authorization: 'learner',
  seat_hold: 'learner',
  sender: 'address',
  survey_campaign: 'survey',
  survey_question: 'question',
  survey_version: 'survey',
  tag_assignment: 'tag or record',
};

/** The date that tells two records of the same name apart. */
const dates: Partial<Record<RecordChoiceKind, string>> = {
  seat_hold: 'held until',
  repeat_authorization: 'until',
  distribution_grant: 'until',
};

const readable = (code: string) => code.replaceAll('_', ' ');

/** The second line of a choice: what it belongs to, its state and its date. */
export function choiceDescription(
  record: Pick<RecordChoice, 'detail' | 'state' | 'occursAt'>,
  kind?: RecordChoiceKind,
  timeZone?: string,
): string {
  const word = kind && dates[kind];
  return [
    record.detail,
    record.state && readable(record.state),
    record.occursAt &&
      (kind === 'class_session'
        ? formatDateTime(record.occursAt, timeZone ? { timeZone } : {})
        : word
          ? `${word} ${formatDate(record.occursAt)}`
          : formatDate(record.occursAt)),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** What an empty list means, so a failed read never looks like no records. */
export function choiceMessage(
  kind: RecordChoiceKind,
  state: {
    loading: boolean;
    failed: boolean;
    searched: boolean;
    more: boolean;
  },
): string {
  if (state.loading) return 'Loading...';
  if (state.failed) return 'This list could not be loaded.';
  if (state.more) return 'Not every record is shown. Type more of the name.';
  return state.searched
    ? `No match. Search by ${choiceNouns[kind]}.`
    : 'Nothing to choose yet.';
}
