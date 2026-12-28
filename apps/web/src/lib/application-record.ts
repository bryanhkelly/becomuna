import type { paths } from '@becomuna/sdk';

type DetailsPath = '/api/v1/applications/{applicationId}/details';
type DocumentsPath = '/api/v1/applications/{applicationId}/documents';

export type ApplicationDetails =
  paths[DetailsPath]['get']['responses'][200]['content']['application/json'];
export type ApplicationDetailsBody =
  paths[DetailsPath]['put']['requestBody']['content']['application/json'];
export type ApplicationDocument =
  paths[DocumentsPath]['get']['responses'][200]['content']['application/json']['items'][number];
export type ApplicationDocumentKind = ApplicationDocument['kind'];

export const documentKindLabels: Record<ApplicationDocumentKind, string> = {
  proof_of_age: 'Proof of age',
  proof_of_address: 'Proof of address',
  guardianship: 'Guardianship or custody papers',
  prior_records: 'Records from an earlier school',
  other: 'Other',
};

export const documentReviewLabels: Record<
  ApplicationDocument['reviewState'],
  string
> = {
  pending: 'Waiting for review',
  accepted: 'Accepted',
  rejected: 'Not accepted',
};

export const documentTypes = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;
type DocumentType = (typeof documentTypes)[number];

export function documentType(value: string): DocumentType | undefined {
  return documentTypes.find((type) => type === value);
}

export function documentKind(
  value: string,
): ApplicationDocumentKind | undefined {
  return Object.hasOwn(documentKindLabels, value)
    ? (value as ApplicationDocumentKind)
    : undefined;
}

export function applicationFileError(file: unknown): string | undefined {
  if (!(file instanceof File)) return 'Choose a file.';
  return !documentType(file.type) || file.size < 1 || file.size > 26_214_400
    ? 'Choose a PDF, PNG, JPEG or WebP up to 25 MB.'
    : undefined;
}

/** Every answer, its label and longest length, in the order they are asked.
 * The school needs the required ones before the application is signed. */
export const applicationAnswers = [
  { name: 'yearLevel', label: 'Grade or level applied for', max: 80 },
  { name: 'previousSchool', label: 'Current or last school', max: 200 },
  {
    name: 'homeAddress',
    label: 'Home address',
    max: 500,
    needed: true,
    long: true,
  },
  { name: 'contactPhone', label: 'Phone number', max: 40, needed: true },
  {
    name: 'emergencyName',
    label: 'Emergency contact',
    max: 160,
    needed: true,
  },
  {
    name: 'emergencyPhone',
    label: 'Emergency contact’s phone',
    max: 40,
    needed: true,
  },
  {
    name: 'message',
    label: 'Anything else the school should know',
    max: 4000,
    long: true,
  },
] as const;

/** Why an answer cannot be saved. Signing needs every required answer. */
export function answerError(
  answer: { max: number; needed?: boolean },
  value: string,
  signing: boolean,
): string | undefined {
  const text = value.trim();
  if (text.length > answer.max) return `Use ${answer.max} characters or fewer.`;
  return signing && answer.needed && !text
    ? 'Fill this in before you sign.'
    : undefined;
}
