import {
  Button,
  DashboardPanel,
  Drawer,
  Inline,
  Notice,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../../lib/api.js';
import {
  alreadyCollects,
  lastDay,
  type PickupCollector,
} from '../../lib/child-release.js';
import { formatDate } from '../../lib/format.js';
import { useSdkQuery } from '../../lib/query.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { useCommandConfirmation } from '../command-confirmation.js';
import { OperationForm, formText } from '../operation-form.js';
import { dateField } from '../school-operations.js';

const nameOf = (item: PickupCollector) =>
  `${item.givenName} ${item.familyName}`;

/** The adults a guardian lets collect a child, and stopping one of them. */
export function ChildPickup({
  learnerId,
  childName,
}: {
  learnerId: string;
  childName: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [open, setOpen] = useState(false);
  const confirmation = useCommandConfirmation();
  const collectors = useSdkQuery(
    `${scopeKey}:pickup-collectors:${learnerId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/pickup-collectors', {
          headers,
          signal,
          params: { query: { learnerId } },
        }),
      ),
  );
  const data = collectors.data;
  const items = data?.items ?? [];
  const mayAdd = Boolean(data?.mayAuthorize && !data.onHold);
  const refresh = [collectors.refetch];
  return (
    <DashboardPanel id="pickup" title={`Who may collect ${childName}`}>
      <QueryState
        loading={
          collectors.loading && !data ? 'Loading who may collect.' : undefined
        }
        error={
          collectors.error && !data
            ? 'Who may collect could not be loaded.'
            : undefined
        }
        onRetry={() => void collectors.refetch()}
      >
        <Stack>
          {data?.onHold ? (
            <Notice tone="danger">
              {`A custody hold is in effect, so staff will not release ${childName} to anyone on this list. Contact the school.`}
            </Notice>
          ) : null}
          {data?.mayAuthorize ? (
            <p>
              Staff check photo ID before they release a child. You see only the
              people you added.
            </p>
          ) : (
            <p>
              Your relationship with {childName} does not cover pickup. Ask the
              school to add custody to it.
            </p>
          )}
          {data?.mayAuthorize || items.length ? (
            <RecordList
              label={`Adults who may collect ${childName}`}
              presentation="plain"
              empty={`You have not added anyone. Add yourself too if you collect ${childName}.`}
            >
              {items.map((item) => (
                <RecordRow
                  key={item.authorizationId}
                  title={item.isSelf ? `${nameOf(item)} (you)` : nameOf(item)}
                  context={item.relationship ?? undefined}
                  detail={
                    item.validTo
                      ? `Until ${formatDate(item.validTo)}`
                      : 'No end date'
                  }
                  actions={
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Stop ${nameOf(item)} collecting ${childName}`}
                      onClick={() =>
                        confirmation.open({
                          title: `Stop ${nameOf(item)} collecting ${childName}?`,
                          description:
                            'Staff stop releasing to this person at once. You can add them again later.',
                          confirmLabel: 'Stop pickup',
                          destructive: true,
                          accepted: `${nameOf(item)} can no longer collect ${childName} on your permission.`,
                          refresh,
                          run: async () =>
                            unwrap(
                              await client.POST(
                                '/api/v1/me/pickup-collectors/{authorizationId}/revocation',
                                {
                                  headers,
                                  params: {
                                    path: {
                                      authorizationId: item.authorizationId,
                                    },
                                  },
                                },
                              ),
                            ),
                        })
                      }
                    >
                      Stop
                    </Button>
                  }
                />
              ))}
            </RecordList>
          ) : null}
          {mayAdd ? (
            <Inline>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(true)}
              >
                Add an adult
              </Button>
              {items.some((item) => item.isSelf) ? null : (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    confirmation.open({
                      title: `Add yourself to collect ${childName}?`,
                      description:
                        'Staff can then release them to you after checking your photo ID.',
                      confirmLabel: 'Add me',
                      accepted: `You can collect ${childName}.`,
                      refresh,
                      run: async (idempotencyKey) =>
                        unwrap(
                          await client.POST('/api/v1/me/pickup-collectors', {
                            headers,
                            body: { learnerId, self: true, idempotencyKey },
                          }),
                        ),
                    })
                  }
                >
                  Add myself
                </Button>
              )}
            </Inline>
          ) : null}
        </Stack>
      </QueryState>
      {confirmation.element}
      <Drawer
        title="Add an adult"
        description={`They will be able to collect ${childName}. Use the name on their photo ID.`}
        open={open && mayAdd}
        onClose={() => setOpen(false)}
      >
        <OperationForm
          compact
          fields={[
            { name: 'givenName', label: 'First name on ID', required: true },
            {
              name: 'familyName',
              label: 'Last name on ID',
              required: true,
              validate: (value, values) =>
                alreadyCollects(
                  items,
                  formText(values['givenName']),
                  formText(value),
                )
                  ? 'You already added this person.'
                  : undefined,
            },
            {
              name: 'relationship',
              label: 'How they know your child',
              description: 'For example grandparent, neighbor or babysitter.',
              required: true,
            },
            {
              ...dateField('until', 'Last day they may collect'),
              description: 'Leave empty for no end date.',
              validate: (value) => lastDay(formText(value)).error,
            },
          ]}
          submitLabel="Add adult"
          successLabel="Added. Staff can now release to this person."
          refresh={refresh}
          onSubmit={async (values) => {
            const { validTo } = lastDay(formText(values['until']));
            return unwrap(
              await client.POST('/api/v1/me/pickup-collectors', {
                headers,
                body: {
                  learnerId,
                  self: false,
                  givenName: formText(values['givenName']).trim(),
                  familyName: formText(values['familyName']).trim(),
                  relationship: formText(values['relationship']).trim(),
                  ...(validTo ? { validTo } : {}),
                  idempotencyKey: values.idempotencyKey,
                },
              }),
            );
          }}
          renderResult={() => null}
        />
      </Drawer>
    </DashboardPanel>
  );
}
