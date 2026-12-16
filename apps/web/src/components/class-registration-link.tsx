import { Panel } from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { classLinkWindow, validManagedCode } from '../lib/managed-link.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';

export function ClassRegistrationLink({
  classId,
  title,
}: {
  classId: string;
  title: string;
}) {
  const {
    client,
    context: { organizationId },
    organizationHeaders,
  } = useScopedSdk();
  return (
    <Panel
      title="Share registration"
      description="Create a link for your website or invitation. The link does not open registration or change who can enroll."
    >
      <OperationForm
        fields={[
          {
            name: 'code',
            label: 'Link code',
            description: 'Use 6–80 letters, numbers, hyphens or underscores.',
            required: true,
          },
          {
            name: 'startsAt',
            label: 'Available from (local time)',
            type: 'datetime-local',
            required: true,
          },
          {
            name: 'expiresAt',
            label: 'Expires (optional, local time)',
            type: 'datetime-local',
          },
        ]}
        submitLabel="Create registration link"
        successLabel="Registration link created."
        onSubmit={async (values) => {
          const code = formText(values.code).trim();
          if (!validManagedCode(code))
            throw new Error('Enter a valid link code.');
          const windowDates = classLinkWindow(
            formText(values.startsAt),
            formText(values.expiresAt),
          );
          if (
            windowDates.expiresAt &&
            Date.parse(windowDates.expiresAt) <= Date.now()
          )
            throw new Error('Choose a future expiration.');
          const record = unwrap(
            await client.POST(
              '/api/v1/organizations/{organizationId}/go-links',
              {
                headers: organizationHeaders,
                params: { path: { organizationId } },
                body: {
                  code,
                  title: Array.from(title).slice(0, 200).join(''),
                  classId,
                  siteId: null,
                  ...windowDates,
                  idempotencyKey: values.idempotencyKey,
                },
              },
            ),
          );
          return { ...record, code };
        }}
        renderResult={({ code }) => (
          <p>
            <Link to={`/go/${code}`}>
              {new URL(`/go/${code}`, window.location.origin).href}
            </Link>
          </p>
        )}
      />
    </Panel>
  );
}
