import { momentOfInput } from './calendar-time.js';
import type { ReportBody } from './safeguarding-submission.js';

export const safeAnswers = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'unsure', label: 'I’m not sure' },
] as const;

export const aboutAnswers: readonly {
  value: ReportBody['category'];
  label: string;
}[] = [
  { value: 'bullying', label: 'Someone is being mean or bullying' },
  { value: 'harassment', label: 'Someone is treated badly for who they are' },
  { value: 'violence', label: 'Someone was hurt or threatened' },
  { value: 'abuse_neglect', label: 'Someone is not being looked after safely' },
  {
    value: 'welfare',
    label: 'Someone feels very sad or wants to hurt themselves',
  },
  { value: 'medical_danger', label: 'Someone is sick or injured' },
  { value: 'other', label: 'Something else, or I’m not sure' },
];

/** The record keeps only how the reporter knows; the words are kept too. */
export const knowAnswers: readonly {
  value: string;
  label: string;
  source: ReportBody['source'];
}[] = [
  { value: 'me', label: 'It happened to me', source: 'observed' },
  { value: 'saw', label: 'I saw or heard it', source: 'observed' },
  { value: 'told', label: 'Someone told me', source: 'disclosed' },
];

export interface LearnerAnswers {
  what: string;
  safe: string;
  about: string;
  know: string;
  /** Local date and time, or empty. */
  when: string;
  told: string;
}

export const whatLimit = 11_000;
export const toldLimit = 4_000;

/** Why the answers cannot be sent yet, in words for the learner. */
export function learnerAnswersProblem(
  answers: LearnerAnswers,
  now: number,
): string | undefined {
  if (!answers.what.trim()) return 'Tell us what happened.';
  if (!safeAnswers.some((item) => item.value === answers.safe))
    return 'Tell us if you are safe right now.';
  if (answers.when) {
    const time = momentOfInput(answers.when);
    if (!time || time.getTime() > now + 300_000)
      return 'Pick a time that has already happened, or leave it empty.';
  }
  return undefined;
}

/**
 * A learner's answers as the safeguarding record stores them. The record
 * requires facts the learner may leave out, so each one they skipped says so
 * instead of being guessed.
 */
export function learnerReport(answers: LearnerAnswers, now: number) {
  const label = (
    choices: readonly { value: string; label: string }[],
    value: string,
  ) => choices.find((item) => item.value === value)?.label ?? 'Not answered';
  const know = knowAnswers.find((item) => item.value === answers.know);
  const observation = [
    `Are you safe right now? ${label(safeAnswers, answers.safe)}`,
    `What happened? ${answers.what.trim()}`,
    `How do you know about it? ${label(knowAnswers, answers.know)}`,
    ...(answers.when
      ? []
      : [
          'When did it happen? Not answered. The time on this report is when it was sent.',
        ]),
  ].join('\n\n');
  return {
    observedAt: (momentOfInput(answers.when) ?? new Date(now)).toISOString(),
    category:
      aboutAnswers.find((item) => item.value === answers.about)?.value ??
      ('other' as const),
    source: know?.source ?? ('unknown' as const),
    observation,
    actionTaken: answers.told.trim() || 'Not answered by the learner.',
  };
}
