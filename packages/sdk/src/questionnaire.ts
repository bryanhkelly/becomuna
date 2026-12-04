import type { paths } from './generated/schema.js';

type InvitationForm =
  paths['/api/v1/me/survey-invitations/{invitationId}/form']['get']['responses'][200]['content']['application/json'];
type Question = InvitationForm['questions'][number];
type Definition = Pick<InvitationForm, 'versionId' | 'questions' | 'branches'>;

export type QuestionnaireAnswer = string | number | boolean | string[];

export interface QuestionnaireField {
  id: string;
  prompt: string;
  kind: Question['kind'];
  required: boolean;
  visible: boolean;
  options?: string[];
  min?: number;
  max?: number;
  issue?: 'required' | 'invalid';
}

export interface QuestionnaireProjection {
  versionId: string;
  fields: QuestionnaireField[];
  answers: { questionId: string; value: QuestionnaireAnswer }[];
  complete: boolean;
}

function choices(question: Question): string[] {
  const values: unknown = question.configuration['options'];
  if (
    !Array.isArray(values) ||
    values.length < 2 ||
    values.length > 40 ||
    !values.every(
      (value: unknown): value is string =>
        typeof value === 'string' &&
        value.trim().length > 0 &&
        value.length <= 80,
    ) ||
    new Set(values).size !== values.length
  ) {
    throw new Error('Invalid questionnaire options');
  }
  return [...values];
}

function bound(question: Question, name: 'min' | 'max'): number | undefined {
  const raw = question.configuration[name];
  if (raw === undefined) return undefined;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    throw new Error('Invalid questionnaire range');
  }
  return raw;
}

function validAnswer(
  field: QuestionnaireField,
  value: unknown,
): value is QuestionnaireAnswer {
  switch (field.kind) {
    case 'text':
      return (
        typeof value === 'string' &&
        value.length <= 4000 &&
        (!field.required || value.trim().length > 0)
      );
    case 'number':
    case 'rating':
      return (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        (field.min === undefined || value >= field.min) &&
        (field.max === undefined || value <= field.max)
      );
    case 'boolean':
      return typeof value === 'boolean';
    case 'single_choice':
      return typeof value === 'string' && !!field.options?.includes(value);
    case 'multiple_choice':
      return (
        Array.isArray(value) &&
        value.length > 0 &&
        value.length <= 40 &&
        new Set(value).size === value.length &&
        value.every(
          (item: unknown) =>
            typeof item === 'string' && field.options?.includes(item),
        )
      );
  }
}

/** Presentation and draft validation for the pinned survey invitation contract.
 * Hidden draft values are discarded, never sent as answers. The database
 * remains authoritative for submission, consent and invitation eligibility.
 */
export function projectQuestionnaire(
  definition: Definition,
  draft: Readonly<Record<string, unknown>>,
): QuestionnaireProjection {
  if (
    definition.questions.length < 1 ||
    definition.questions.length > 100 ||
    definition.branches.length > 1000
  ) {
    throw new Error('Invalid questionnaire definition');
  }
  const questions = [...definition.questions].sort(
    (a, b) => a.position - b.position,
  );
  const positions = new Map(questions.map((q) => [q.id, q.position]));
  if (
    positions.size !== questions.length ||
    new Set(positions.values()).size !== questions.length
  ) {
    throw new Error('Invalid questionnaire positions');
  }
  for (const branch of definition.branches) {
    const source = positions.get(branch.sourceId);
    const target = positions.get(branch.targetId);
    if (
      source === undefined ||
      target === undefined ||
      source >= target ||
      branch.predicate.op !== 'equals'
    ) {
      throw new Error('Invalid questionnaire branch');
    }
  }
  const accepted = new Map<string, QuestionnaireAnswer>();
  const fields: QuestionnaireField[] = [];
  for (const question of questions) {
    const rules = definition.branches.filter(
      (branch) => branch.targetId === question.id,
    );
    const visible =
      rules.length === 0 ||
      rules.some((rule) => {
        const source = accepted.get(rule.sourceId);
        const value = rule.predicate.value;
        return Array.isArray(source)
          ? typeof value === 'string' && source.includes(value)
          : source === value;
      });
    const field: QuestionnaireField = {
      id: question.id,
      prompt: question.prompt,
      kind: question.kind,
      required: question.required,
      visible,
    };
    if (
      question.kind === 'single_choice' ||
      question.kind === 'multiple_choice'
    ) {
      field.options = choices(question);
    }
    if (question.kind === 'number' || question.kind === 'rating') {
      const min = bound(question, 'min');
      const max = bound(question, 'max');
      if (min !== undefined) field.min = min;
      if (max !== undefined) field.max = max;
      if (
        (min !== undefined && max !== undefined && min > max) ||
        (question.kind === 'rating' &&
          (min === undefined || max === undefined || min === max))
      ) {
        throw new Error('Invalid questionnaire range');
      }
    }
    if (visible) {
      const hasAnswer = Object.hasOwn(draft, question.id);
      const value = draft[question.id];
      if (!hasAnswer && question.required) field.issue = 'required';
      if (hasAnswer) {
        if (validAnswer(field, value)) {
          accepted.set(question.id, Array.isArray(value) ? [...value] : value);
        } else {
          field.issue = 'invalid';
        }
      }
    }
    fields.push(field);
  }
  const answers = [...accepted].map(([questionId, value]) => ({
    questionId,
    value,
  }));
  return {
    versionId: definition.versionId,
    fields,
    answers,
    complete: answers.length > 0 && !fields.some((field) => field.issue),
  };
}

type SurveySubmissionBody =
  paths['/api/v1/survey-campaigns/{campaignId}/invitations/{invitationId}/responses']['post']['requestBody']['content']['application/json'];

export interface SurveySubmissionIdentity {
  invitationId: string;
  campaignId: string;
  versionId: string;
  id: string;
  receiptKey: string;
  confidentialConsentId?: string | null;
}

export interface PreparedSurveySubmission {
  path: { campaignId: string; invitationId: string };
  body: SurveySubmissionBody;
}

const uuidPattern =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** Build the canonical submission from the pinned invitation, not a stale
 * rendered projection. Retain caller-supplied response and receipt identities
 * for exact retries. The server owns eligibility, consent and redemption.
 */
export function prepareSurveySubmission(
  form: InvitationForm,
  identity: Readonly<SurveySubmissionIdentity>,
  draft: Readonly<Record<string, unknown>>,
): PreparedSurveySubmission {
  if (
    form.invitationId !== identity.invitationId ||
    form.campaignId !== identity.campaignId ||
    form.versionId !== identity.versionId ||
    ![
      identity.invitationId,
      identity.campaignId,
      identity.versionId,
      identity.id,
      identity.receiptKey,
    ].every((id) => uuidPattern.test(id))
  ) {
    throw new Error('Survey invitation changed');
  }
  const consentId = identity.confidentialConsentId;
  if (
    form.mode === 'confidential'
      ? !consentId || !uuidPattern.test(consentId)
      : consentId != null
  ) {
    throw new Error('Survey consent selection invalid');
  }
  const projection = projectQuestionnaire(form, draft);
  if (!projection.complete) {
    throw new Error('Survey answers incomplete or invalid');
  }
  return {
    path: {
      campaignId: identity.campaignId,
      invitationId: identity.invitationId,
    },
    body: {
      id: identity.id,
      receiptKey: identity.receiptKey,
      answers: projection.answers,
      ...(consentId ? { confidentialConsentId: consentId } : {}),
    },
  };
}
