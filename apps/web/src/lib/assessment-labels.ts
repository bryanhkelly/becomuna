import type { QuestionResponseKind } from '@becomuna/brentwood';

/** Response kind labels for assessment item authoring (Brentwood reference wording). */
export const responseKindLabels: Readonly<
  Record<QuestionResponseKind, string>
> = {
  'short-text': 'Short text',
  'long-text': 'Long text',
  'rich-text': 'Rich text',
  'single-choice': 'Single choice',
  'multiple-choice': 'Multiple choice',
  'true-false': 'True or false',
  numeric: 'Numeric',
  rating: 'Rating scale',
  likert: 'Likert scale',
  date: 'Date',
  time: 'Time',
  'date-time': 'Date and time',
  file: 'File upload',
  'media-response': 'Media response',
  'image-choice': 'Image-based choice',
  matrix: 'Matrix',
  ranking: 'Ranking',
  matching: 'Matching',
  ordering: 'Ordering',
  'fill-blank': 'Fill in the blank',
  composite: 'Composite',
};

export const purposeLabels = {
  formative: 'Formative',
  assessed: 'Assessed',
} as const;

export const reviewDecisionLabels = {
  accepted: 'Accept result',
  returned: 'Return for scoring',
  rejected: 'Reject result',
} as const;
