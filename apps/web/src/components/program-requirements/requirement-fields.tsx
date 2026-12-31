import {
  requirementDraftErrors,
  type RequirementDraft,
} from '../../lib/learning-requirements.js';
import type { OperationField } from '../../lib/operation-draft.js';
import { formText } from '../operation-form.js';
import { RecordChoiceSelector } from '../record-choice.js';

type Name = keyof RequirementDraft;

export function requirementDraftOf(
  values: Readonly<Record<string, unknown>>,
): RequirementDraft {
  return {
    title: formText(values['title']),
    description: formText(values['description']),
    evidence: values['evidence'] === 'competency' ? 'competency' : 'course',
    versionId: formText(values['versionId']),
    refreshAfterDays: formText(values['refreshAfterDays']),
  };
}

const check =
  (name: Name) => (_: unknown, values: Readonly<Record<string, unknown>>) =>
    requirementDraftErrors(requirementDraftOf(values))[name];

/** What a requirement asks for, and what meets it. */
export const requirementFields = (
  organizationId: string,
): readonly OperationField<Name>[] => [
  {
    name: 'title',
    label: 'Requirement name',
    required: true,
    validate: check('title'),
  },
  {
    name: 'evidence',
    label: 'Met by',
    type: 'select',
    required: true,
    initialValue: 'course',
    options: [
      { value: 'course', label: 'Completing a course version' },
      { value: 'competency', label: 'Demonstrating a competency version' },
    ],
  },
  {
    name: 'versionId',
    label: 'Course or competency',
    description:
      'The published version a class outcome must record for this requirement to be met.',
    required: true,
    resetOn: ['evidence'],
    validate: check('versionId'),
    renderControl: ({ id, value, onChange, disabled, values }) => {
      const kind =
        formText(values['evidence']) === 'competency'
          ? 'competency_version'
          : 'course_version';
      return (
        <RecordChoiceSelector
          key={kind}
          id={id}
          value={formText(value)}
          onChange={onChange}
          disabled={disabled}
          required
          organizationId={organizationId}
          kind={kind}
        />
      );
    },
  },
  {
    name: 'refreshAfterDays',
    label: 'Renew after (days, optional)',
    type: 'number',
    validate: check('refreshAfterDays'),
  },
  { name: 'description', label: 'Guidance for learners', type: 'textarea' },
];
