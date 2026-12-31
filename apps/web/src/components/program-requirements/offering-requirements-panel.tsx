import {
  DisclosureSection,
  Inline,
  Notice,
  PageSection,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../../lib/api.js';
import { requirementDefinition } from '../../lib/learning-requirements.js';
import type { OperationField } from '../../lib/operation-draft.js';
import { queryView } from '../../lib/page-state.js';
import {
  setupDetail,
  setupGroups,
  type PathwaySetup,
  type SetupRequirement,
} from '../../lib/program-pathway.js';
import { usePathwaySetup } from '../../lib/program-pathway-queries.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';
import { requirementDraftOf, requirementFields } from './requirement-fields.js';

const earlierField = 'after:';
const everyone = 'everyone';

/** Where a requirement sits: its section, its place, and what comes first. */
function placeFields(
  setup: PathwaySetup,
  requirement?: SetupRequirement,
): OperationField[] {
  return [
    {
      name: 'sectionId',
      label: 'Section',
      type: 'select',
      required: true,
      initialValue: requirement?.sectionId ?? everyone,
      options: [
        { value: everyone, label: 'Required of everyone' },
        ...setup.sections.map((section) => ({
          value: section.sectionId,
          label: section.title,
        })),
      ],
    },
    ...(requirement
      ? [
          {
            name: 'position',
            label: 'Place in the list',
            description: 'Lower numbers come first.',
            type: 'number' as const,
            required: true,
            initialValue: requirement.position,
            validate: (value: unknown) =>
              /^\d{1,3}$/.test(formText(value).trim())
                ? undefined
                : 'Enter a whole number from 0 to 999.',
          },
        ]
      : []),
    ...setup.requirements
      .filter((item) => item.requirementId !== requirement?.requirementId)
      .map((item) => ({
        name: `${earlierField}${item.requirementId}`,
        label: `Comes after ${item.title}`,
        type: 'checkbox' as const,
        initialValue: requirement?.after.includes(item.requirementId) ?? false,
      })),
  ];
}

function placeOf(
  values: Readonly<Record<string, unknown>>,
  position: number,
): { sectionId: string | null; position: number; after: string[] } {
  return {
    sectionId:
      values['sectionId'] === everyone ? null : formText(values['sectionId']),
    position,
    after: Object.keys(values)
      .filter((name) => name.startsWith(earlierField) && values[name] === true)
      .map((name) => name.slice(earlierField.length)),
  };
}

const sectionFields = (
  section?: PathwaySetup['sections'][number],
): OperationField<'title' | 'choose'>[] => [
  {
    name: 'title',
    label: 'Section name',
    required: true,
    ...(section ? { initialValue: section.title } : {}),
  },
  {
    name: 'choose',
    label: 'How many to complete',
    description: 'Leave empty when learners complete all of them.',
    type: 'number',
    initialValue: section?.choose ?? '',
    validate: (value) => {
      const text = formText(value).trim();
      return !text || (/^\d{1,3}$/.test(text) && +text >= 1 && +text <= 100)
        ? undefined
        : 'Enter a whole number from 1 to 100, or leave it empty.';
    },
  },
];

/**
 * The program's pathway as its author arranges it: what everyone completes,
 * sections to choose from, what comes first, and what finishing earns. Once a
 * learner has a requirement it stays as they were given it.
 */
export function OfferingRequirementsPanel({
  deploymentId,
}: {
  deploymentId: string;
}) {
  const { session, operationId } = useScopedSdk();
  const query = usePathwaySetup(deploymentId);
  const setup = query.data;
  const may = (capability: string) =>
    Boolean(session?.workspace.capabilities.includes(capability as never));
  const edits = Boolean(operationId) && may('write_catalog');
  const refresh = query.refetch;
  const [given, setGiven] = useState(false);
  return (
    <QueryState
      state={queryView(query, 'Loading program requirements.')}
      onRetry={() => void query.refetch()}
    >
      {setup ? (
        <Stack gap="relaxed">
          <RequirementList setup={setup} edits={edits} refresh={refresh} />
          {(setup.learnersMissing || given) && may('write_enrollment') ? (
            <GiveRequirements
              deploymentId={deploymentId}
              missing={setup.learnersMissing}
              onGiven={() => setGiven(true)}
              refresh={refresh}
            />
          ) : null}
          {edits ? <AddToPathway setup={setup} refresh={refresh} /> : null}
          <PathwayAward
            deploymentId={deploymentId}
            setup={setup}
            authors={may('author_learning_credential')}
            refresh={refresh}
          />
        </Stack>
      ) : null}
    </QueryState>
  );
}

function RequirementList({
  setup,
  edits,
  refresh,
}: {
  setup: PathwaySetup;
  edits: boolean;
  refresh: () => Promise<void>;
}) {
  const titles = new Map(
    setup.requirements.map((item) => [item.requirementId, item.title]),
  );
  return (
    <Panel
      title="Program requirements"
      description="What a learner completes to finish this program. Learners see it as their pathway."
    >
      <Stack>
        {setupGroups(setup).map((group) => (
          <PageSection
            key={group.id}
            title={group.title}
            description={group.note}
            headingLevel="h3"
          >
            <RecordList
              label={group.title}
              presentation="plain"
              empty="Nothing is in this section yet."
            >
              {group.requirements.map((item) => (
                <RecordRow
                  key={item.requirementId}
                  title={item.title}
                  context={
                    item.courseTitle && item.courseTitle !== item.title
                      ? item.courseTitle
                      : undefined
                  }
                  detail={setupDetail(item, titles)}
                  status={
                    item.metBy === 'course' && item.classes === 0 ? (
                      <StatusBadge tone="attention">Needs a class</StatusBadge>
                    ) : item.inUse ? (
                      <StatusBadge tone="info">Learners have this</StatusBadge>
                    ) : undefined
                  }
                >
                  {item.description ? <p>{item.description}</p> : null}
                  {edits && !item.inUse ? (
                    <ArrangeRequirement
                      setup={setup}
                      requirement={item}
                      refresh={refresh}
                    />
                  ) : null}
                </RecordRow>
              ))}
            </RecordList>
            {edits && group.section ? (
              <EditSection
                setup={setup}
                section={group.section}
                used={group.requirements.length > 0}
                settled={group.requirements.some((item) => item.inUse)}
                refresh={refresh}
              />
            ) : null}
          </PageSection>
        ))}
      </Stack>
    </Panel>
  );
}

function ArrangeRequirement({
  setup,
  requirement,
  refresh,
}: {
  setup: PathwaySetup;
  requirement: SetupRequirement;
  refresh: () => Promise<void>;
}) {
  const { client, headers, operationId } = useScopedSdk();
  const path = { requirementId: requirement.requirementId };
  return (
    <DisclosureSection
      title={`Change ${requirement.title}`}
      headingLevel="h4"
      collapsedSummary="Section, place and what comes first"
    >
      <Stack>
        <OperationForm
          compact
          fields={placeFields(setup, requirement)}
          draftKey={`arrange:${JSON.stringify(requirement)}`}
          submitLabel="Save place"
          successLabel="Place saved."
          renderResult={() => null}
          refresh={[refresh]}
          onSubmit={async (values) =>
            unwrap(
              await client.PUT(
                '/api/v1/learning-requirements/{requirementId}/arrangement',
                {
                  headers,
                  params: { path },
                  body: {
                    operationId,
                    ...placeOf(values, Number(formText(values['position']))),
                  },
                },
              ),
            )
          }
        />
        <OperationForm
          compact
          fields={[]}
          draftKey={`remove:${requirement.requirementId}`}
          submitLabel={`Remove ${requirement.title}`}
          submitTone="danger"
          successLabel="Requirement removed."
          renderResult={() => null}
          refresh={[refresh]}
          onSubmit={async () =>
            unwrap(
              await client.DELETE(
                '/api/v1/learning-requirements/{requirementId}',
                { headers, params: { path, query: { operationId } } },
              ),
            )
          }
        />
      </Stack>
    </DisclosureSection>
  );
}

function useSaveSection(setup: PathwaySetup) {
  const { client, headers, operationId } = useScopedSdk();
  return async (
    sectionId: string,
    values: Readonly<Record<string, unknown>>,
    position: number,
  ) => {
    const choose = formText(values['choose']).trim();
    return unwrap(
      await client.PUT(
        '/api/v1/offering-versions/{offeringVersionId}/requirement-sections/{sectionId}',
        {
          headers,
          params: {
            path: { offeringVersionId: setup.offeringVersionId, sectionId },
          },
          body: {
            operationId,
            title: formText(values['title']).trim(),
            choose: choose ? Number(choose) : null,
            position,
          },
        },
      ),
    );
  };
}

function EditSection({
  setup,
  section,
  used,
  settled,
  refresh,
}: {
  setup: PathwaySetup;
  section: PathwaySetup['sections'][number];
  used: boolean;
  settled: boolean;
  refresh: () => Promise<void>;
}) {
  const { client, headers, operationId } = useScopedSdk();
  const save = useSaveSection(setup);
  return (
    <DisclosureSection
      title={`Change ${section.title}`}
      headingLevel="h4"
      collapsedSummary="Name and how many to complete"
    >
      <Stack>
        <OperationForm
          compact
          // How many to complete is part of what learners were given.
          fields={sectionFields(section).filter(
            (field) => !settled || field.name === 'title',
          )}
          draftKey={`section:${JSON.stringify(section)}`}
          submitLabel="Save section"
          successLabel="Section saved."
          renderResult={() => null}
          refresh={[refresh]}
          onSubmit={(values) =>
            save(
              section.sectionId,
              settled ? { ...values, choose: section.choose ?? '' } : values,
              section.position,
            )
          }
        />
        {used ? null : (
          <OperationForm
            compact
            fields={[]}
            draftKey={`section-remove:${section.sectionId}`}
            submitLabel={`Remove ${section.title}`}
            submitTone="danger"
            successLabel="Section removed."
            renderResult={() => null}
            refresh={[refresh]}
            onSubmit={async () =>
              unwrap(
                await client.DELETE(
                  '/api/v1/requirement-sections/{sectionId}',
                  {
                    headers,
                    params: {
                      path: { sectionId: section.sectionId },
                      query: { operationId },
                    },
                  },
                ),
              )
            }
          />
        )}
      </Stack>
    </DisclosureSection>
  );
}

const nextPosition = (items: readonly { position: number }[]) =>
  Math.min(1000, Math.max(-1, ...items.map((item) => item.position)) + 1);

function AddToPathway({
  setup,
  refresh,
}: {
  setup: PathwaySetup;
  refresh: () => Promise<void>;
}) {
  const { client, headers, operationId, session } = useScopedSdk();
  const save = useSaveSection(setup);
  const place = placeFields(setup);
  // Each form starts empty once the new item is listed, so what was added is
  // said here instead of in a form that is gone.
  const [added, setAdded] = useState('');
  return (
    <>
      {added ? <Notice tone="success">{added}</Notice> : null}
      <Panel
        title="Add a requirement"
        description="Choose the course a learner completes. Any class of this program that teaches it counts."
      >
        <OperationForm<string, unknown>
          fields={[
            ...requirementFields(session?.workspace.organizationId ?? ''),
            ...place,
          ]}
          draftKey={`learning-requirement:${setup.offeringVersionId}:${place.length}:${setup.sections.length}`}
          submitLabel="Add requirement"
          successLabel="Requirement added."
          refresh={[refresh]}
          renderResult={() => null}
          onSubmit={async (values) => {
            setAdded('');
            const saved = unwrap(
              await client.POST('/api/v1/learning-requirements', {
                headers,
                body: {
                  operationId,
                  offeringVersionId: setup.offeringVersionId,
                  ...requirementDefinition(requirementDraftOf(values)),
                  arrangement: placeOf(
                    values,
                    nextPosition(setup.requirements),
                  ),
                  idempotencyKey: formText(values.idempotencyKey),
                },
              }),
            );
            setAdded(`${formText(values['title']).trim()} is a requirement.`);
            return saved;
          }}
        />
      </Panel>
      <Panel
        title="Add a section"
        description="Use a section when learners choose, for example one of three electives."
      >
        <OperationForm
          compact
          fields={sectionFields()}
          draftKey={`section-add:${setup.sections.length}`}
          submitLabel="Add section"
          successLabel="Section added."
          renderResult={() => null}
          refresh={[refresh]}
          // The key stays the same when a failed save is sent again.
          onSubmit={async (values) => {
            setAdded('');
            const saved = await save(
              formText(values.idempotencyKey),
              values,
              nextPosition(setup.sections),
            );
            setAdded(`${formText(values['title']).trim()} is a section.`);
            return saved;
          }}
        />
      </Panel>
    </>
  );
}

function GiveRequirements({
  deploymentId,
  missing,
  onGiven,
  refresh,
}: {
  deploymentId: string;
  missing: number;
  /** Keeps this panel, and its confirmation, once nobody is missing one. */
  onGiven: () => void;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  return (
    <Panel
      title="Enrolled learners"
      description={
        missing
          ? `${missing} enrolled ${missing === 1 ? 'learner does' : 'learners do'} not have every requirement. Classes they already finished count.`
          : 'Everyone enrolled has every requirement.'
      }
    >
      <OperationForm
        compact
        fields={[]}
        draftKey={`give-requirements:${deploymentId}`}
        submitLabel="Give them the requirements"
        successLabel="Requirements given."
        onSuccess={onGiven}
        renderResult={(result) => (
          <p>
            {`${result.updated} ${result.updated === 1 ? 'learner' : 'learners'} updated.`}
            {result.remaining
              ? ` ${result.remaining} still to do. Use the button again.`
              : ''}
          </p>
        )}
        refresh={[refresh]}
        onSubmit={async () =>
          unwrap(
            await client.POST(
              '/api/v1/deployments/{deploymentId}/learning-requirement-provisions',
              { headers, params: { path: { deploymentId } } },
            ),
          )
        }
      />
    </Panel>
  );
}

function PathwayAward({
  deploymentId,
  setup,
  authors,
  refresh,
}: {
  deploymentId: string;
  setup: PathwaySetup;
  authors: boolean;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  return (
    <Panel
      title="What finishing earns"
      description="A learner who completes these requirements receives it once it is approved."
    >
      <Stack>
        <RecordList
          label="Certificates and badges"
          presentation="plain"
          empty="Finishing this program does not award anything yet."
        >
          {setup.credentials.map((item) => (
            <RecordRow
              key={`${item.title}:${item.kind}:${item.state}`}
              title={item.title}
              context={item.kind === 'digital_badge' ? 'Badge' : 'Certificate'}
              status={
                <StatusBadge
                  tone={item.state === 'published' ? 'success' : 'attention'}
                >
                  {item.state === 'published'
                    ? 'Approved'
                    : 'Waiting for approval'}
                </StatusBadge>
              }
            />
          ))}
        </RecordList>
        {setup.credentials.length ? (
          <Inline>
            <Link to={`/deployments/${deploymentId}/credentials`}>
              Review and approve awards
            </Link>
          </Inline>
        ) : null}
        {!authors && !setup.credentials.length ? (
          <p>
            Someone with the credential author role adds the certificate here.
          </p>
        ) : null}
        {authors && !setup.requirements.length ? (
          <Notice tone="info">
            Add the requirements first, then the certificate for finishing them.
          </Notice>
        ) : null}
        {authors && setup.requirements.length ? (
          <OperationForm
            fields={[
              { name: 'title', label: 'Award name', required: true },
              {
                name: 'kind',
                label: 'Type',
                type: 'select',
                required: true,
                initialValue: 'completion_certificate',
                options: [
                  { value: 'completion_certificate', label: 'Certificate' },
                  { value: 'digital_badge', label: 'Badge' },
                ],
              },
              {
                name: 'criteria',
                label: 'What it recognizes',
                type: 'textarea',
                required: true,
              },
            ]}
            draftKey={`pathway-award:${deploymentId}:${setup.credentials.length}`}
            submitLabel="Create award"
            successLabel="Award created. It waits for approval."
            renderResult={() => null}
            refresh={[refresh]}
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/deployments/{deploymentId}/credential-versions',
                  {
                    headers,
                    params: { path: { deploymentId } },
                    body: {
                      revision: 1,
                      title: formText(values['title']).trim(),
                      kind:
                        values['kind'] === 'digital_badge'
                          ? 'digital_badge'
                          : 'completion_certificate',
                      criteria: formText(values['criteria']).trim(),
                      followsPathway: true,
                      idempotencyKey: formText(values.idempotencyKey),
                    },
                  },
                ),
              )
            }
          />
        ) : null}
      </Stack>
    </Panel>
  );
}
