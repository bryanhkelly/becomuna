import { Drawer } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';

/** Publishes another offering of a program that exists. */
export function AddOfferingDrawer({
  program,
  open,
  onClose,
  refresh,
}: {
  program: { id: string; title: string; nextRevision: number };
  open: boolean;
  onClose: () => void;
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers, operationId } = useScopedSdk();
  return (
    <Drawer
      title="Add an offering"
      description={`A way to take part in ${program.title}. It can be offered once it is published.`}
      open={open}
      onClose={onClose}
    >
      <OperationForm
        compact
        draftKey={program.id}
        fields={[
          { name: 'title', label: 'Offering name', required: true },
          {
            name: 'description',
            label: 'Description',
            description: 'What learners get. It becomes part of the program.',
            type: 'textarea',
            required: true,
          },
          {
            name: 'creditEligible',
            label: 'Learners can earn credit',
            type: 'checkbox',
          },
        ]}
        submitLabel="Publish offering"
        successLabel="Offering published."
        refresh={refresh}
        onSubmit={async (values) =>
          unwrap(
            await client.POST('/api/v1/offerings/publications', {
              headers,
              body: {
                operationId,
                programId: program.id,
                programTitle: program.title,
                offeringTitle: formText(values['title']).trim(),
                description: formText(values['description']).trim(),
                revision: program.nextRevision,
                creditEligible: values['creditEligible'] === true,
                idempotencyKey: formText(values['idempotencyKey']),
              },
            }),
          )
        }
      />
    </Drawer>
  );
}

/** Makes one published offering run at the selected operation. */
export function OfferProgramDrawer({
  offering,
  onClose,
  refresh,
}: {
  offering: { versionId: string; title: string } | null;
  onClose: () => void;
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers, operationId, scopeKey, session } =
    useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? '';
  const sites = useSdkQuery(
    `${scopeKey}:delivery-sites:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/organizations/{organizationId}/sites', {
          headers,
          signal,
          params: { path: { organizationId }, query: { limit: 99 } },
        }),
      ),
  );
  // One site needs no choice: it is where the program runs.
  const active = (sites.data?.items ?? []).filter(
    (site) => site.status === 'active',
  );
  const choices = active.length > 1 ? active : [];
  return (
    <Drawer
      title="Offer this program"
      {...(offering
        ? {
            description: `Runs ${offering.title} at your organization, so classes can be created for it.`,
          }
        : {})}
      open={offering !== null}
      onClose={onClose}
    >
      {offering ? (
        <OperationForm
          compact
          draftKey={offering.versionId}
          fields={[
            {
              name: 'name',
              label: 'Name',
              description: 'What staff and families see, such as the term.',
              required: true,
              initialValue: offering.title,
            },
            {
              name: 'startsAt',
              label: 'Starts',
              required: true,
              type: 'datetime-local',
            },
            {
              name: 'endsAt',
              label: 'Ends',
              required: true,
              type: 'datetime-local',
              validate: (value, values) =>
                formText(value) &&
                formText(values['startsAt']) &&
                new Date(formText(value)) <=
                  new Date(formText(values['startsAt']))
                  ? 'The end must follow the start.'
                  : undefined,
            },
            ...choices.map((site) => ({
              name: `site:${site.id}`,
              label: `Runs at ${site.name}`,
              type: 'checkbox' as const,
            })),
          ]}
          submitLabel="Offer program"
          successLabel="The program is offered."
          refresh={refresh}
          nextActions={(result: { deploymentId: string }) => [
            {
              href: recordPath({
                kind: 'deployment',
                deploymentId: result.deploymentId,
              }),
              label: 'Open it to create classes',
            },
          ]}
          onSubmit={async (values) => {
            const siteIds = choices
              .filter((site) => values[`site:${site.id}`] === true)
              .map((site) => site.id);
            return unwrap(
              await client.POST('/api/v1/deployments', {
                headers,
                body: {
                  operationId,
                  offeringVersionId: offering.versionId,
                  name: formText(values['name']).trim(),
                  startsAt: new Date(
                    formText(values['startsAt']),
                  ).toISOString(),
                  endsAt: new Date(formText(values['endsAt'])).toISOString(),
                  ...(siteIds.length ? { siteIds } : {}),
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              }),
            );
          }}
        />
      ) : null}
    </Drawer>
  );
}
