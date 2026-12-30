import type { paths } from '@becomuna/sdk';
import { unwrap } from './api.js';
import type {
  ApplicationDetails,
  ApplicationDocument,
} from './application-record.js';
import { defineSdkResource } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

const detailsPath = '/api/v1/applications/{applicationId}/details' as const;
const documentsPath = '/api/v1/applications/{applicationId}/documents' as const;

const details = defineSdkResource<[string], ApplicationDetails>(
  'application-details',
);
const documents = defineSdkResource<[string], readonly ApplicationDocument[]>(
  'application-documents',
);

type Questions =
  paths['/api/v1/applications/{applicationId}/questions']['get']['responses'][200]['content']['application/json']['items'];
const questions = defineSdkResource<[string], Questions>(
  'application-questions',
);
type References =
  paths['/api/v1/applications/{applicationId}/references']['get']['responses'][200]['content']['application/json'];
const references = defineSdkResource<[string], References>(
  'application-references',
);

/** What this program asks beyond the shared details, with the answers. */
export function useApplicationQuestions(applicationId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return questions.use(
    scopeKey,
    [applicationId],
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/applications/{applicationId}/questions', {
          headers,
          signal,
          params: { path: { applicationId } },
        }),
      ).items,
  );
}

export function useApplicationReferences(applicationId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return references.use(scopeKey, [applicationId], async (signal) =>
    unwrap(
      await client.GET('/api/v1/applications/{applicationId}/references', {
        headers,
        signal,
        params: { path: { applicationId } },
      }),
    ),
  );
}

type Checklist =
  paths['/api/v1/applications/{applicationId}/checklist']['get']['responses'][200]['content']['application/json'];
const checklist = defineSdkResource<[string], Checklist>(
  'application-checklist',
);

/** What is left to do, and the grades an applicant can choose. */
export function useApplicationChecklist(applicationId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return checklist.use(scopeKey, [applicationId], async (signal) =>
    unwrap(
      await client.GET('/api/v1/applications/{applicationId}/checklist', {
        headers,
        signal,
        params: { path: { applicationId } },
      }),
    ),
  );
}

export function useApplicationDetails(applicationId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return details.use(scopeKey, [applicationId], async (signal) =>
    unwrap(
      await client.GET(detailsPath, {
        headers,
        signal,
        params: { path: { applicationId } },
      }),
    ),
  );
}

export function useApplicationDocuments(applicationId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return documents.use(
    scopeKey,
    [applicationId],
    async (signal) =>
      unwrap(
        await client.GET(documentsPath, {
          headers,
          signal,
          params: { path: { applicationId } },
        }),
      ).items,
  );
}
