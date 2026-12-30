import {
  Button,
  Inline,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { moveEarlier, phoneProblem } from '../lib/school-office.js';
import type { EmergencyContact } from '../lib/school-office.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useCommandConfirmation } from './command-confirmation.js';
import { MutationNotice } from './mutation-notice.js';
import { OperationForm, formText } from './operation-form.js';

const nameOf = (item: EmergencyContact) =>
  `${item.givenName} ${item.familyName}`;

/**
 * Who a school calls about a student, first to last. A guardian sees and
 * changes the people they added; the front desk sees and changes everyone.
 */
export function EmergencyContacts({
  side,
  operationId,
  learnerId,
  studentName,
  items,
  mayName = false,
  refresh,
}: {
  side: 'family' | 'school';
  operationId: string;
  learnerId: string;
  studentName: string;
  items: readonly EmergencyContact[];
  /** This guardian may also say a contact collects the student. */
  mayName?: boolean;
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const [adding, setAdding] = useState(false);
  const confirmation = useCommandConfirmation();
  const ordering = useSdkMutation<unknown>();
  const family = side === 'family';
  const move = (index: number) => {
    const body = {
      operationId,
      learnerId,
      contactIds: moveEarlier(
        items.map((item) => item.contactId),
        index,
      ),
    };
    void ordering.execute(
      async () =>
        unwrap(
          family
            ? await client.POST('/api/v1/me/emergency-contacts/order', {
                headers,
                body,
              })
            : await client.POST(
                '/api/v1/school-office/emergency-contacts/order',
                { headers, body },
              ),
        ),
      { refresh, intent: body.contactIds.join() },
    );
  };
  return (
    <Stack>
      <RecordList
        label="Emergency contacts"
        headingLevel="h3"
        presentation="plain"
        ordered
        empty="No emergency contacts."
      >
        {items.map((item, index) => (
          <RecordRow
            key={item.contactId}
            lead={index + 1}
            title={nameOf(item)}
            context={item.relationship}
            detail={[item.phone, item.otherPhone].filter(Boolean).join(' · ')}
            status={
              <StatusBadge tone={item.mayCollect ? 'success' : 'neutral'}>
                {item.mayCollect ? 'May collect' : 'Call only'}
              </StatusBadge>
            }
            actions={
              <Inline>
                {index > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Call ${nameOf(item)} earlier`}
                    disabled={ordering.pending}
                    onClick={() => move(index)}
                  >
                    Move up
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={`Remove ${nameOf(item)} from emergency contacts`}
                  onClick={() =>
                    confirmation.open({
                      title: `Remove ${nameOf(item)}?`,
                      description: !item.mayCollect
                        ? `The school stops calling them about ${studentName}.`
                        : family
                          ? `The school stops calling them, and they can no longer collect ${studentName}.`
                          : `The school stops calling them. They may still collect ${studentName} until the guardian changes that.`,
                      confirmLabel: 'Remove contact',
                      destructive: true,
                      accepted: `${nameOf(item)} was removed.`,
                      refresh,
                      run: async () => {
                        const params = { path: { contactId: item.contactId } };
                        return unwrap(
                          family
                            ? await client.POST(
                                '/api/v1/me/emergency-contacts/{contactId}/end',
                                { headers, params },
                              )
                            : await client.POST(
                                '/api/v1/school-office/emergency-contacts/{contactId}/end',
                                { headers, params },
                              ),
                        );
                      },
                    })
                  }
                >
                  Remove
                </Button>
              </Inline>
            }
          />
        ))}
      </RecordList>
      <MutationNotice
        error={ordering.error}
        refreshError={ordering.refreshError}
      />
      {confirmation.element}
      {adding ? (
        <OperationForm
          compact
          draftKey={`emergency-contact:${items.length}`}
          fields={[
            { name: 'givenName', label: 'Contact first name', required: true },
            { name: 'familyName', label: 'Contact last name', required: true },
            {
              name: 'relationship',
              label: `How they know ${studentName}`,
              description:
                'For example grandparent, neighbor or family friend.',
              required: true,
            },
            {
              name: 'phone',
              label: 'Phone',
              required: true,
              validate: (value) => phoneProblem(formText(value)),
            },
            {
              name: 'otherPhone',
              label: 'Other phone',
              validate: (value) =>
                formText(value).trim()
                  ? phoneProblem(formText(value))
                  : undefined,
            },
            ...(mayName
              ? [
                  {
                    name: 'mayCollect',
                    label: `They may also collect ${studentName}`,
                    description:
                      'Staff check photo ID, so use the name on it. You can stop this at any time.',
                    type: 'checkbox' as const,
                  },
                ]
              : []),
          ]}
          submitLabel="Add contact"
          successLabel="Contact added."
          refresh={refresh}
          onSuccess={() => setAdding(false)}
          onSubmit={async (values) => {
            const otherPhone = formText(values['otherPhone']).trim();
            const body = {
              operationId,
              learnerId,
              givenName: formText(values['givenName']).trim(),
              familyName: formText(values['familyName']).trim(),
              relationship: formText(values['relationship']).trim(),
              phone: formText(values['phone']).trim(),
              ...(otherPhone ? { otherPhone } : {}),
              idempotencyKey: values.idempotencyKey,
            };
            return unwrap(
              family
                ? await client.POST('/api/v1/me/emergency-contacts', {
                    headers,
                    body: {
                      ...body,
                      mayCollect: values['mayCollect'] === true,
                    },
                  })
                : await client.POST(
                    '/api/v1/school-office/emergency-contacts',
                    {
                      headers,
                      body,
                    },
                  ),
            );
          }}
        />
      ) : (
        <Inline>
          <Button
            type="button"
            variant="outline"
            disabled={items.length >= 10}
            onClick={() => setAdding(true)}
          >
            Add emergency contact
          </Button>
        </Inline>
      )}
    </Stack>
  );
}
