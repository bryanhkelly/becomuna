import {
  ActionDialog,
  Button,
  DirectoryTable,
  EmptyState,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { organizationLabel } from '../lib/curriculum-distribution-input.js';
import { useOrganizationNames } from '../lib/curriculum-distribution-queries.js';
import { formatDate } from '../lib/format.js';
import { organizationPeopleHref } from '../lib/my-people-presentation.js';
import { useAffiliations } from '../lib/organization-queries.js';
import {
  partnerKinds,
  partnerOf,
  partnerStage,
  referenceError,
  type OrganizationAccess,
} from '../lib/organization-sections.js';
import { queryView } from '../lib/page-state.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { DrawerAction } from './drawer-action.js';
import { MutationNotice } from './mutation-notice.js';
import { formText, OperationForm } from './operation-form.js';

type Affiliation = NonNullable<
  ReturnType<typeof useAffiliations>['data']
>['items'][number];
type Decision = 'accept' | 'end';

const decisionCopy = {
  accept: {
    title: 'Accept relationship',
    description:
      'Both organizations then show as partners. It does not give either one access to the other’s records.',
    accepted: 'Relationship accepted.',
  },
  end: {
    title: 'End relationship',
    description:
      'The relationship ends today and stays in the history. Partnering again needs a new proposal.',
    accepted: 'Relationship ended.',
  },
} as const;

/** The organization's people, its partners and networks, and the
 * professional services it asks for. */
export function OrganizationPartners({
  organizationId,
  access,
}: {
  organizationId: string;
  access: OrganizationAccess;
}) {
  const { client } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const affiliations = useAffiliations(organizationId);
  const names = useOrganizationNames(organizationId);
  const decision = useSdkMutation<unknown>();
  const [pending, setPending] = useState<{
    kind: Decision;
    item: Affiliation;
  } | null>(null);
  const [last, setLast] = useState<Decision>('accept');
  // Networks created here; no read lists an organization's networks yet.
  const [networks, setNetworks] = useState<{ id: string; name: string }[]>([]);

  const partnerName = (item: Affiliation) => {
    const partner = partnerOf(item, organizationId);
    if (!partner.id) return 'Unknown partner';
    return partner.kind === 'network'
      ? (networks.find((network) => network.id === partner.id)?.name ??
          `Network ${partner.id.slice(0, 8)}`)
      : organizationLabel(partner.id, names);
  };

  function confirm() {
    if (!pending) return;
    const { kind, item } = pending;
    const params = { path: { relationshipId: item.id } };
    setLast(kind);
    void decision.execute(
      async () =>
        kind === 'accept'
          ? unwrap(
              await client.POST(
                '/api/v1/affiliations/{relationshipId}/acceptance',
                { headers, params },
              ),
            )
          : unwrap(
              await client.POST(
                '/api/v1/affiliations/{relationshipId}/revocation',
                { headers, params },
              ),
            ),
      {
        intent: `${kind}:${item.id}`,
        refresh: [affiliations.refetch],
        onAccepted: () => setPending(null),
      },
    );
  }

  const columns: DirectoryColumn<Affiliation>[] = [
    {
      id: 'partner',
      title: 'Partner',
      render: (item) => {
        const partner = partnerOf(item, organizationId);
        return partner.kind === 'organization' &&
          partner.id &&
          names.has(partner.id) ? (
          <Link to={organizationRecordLink(partner.id).href}>
            {partnerName(item)}
          </Link>
        ) : (
          partnerName(item)
        );
      },
    },
    {
      id: 'relationship',
      title: 'Relationship',
      render: (item) =>
        item.typeCode === 'member_of' ? 'Network member' : 'Partner',
    },
    {
      id: 'since',
      title: 'Since',
      render: (item) => formatDate(item.validFrom),
    },
    {
      id: 'status',
      title: 'Status',
      render: (item) => {
        const stage = partnerStage(item, organizationId);
        return <StatusBadge tone={stage.tone}>{stage.label}</StatusBadge>;
      },
    },
  ];
  const copy = decisionCopy[pending?.kind ?? 'accept'];
  const choices = [
    ...[...names]
      .filter(([id]) => id !== organizationId)
      .map(([value, label]) => ({ value, label })),
  ];

  return (
    <Stack>
      <Panel title="People and services">
        <RecordList label="People and services">
          <RecordRow
            title="People"
            detail="Staff, learners and invitations."
            actions={
              <Button asChild variant="outline">
                <Link to={organizationPeopleHref(organizationId)}>
                  Open people
                </Link>
              </Button>
            }
          />
          {access.services ? (
            <RecordRow
              title="Professional services"
              detail="Ask for a specialist to support a learner."
              actions={
                <Button asChild variant="outline">
                  <Link
                    to={`/organizations/${organizationId}/professional-services`}
                  >
                    Request a service
                  </Link>
                </Button>
              }
            />
          ) : null}
        </RecordList>
      </Panel>
      <Panel
        title="Partners and networks"
        description="Organizations and networks this organization works with. A relationship does not share anyone’s records."
        {...(access.manage
          ? {
              actions: (
                <>
                  <DrawerAction
                    label="Propose a relationship"
                    title="Propose a relationship"
                    description="The other organization accepts it before it starts."
                  >
                    <OperationForm
                      compact
                      submitLabel="Send proposal"
                      successLabel="Proposal sent."
                      renderResult={() => null}
                      refresh={[affiliations.refetch]}
                      fields={[
                        {
                          name: 'typeCode',
                          label: 'What to propose',
                          type: 'select',
                          required: true,
                          initialValue: 'affiliated_with',
                          options: partnerKinds.map(({ value, label }) => ({
                            value,
                            label,
                          })),
                        },
                        ...(choices.length
                          ? [
                              {
                                name: 'organization',
                                label: 'Organization',
                                type: 'select' as const,
                                options: choices,
                                description:
                                  'Organizations you already work with.',
                              },
                            ]
                          : []),
                        ...(networks.length
                          ? [
                              {
                                name: 'network',
                                label: 'Network',
                                type: 'select' as const,
                                options: networks.map((network) => ({
                                  value: network.id,
                                  label: network.name,
                                })),
                              },
                            ]
                          : []),
                        {
                          name: 'reference',
                          label: 'Reference from the partner',
                          description:
                            'Only for one that is not listed. They find it on their organization’s Overview.',
                          validate: referenceError,
                        },
                      ]}
                      onSubmit={async (values) => {
                        const kind = partnerKinds.find(
                          (item) => item.value === formText(values['typeCode']),
                        );
                        if (!kind) throw new Error('Choose what to propose.');
                        const targetId =
                          formText(values['reference']).trim() ||
                          formText(
                            values[
                              kind.targetKind === 'network'
                                ? 'network'
                                : 'organization'
                            ],
                          );
                        if (!targetId)
                          throw new Error(
                            `Choose the ${kind.targetKind}, or enter its reference.`,
                          );
                        return unwrap(
                          await client.POST('/api/v1/affiliations', {
                            headers,
                            body: {
                              id: values.idempotencyKey,
                              typeCode: kind.value,
                              sourceOrganizationId: organizationId,
                              targetKind: kind.targetKind,
                              targetId,
                            },
                          }),
                        );
                      }}
                    />
                  </DrawerAction>
                  <DrawerAction
                    label="Create a network"
                    title="Create a network"
                    description="A named group that other organizations can ask to join."
                  >
                    <OperationForm
                      compact
                      submitLabel="Create network"
                      successLabel="Network created. Give its reference to organizations that should join; it is not listed again after you leave this page."
                      fields={[
                        { name: 'name', label: 'Network name', required: true },
                      ]}
                      onSubmit={async (values) =>
                        unwrap(
                          await client.POST(
                            '/api/v1/organizations/{organizationId}/networks',
                            {
                              headers,
                              params: { path: { organizationId } },
                              body: {
                                id: values.idempotencyKey,
                                name: formText(values['name']).trim(),
                              },
                            },
                          ),
                        )
                      }
                      renderResult={(network) => (
                        <NetworkReference id={network.id} />
                      )}
                      onSuccess={(network) =>
                        setNetworks((current) => [...current, network])
                      }
                    />
                  </DrawerAction>
                </>
              ),
            }
          : {})}
      >
        <MutationNotice
          error={decision.error}
          refreshError={decision.refreshError}
          accepted={decision.accepted ? decisionCopy[last].accepted : undefined}
        />
        <DirectoryTable
          label="Partners and networks"
          caption="Proposed, accepted and ended relationships"
          rows={affiliations.data?.items ?? []}
          rowKey={(item) => item.id}
          rowLabel={partnerName}
          columns={columns}
          state={queryView(affiliations, 'Loading partners.')}
          onRetry={() => void affiliations.refetch()}
          empty={<EmptyState title="No partners yet" kind="records" />}
          rowActions={[
            {
              id: 'accept',
              label: (item: Affiliation) => `Accept ${partnerName(item)}`,
              allowed: (item) =>
                access.manage && partnerStage(item, organizationId).canAccept,
              onClick: (item) => setPending({ kind: 'accept', item }),
            },
            {
              id: 'end',
              label: (item: Affiliation) => `End ${partnerName(item)}`,
              destructive: true,
              allowed: (item) =>
                access.manage && partnerStage(item, organizationId).canEnd,
              onClick: (item) => setPending({ kind: 'end', item }),
            },
          ]}
        />
        {affiliations.data?.complete === false ? (
          <Notice tone="attention">Additional partners may exist.</Notice>
        ) : null}
      </Panel>
      <ActionDialog
        open={pending !== null}
        title={copy.title}
        description={
          pending
            ? `${partnerName(pending.item)}. ${copy.description}`
            : copy.description
        }
        confirmLabel={copy.title}
        destructive={pending?.kind === 'end'}
        pending={decision.pending}
        onConfirm={confirm}
        onClose={() => {
          if (!decision.pending) setPending(null);
        }}
      />
    </Stack>
  );
}

function NetworkReference({ id }: { id: string }) {
  return (
    <p>
      Network reference: <code>{id}</code>
    </p>
  );
}
