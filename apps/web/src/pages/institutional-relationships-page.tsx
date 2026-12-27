import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  InstitutionalRelationshipsPage as InstitutionalRelationshipsView,
  type InstitutionalAffiliationRow,
  type InstitutionalRecordReference,
} from '@becomuna/brentwood/pages';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  choiceError,
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { formatDate } from '../lib/format.js';
import { unwrap } from '../lib/api.js';
import { institutionalScopeLink } from '../lib/person-record-links.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';

type Affiliation = {
  id: string;
  typeCode: string;
  state: string;
  sourceKind: string;
  sourceId: string | null;
  targetKind: string;
  targetId: string | null;
  validFrom: string | null;
  validTo: string | null;
  acceptedBy: string | null;
};

const typeOptions = [
  { value: 'member_of', label: 'Member of' },
  { value: 'affiliated_with', label: 'Affiliated with' },
];
const targetKindOptions = [
  { value: 'organization', label: 'Organization' },
  { value: 'network', label: 'Network' },
];

function scopeReference(
  organizationId: string,
  kind: string,
  id: string | null,
): InstitutionalRecordReference {
  const label = `${kind}: ${id || 'unknown'}`;
  const link = id
    ? institutionalScopeLink({ organizationId, scopeKind: kind, scopeId: id })
    : null;
  return link ? { label, href: link.href } : { label };
}

export function InstitutionalRelationshipsPage() {
  const { organizationId = '' } = useParams();
  const { client, scopeKey, session } = useScopedSdk();
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const canManage =
    session?.workspace.capabilities.includes('manage_organization') ?? false;
  const affiliations = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:affiliations`,
    async (signal) => {
      const response = await client.GET(
        '/api/v1/organizations/{organizationId}/affiliations',
        {
          headers,
          signal,
          params: { path: { organizationId }, query: { limit: 25 } },
        },
      );
      return unwrap(response);
    },
  );
  const rows: InstitutionalAffiliationRow[] = (
    (affiliations.data?.items ?? []) as readonly Affiliation[]
  ).map((item) => ({
    id: item.id,
    relationship: item.typeCode,
    state: item.state,
    source: scopeReference(organizationId, item.sourceKind, item.sourceId),
    target: scopeReference(organizationId, item.targetKind, item.targetId),
    effectivePeriod: `${formatDate(item.validFrom, { empty: 'Not accepted' })} to ${formatDate(item.validTo, { empty: 'no end date' })}`,
    acceptedBy: item.acceptedBy || 'Not accepted',
  }));

  const createNetwork = useAdministrationForm({
    initial: { name: '' },
    draftKey: `${organizationId}:create-network`,
    validate: (draft) => formErrors({ name: requiredError(draft.name) }),
    submit: async (draft) => {
      const response = await client.POST(
        '/api/v1/organizations/{organizationId}/networks',
        {
          headers,
          params: { path: { organizationId } },
          body: { id: crypto.randomUUID(), name: draft.name },
        },
      );
      return unwrap(response);
    },
  });
  const propose = useAdministrationForm({
    initial: {
      sourceOrganizationId: organizationId,
      typeCode: '',
      targetKind: '',
      targetId: '',
    },
    draftKey: `${organizationId}:propose-affiliation`,
    validate: (draft) =>
      formErrors({
        sourceOrganizationId: requiredError(draft.sourceOrganizationId),
        typeCode: choiceError(draft.typeCode, typeOptions, true),
        targetKind: choiceError(draft.targetKind, targetKindOptions, true),
        targetId: requiredError(draft.targetId),
      }),
    submit: async (draft) => {
      const response = await client.POST('/api/v1/affiliations', {
        headers,
        body: {
          id: crypto.randomUUID(),
          typeCode: draft.typeCode as 'member_of' | 'affiliated_with',
          sourceOrganizationId: draft.sourceOrganizationId,
          targetKind: draft.targetKind as 'organization' | 'network',
          targetId: draft.targetId,
        },
      });
      const result = unwrap(response);
      await affiliations.refetch();
      return result;
    },
  });
  const accept = useAdministrationForm({
    initial: { relationshipId: '' },
    draftKey: `${organizationId}:accept-affiliation`,
    validate: (draft) =>
      formErrors({ relationshipId: requiredError(draft.relationshipId) }),
    submit: async (draft) => {
      const response = await client.POST(
        '/api/v1/affiliations/{relationshipId}/acceptance',
        {
          headers,
          params: { path: { relationshipId: draft.relationshipId } },
        },
      );
      const result = unwrap(response);
      await affiliations.refetch();
      return result;
    },
  });
  const revoke = useAdministrationForm({
    initial: { relationshipId: '' },
    draftKey: `${organizationId}:revoke-affiliation`,
    validate: (draft) =>
      formErrors({ relationshipId: requiredError(draft.relationshipId) }),
    submit: async (draft) => {
      const response = await client.POST(
        '/api/v1/affiliations/{relationshipId}/revocation',
        {
          headers,
          params: { path: { relationshipId: draft.relationshipId } },
        },
      );
      const result = unwrap(response);
      await affiliations.refetch();
      return result;
    },
  });

  return (
    <InstitutionalRelationshipsView
      frameId="main-content"
      title="Networks and affiliations"
      description="Propose, accept and end relationships with other organizations."
      breadcrumbs={
        <>
          <Link to="/organizations">Organizations</Link>
          <span aria-hidden="true"> / </span>
          <Link
            to={recordPath({
              kind: 'organization',
              organizationId: organizationId,
            })}
          >
            Organization
          </Link>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">Networks and affiliations</span>
        </>
      }
      notice="A proposal is not accepted membership. Network membership, affiliation, and tags do not grant access to unrelated institutional data. The current API exposes create-network but not a network directory operation."
      affiliations={{
        state: queryView(affiliations, 'Loading affiliations.'),
        rows,
        onRetry: () => void affiliations.refetch(),
      }}
      {...(canManage
        ? {
            commands: {
              createNetwork,
              propose: { ...propose, typeOptions, targetKindOptions },
              accept,
              revoke,
            },
          }
        : {})}
    />
  );
}
