import { DisclosureSection, Notice, Stack } from '@becomuna/brentwood';
import {
  childBirthDateError,
  childBody,
  relationshipLabels,
} from '../../lib/children.js';
import { unwrap } from '../../lib/api.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';
import { dateField } from '../school-operations.js';

const name = (value: unknown) =>
  formText(value).trim().length > 80
    ? 'Use 80 characters or fewer.'
    : undefined;

/** A guardian adds a child who has no account, to apply or register for them. */
export function AddChild({
  open,
  onAdded,
}: {
  /** Shown open when there is no child yet. */
  open: boolean;
  onAdded: () => Promise<void>;
}) {
  const { client } = useScopedSdk();
  return (
    <DisclosureSection
      title="Add a child"
      description="For a child under 18 who has no account of their own."
      headingLevel="h2"
      defaultOpen={open}
    >
      <Stack>
        <Notice tone="info">
          You can apply and register for your child straight away. Their school
          confirms that you are their guardian before you see grades, attendance
          or other records. If a school already has a record of your child, ask
          the school to add you instead.
        </Notice>
        <OperationForm
          fields={[
            {
              name: 'givenName',
              label: 'First name',
              required: true,
              validate: name,
            },
            {
              name: 'familyName',
              label: 'Last name',
              required: true,
              validate: name,
            },
            {
              ...dateField('birthDate', 'Birth date', true),
              validate: (value) =>
                childBirthDateError(
                  formText(value),
                  new Date().toISOString().slice(0, 10),
                ),
            },
            {
              name: 'relationship',
              label: 'Your relationship to the child',
              type: 'select',
              required: true,
              options: Object.entries(relationshipLabels).map(
                ([value, label]) => ({ value, label }),
              ),
            },
          ]}
          submitLabel="Add child"
          successLabel="Your child was added."
          renderResult={() => null}
          nextActions={() => [
            { href: '/discover', label: 'Find a school or program' },
          ]}
          onSuccess={onAdded}
          onSubmit={async (values) => {
            const body = childBody({
              givenName: formText(values['givenName']),
              familyName: formText(values['familyName']),
              birthDate: formText(values['birthDate']),
              relationship: formText(values['relationship']),
            });
            if (!body) throw new Error('Choose your relationship.');
            return unwrap(
              await client.PUT('/api/v1/me/children/{declarationId}', {
                params: { path: { declarationId: values.idempotencyKey } },
                body,
              }),
            );
          }}
        />
      </Stack>
    </DisclosureSection>
  );
}
