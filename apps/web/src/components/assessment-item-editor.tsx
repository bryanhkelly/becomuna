import {
  Field,
  Input,
  Notice,
  Questionnaire,
  QuestionnaireAuthoring,
  Stack,
  StatusBadge,
  Typography,
  type QuestionDefinition,
  type QuestionResponseValue,
  type QuestionnaireSection,
} from '@becomuna/brentwood';
import { useState } from 'react';
import {
  pointsError,
  questionPoints,
  type ReadinessIssue,
} from '../lib/assessment-authoring.js';
import { useSession } from '../lib/session.js';
import { RecordChoiceSelector } from './record-choice.js';
import { responseKindLabels } from '../lib/assessment-labels.js';

export const newItem: QuestionDefinition = {
  id: 'assessment-item-1',
  title: '',
  required: true,
  points: 1,
  provenance: { origin: 'manual', reviewStatus: 'Draft' },
  response: { kind: 'long-text', maxLength: 12000, rows: 8 },
};

/**
 * Brentwood questionnaire authoring for assessment items. Drafts stay in the
 * caller; sections, selection and preview are local presentation state.
 */
export function AssessmentItemEditor({
  questions,
  onQuestionsChange,
  bankId,
  onBankIdChange,
  issues,
}: {
  questions: readonly QuestionDefinition[];
  onQuestionsChange: (questions: readonly QuestionDefinition[]) => void;
  bankId: string;
  onBankIdChange: (bankId: string) => void;
  /** Readiness issues to show once the author has tried to save. */
  issues: readonly ReadinessIssue[];
}) {
  const { session } = useSession();
  const [sections, setSections] = useState<readonly QuestionnaireSection[]>([
    { id: 'items', title: 'Items', questionIds: questions.map((q) => q.id) },
  ]);
  const [selected, setSelected] = useState(questions[0]?.id ?? '');
  const [next, setNext] = useState(questions.length + 1);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [preview, setPreview] = useState<Record<string, QuestionResponseValue>>(
    {},
  );
  const [previewReview, setPreviewReview] = useState(false);
  const [previewSubmitted, setPreviewSubmitted] = useState(false);
  const current = questions.find((question) => question.id === selected);
  return (
    <QuestionnaireAuthoring
      title="Assessment items"
      experience="assessment"
      status={<StatusBadge tone="neutral">Draft items</StatusBadge>}
      questions={questions}
      sections={sections}
      selectedQuestionId={selected}
      onSelectedQuestionChange={setSelected}
      onQuestionsChange={onQuestionsChange}
      onSectionsChange={setSections}
      onAddQuestion={() => {
        const id = `assessment-item-${next}`;
        setNext((value) => value + 1);
        onQuestionsChange([...questions, { ...newItem, id }]);
        setSections((list) =>
          list.map((section, index) =>
            index === 0
              ? { ...section, questionIds: [...section.questionIds, id] }
              : section,
          ),
        );
        setSelected(id);
      }}
      onPreview={() => setPreviewOpen((open) => !open)}
      previewOpen={previewOpen}
      preview={
        <Questionnaire
          title="Assessment preview"
          experience="assessment"
          delivery="single-page"
          questions={questions}
          sections={sections}
          responses={preview}
          onResponseChange={(id, value) =>
            setPreview((list) => ({ ...list, [id]: value }))
          }
          review={previewReview}
          onReviewChange={setPreviewReview}
          submitted={previewSubmitted}
          onSubmit={() => setPreviewSubmitted(true)}
          completion={
            <Notice tone="success">
              Preview submitted. No assessment response was recorded.
            </Notice>
          }
        />
      }
      responseKindLabels={responseKindLabels}
      identityAndInstructions={
        <Field
          label="Item bank"
          description="The bank's organization owns every item."
        >
          <RecordChoiceSelector
            id=""
            value={bankId}
            onChange={onBankIdChange}
            disabled={false}
            organizationId={session?.workspace.organizationId ?? ''}
            kind="item_bank"
          />
        </Field>
      }
      assessmentConfiguration={
        current ? (
          <Field
            label="Maximum points for this item"
            {...(pointsError(questionPoints(current))
              ? { error: pointsError(questionPoints(current))! }
              : {})}
          >
            <Input
              inputMode="decimal"
              value={current.points == null ? '' : String(current.points)}
              onChange={(event) => {
                const points = Number(event.target.value);
                onQuestionsChange(
                  questions.map((question) =>
                    question.id === current.id
                      ? {
                          ...question,
                          points: Number.isFinite(points) ? points : 0,
                        }
                      : question,
                  ),
                );
              }}
            />
          </Field>
        ) : undefined
      }
      publicationReadiness={
        issues.length ? (
          <Notice tone="attention">
            <Stack gap="compact">
              {issues.map((issue) => (
                <Typography as="p" key={issue.label + issue.message}>
                  {issue.message}
                </Typography>
              ))}
            </Stack>
          </Notice>
        ) : (
          <Notice>
            Publication remains a separate lifecycle command after authoring
            validation.
          </Notice>
        )
      }
    />
  );
}
