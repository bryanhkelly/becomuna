import type { paths } from '@becomuna/sdk';

type RequestsPath = '/api/v1/learner-requests';
export type LearnerRequests =
  paths[RequestsPath]['get']['responses'][200]['content']['application/json'];
export type LearnerRequest = LearnerRequests['items'][number];
export type RequestFilter = Partial<
  Record<'classId' | 'operationId' | 'learnerId', string>
>;
export type RecordField =
  paths['/api/v1/learners/{learnerId}/record-correction-requests']['post']['requestBody']['content']['application/json']['recordField'];

export const recordFieldLabels: Record<RecordField, string> = {
  name: 'Name',
  birth_date: 'Birth date',
  contact: 'Phone or email',
  address: 'Address',
  guardian: 'Parent or guardian details',
  other: 'Something else',
};

export function isRecordField(value: string): value is RecordField {
  return Object.hasOwn(recordFieldLabels, value);
}

export const requestStates: Record<
  LearnerRequest['state'],
  { label: string; tone: 'attention' | 'success' | 'neutral' }
> = {
  open: { label: 'Waiting for an answer', tone: 'attention' },
  changed: { label: 'Changed', tone: 'success' },
  unchanged: { label: 'Not changed', tone: 'neutral' },
  withdrawn: { label: 'Taken back', tone: 'neutral' },
};

/** What a request is about, in words. */
export function requestSubject(item: LearnerRequest): string {
  if (item.kind === 'grade_review') return item.itemTitle ?? 'Class grade';
  return item.recordField && isRecordField(item.recordField)
    ? recordFieldLabels[item.recordField]
    : 'Record';
}

/** A message or reply is sent trimmed and has room for 2000 characters. */
export function requestTextError(text: string): string | undefined {
  const length = text.trim().length;
  if (!length) return 'Write a few words.';
  return length > 2000 ? 'Use 2000 characters or fewer.' : undefined;
}
