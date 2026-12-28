import { DisclosureSection } from '@becomuna/brentwood';
import { ApiRequestError } from '../lib/api-error.js';
import { unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';
import { ScopeSelector } from './record-selectors.js';
import { dateField } from './school-operations.js';

const name = (value: unknown) =>
  formText(value).trim().length > 80
    ? 'Use 80 characters or fewer.'
    : undefined;

/** Staff start an application for someone who has no account, from a paper
 * form or a visit. It opens as a draft they complete and submit. */
export function EnterApplicant({
  operationId,
  onEntered,
}: {
  operationId: string;
  onEntered: (applicationId: string) => Promise<void>;
}) {
  const { client, organizationHeaders, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? '';
  return (
    <DisclosureSection
      title="Enter an applicant"
      description="For someone who applied on paper or in person and has no account."
      headingLevel="h3"
    >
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
          dateField('birthDate', 'Birth date', true),
          {
            name: 'deploymentId',
            label: 'Site program',
            required: true,
            renderControl: ({ id, value, onChange, disabled }) => (
              <ScopeSelector
                id={id}
                disabled={disabled}
                organizationId={organizationId}
                scopeKind="deployment"
                value={formText(value)}
                onChange={onChange}
              />
            ),
          },
        ]}
        submitLabel="Start application"
        successLabel="The application is open as a draft."
        renderResult={() => null}
        onSuccess={(entered: { applicationId: string }) =>
          onEntered(entered.applicationId)
        }
        onSubmit={async (values) => {
          try {
            return unwrap(
              await client.POST('/api/v1/operations/{operationId}/applicants', {
                headers: {
                  ...organizationHeaders,
                  'x-becomuna-operation': operationId,
                },
                params: { path: { operationId } },
                body: {
                  deploymentId: formText(values.deploymentId),
                  givenName: formText(values.givenName).trim(),
                  familyName: formText(values.familyName).trim(),
                  birthDate: formText(values.birthDate),
                  idempotencyKey: values.idempotencyKey,
                },
              }),
            );
          } catch (error) {
            if (
              error instanceof ApiRequestError &&
              error.body?.code === 'conflict'
            )
              throw new Error(
                'Someone with this name and birth date is already on record here. Open their record to continue instead of making a second one.',
                { cause: error },
              );
            throw error;
          }
        }}
      />
    </DisclosureSection>
  );
}
