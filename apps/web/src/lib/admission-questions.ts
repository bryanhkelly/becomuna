import type { paths } from '@becomuna/sdk';

type RequirementsPath =
  '/api/v1/deployments/{deploymentId}/admission-requirements';
type ReferencesPath = '/api/v1/applications/{applicationId}/references';

export type AdmissionRequirements =
  paths[RequirementsPath]['get']['responses'][200]['content']['application/json'];
export type AdmissionRequirementsBody =
  paths[RequirementsPath]['put']['requestBody']['content']['application/json'];
export type AdmissionQuestion = AdmissionRequirementsBody['questions'][number];
export type ApplicationQuestion =
  paths['/api/v1/applications/{applicationId}/questions']['get']['responses'][200]['content']['application/json']['items'][number];
export type ApplicationReference =
  paths[ReferencesPath]['get']['responses'][200]['content']['application/json']['items'][number];
export type ReferenceRelationship = ApplicationReference['relationship'];
type ReferenceAnswer = NonNullable<
  paths['/api/v1/public/application-references/{token}/response']['put']['requestBody']['content']['application/json']['reference']
>;

export const questionKindLabels: Record<AdmissionQuestion['kind'], string> = {
  short: 'Short answer',
  long: 'Long answer',
  choice: 'One of several choices',
};

export const relationshipLabels: Record<ReferenceRelationship, string> = {
  pastor: 'Pastor',
  church_leader: 'Church leader',
  teacher: 'Teacher',
  employer: 'Employer',
  other: 'Someone else',
};

export const recommendationLabels: Record<
  ReferenceAnswer['recommendation'],
  string
> = {
  strongly: 'Yes, strongly',
  yes: 'Yes',
  with_reservations: 'Yes, with reservations',
  no: 'No',
};

/** The key of a labels record that a form value names. */
export function labelKey<T extends string>(
  labels: Record<T, string>,
  value: string,
): T | undefined {
  return Object.hasOwn(labels, value) ? (value as T) : undefined;
}

export function labelOptions(labels: Record<string, string>) {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}

/** The question a staff form describes, or what is wrong with it. */
export function readQuestion(
  form: { prompt: string; kind: string; options: string; required: boolean },
  others: readonly { prompt: string }[],
): { question: AdmissionQuestion } | { field: string; error: string } {
  const prompt = form.prompt.trim();
  const kind = labelKey(questionKindLabels, form.kind);
  if (!prompt || prompt.length > 500)
    return {
      field: 'prompt',
      error: 'Write a question of 1 to 500 characters.',
    };
  if (others.some((item) => item.prompt.toLowerCase() === prompt.toLowerCase()))
    return { field: 'prompt', error: 'This question is already asked.' };
  if (!kind) return { field: 'kind', error: 'Choose how it is answered.' };
  const options =
    kind === 'choice'
      ? form.options
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
      : [];
  if (kind === 'choice') {
    if (options.length < 2 || options.length > 30)
      return { field: 'options', error: 'List 2 to 30 choices.' };
    if (options.some((option) => option.length > 200))
      return {
        field: 'options',
        error: 'Use 200 characters or fewer for each choice.',
      };
    if (
      new Set(options.map((option) => option.toLowerCase())).size !==
      options.length
    )
      return { field: 'options', error: 'List each choice once.' };
  }
  return { question: { prompt, kind, options, required: form.required } };
}

/** Why an answer to a program's own question cannot be saved. */
export function questionError(
  question: Pick<ApplicationQuestion, 'kind' | 'required'>,
  value: string,
  signing: boolean,
): string | undefined {
  const answer = value.trim();
  const max = question.kind === 'long' ? 4000 : 300;
  if (answer.length > max) return `Use ${max} characters or fewer.`;
  return signing && question.required && !answer
    ? 'Fill this in before you sign.'
    : undefined;
}

export function referenceStatus(
  item: Pick<ApplicationReference, 'state' | 'open' | 'emailState'>,
): { label: string; tone: 'success' | 'attention' | 'danger' | 'neutral' } {
  if (item.state === 'received') return { label: 'Received', tone: 'success' };
  if (item.state === 'declined')
    return { label: 'Declined', tone: 'attention' };
  if (!item.open) return { label: 'Closed', tone: 'neutral' };
  return item.emailState === 'not_delivered'
    ? { label: 'Email not delivered', tone: 'danger' }
    : item.emailState === 'queued'
      ? { label: 'Email waiting to send', tone: 'neutral' }
      : { label: 'Waiting for a reply', tone: 'neutral' };
}
