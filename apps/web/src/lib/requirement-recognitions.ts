import type { paths } from '@becomuna/sdk';
import { formatDate } from './format.js';
import type { StatusTone } from './person-record.js';

type Read<P extends keyof paths> = paths[P] extends {
  get: { responses: { 200: { content: { 'application/json': infer T } } } };
}
  ? T
  : never;

export type EnrollmentRecognitions =
  Read<'/api/v1/enrollments/{enrollmentId}/recognitions'>;
export type Recognition = EnrollmentRecognitions['items'][number];
export type RecognitionChoice = EnrollmentRecognitions['choices'][number];
export type RecognitionRequest =
  Read<'/api/v1/operations/{operationId}/recognition-requests'>['items'][number];

export const recognitionLabels: Readonly<Record<Recognition['state'], string>> =
  {
    requested: 'Waiting for a decision',
    recognized: 'Recognized',
    declined: 'Not recognized',
    withdrawn: 'Taken back',
    ended: 'No longer counts',
  };

export const recognitionTones: Readonly<
  Record<Recognition['state'], StatusTone>
> = {
  requested: 'attention',
  recognized: 'success',
  declined: 'neutral',
  withdrawn: 'neutral',
  ended: 'neutral',
};

export const recognitionSources: Readonly<
  Record<Recognition['source'], string>
> = {
  elsewhere: 'Done elsewhere',
  class: 'A class completed here',
  recognition: 'Recognized in another program here',
};

/** Where and when it was learned, and when the school was asked. */
export function recognitionDetail(item: Recognition): string {
  return [
    item.where,
    item.finishedOn ? `Finished ${formatDate(item.finishedOn)}` : null,
    item.askedOn ? `Asked ${formatDate(item.askedOn)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** What the school answered, for the learner and staff to read. */
export function recognitionAnswer(item: Recognition): string[] {
  const lines: string[] = [];
  if (item.reason)
    lines.push(
      `${item.decidedBy ? `${item.decidedBy}: ` : 'From the school: '}${item.reason}`,
    );
  if (item.evidenceSeen) lines.push('The school saw the original papers.');
  if (item.endReason) lines.push(`Why it no longer counts: ${item.endReason}`);
  return lines;
}

/** A choice names one class or one earlier recognition. */
export function choiceKey(choice: RecognitionChoice): string {
  return choice.classEnrollmentId
    ? `class:${choice.classEnrollmentId}`
    : `recognition:${choice.recognitionId ?? ''}`;
}

export function choiceLabel(choice: RecognitionChoice): string {
  return [
    choice.title,
    choice.program,
    choice.finishedOn
      ? `${choice.classEnrollmentId ? 'completed' : 'recognized'} ${formatDate(choice.finishedOn)}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
