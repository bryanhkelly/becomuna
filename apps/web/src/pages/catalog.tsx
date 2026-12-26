import { Button } from '@becomuna/brentwood';
import { OfferingCatalogPage } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { useAdministrationForm } from '../lib/administration-form.js';
import { withReceipt } from '../lib/command-receipt.js';
import { queryView } from '../lib/page-state.js';
import { apiHeaders, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

export function CatalogPage() {
  const { scopeKey } = useSession();
  return <CatalogWorkspace key={scopeKey} />;
}

function CatalogWorkspace() {
  const { context, configured, client: api } = useApiContext();
  const { scopeKey, session } = useSession();
  const [programCursor, setProgramCursor] = useState<string>();
  const [offeringCursor, setOfferingCursor] = useState<string>();
  const [published, setPublished] = useState<unknown>();
  const programs = useSdkQuery(
    `${scopeKey}:catalog:programs:${programCursor || 'first'}`,
    async (signal) =>
      unwrap(
        await api.GET('/api/v1/programs', {
          params: {
            query: {
              limit: 50,
              ...(programCursor ? { cursor: programCursor } : {}),
            },
          },
          headers: apiHeaders(context),
          signal,
        }),
      ),
  );
  const offerings = useSdkQuery(
    `${scopeKey}:catalog:offerings:${offeringCursor || 'first'}`,
    async (signal) =>
      unwrap(
        await api.GET('/api/v1/offerings', {
          params: {
            query: {
              limit: 50,
              ...(offeringCursor ? { cursor: offeringCursor } : {}),
            },
          },
          headers: apiHeaders(context),
          signal,
        }),
      ),
  );
  const programsById = new Map(
    (programs.data?.items ?? []).map((row) => [row.id, row]),
  );
  const organizationNames = new Map(
    (session?.organizations ?? []).map((organization) => [
      organization.organizationId,
      organization.name,
    ]),
  );
  function refresh() {
    void programs.refetch();
    void offerings.refetch();
  }

  const publication = useAdministrationForm({
    initial: {
      operationId: context.operationId,
      programTitle: '',
      offeringTitle: '',
      description: '',
      revision: '1',
      creditEligible: false,
    },
    draftKey: context.operationId,
    validate: () => ({}),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await api.POST('/api/v1/offerings/publications', {
          headers: apiHeaders(context),
          body: {
            operationId: draft.operationId,
            programTitle: draft.programTitle,
            offeringTitle: draft.offeringTitle,
            description: draft.description,
            revision: Number(draft.revision),
            creditEligible: draft.creditEligible,
            idempotencyKey,
          },
        }),
      ),
    onAccepted: (result) => {
      setPublished(result);
      setProgramCursor(undefined);
      setOfferingCursor(undefined);
      refresh();
    },
  });

  return (
    <OfferingCatalogPage
      frameId="main-content"
      connected={configured}
      actions={
        <Button type="button" variant="secondary" onClick={refresh}>
          Refresh
        </Button>
      }
      programs={{
        state: queryView(programs, 'Loading programs.'),
        rows: (programs.data?.items ?? []).map((row) => ({
          id: row.id,
          title: row.title,
          status: row.status,
          publisher:
            organizationNames.get(row.publisherId) ?? 'Publishing organization',
          publisherHref: organizationRecordLink(row.publisherId).href,
        })),
        onRetry: () => void programs.refetch(),
        hasNext: Boolean(programs.data?.nextCursor),
        hasPrevious: Boolean(programCursor),
        onFirst: () => setProgramCursor(undefined),
        onNext: () => setProgramCursor(programs.data?.nextCursor || undefined),
      }}
      offerings={{
        state: queryView(offerings, 'Loading offerings.'),
        rows: (offerings.data?.items ?? []).map((row) => {
          const program = programsById.get(row.programId);
          const publisherId = program?.publisherId;
          return {
            id: row.offeringVersionId,
            title: row.title,
            revision: `r${row.revision}`,
            versionState: row.versionState,
            participation: row.creditEligible ? 'Credit eligible' : 'Noncredit',
            program: program?.title ?? 'Program not on this page',
            deployHref: `/deployments?offering=${encodeURIComponent(row.offeringVersionId)}`,
            ...(publisherId
              ? {
                  pricesHref: `/catalog/organizations/${encodeURIComponent(publisherId)}/offering-versions/${encodeURIComponent(row.offeringVersionId)}/prices`,
                }
              : { pricesUnavailable: 'Publisher not loaded' }),
          };
        }),
        onRetry: () => void offerings.refetch(),
        hasNext: Boolean(offerings.data?.nextCursor),
        hasPrevious: Boolean(offeringCursor),
        onFirst: () => setOfferingCursor(undefined),
        onNext: () =>
          setOfferingCursor(offerings.data?.nextCursor || undefined),
      }}
      publication={{
        draft: publication.draft,
        onDraftChange: publication.onDraftChange,
        command: withReceipt(publication.command, published),
        onPublish: publication.onSubmit,
      }}
    />
  );
}
