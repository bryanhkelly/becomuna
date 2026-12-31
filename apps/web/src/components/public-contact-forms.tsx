import { Notice, Panel, RecordFacts, Stack } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { publicApi, unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import type { OperationField } from '../lib/operation-draft.js';
import { useSdkQuery } from '../lib/query.js';
import { visitOrigin } from '../lib/visit-origin.js';
import { OperationForm, formText } from './operation-form.js';

type Contact =
  paths['/api/v1/public/programs/{programId}/contact']['get']['responses'][200]['content']['application/json'];

const nameField = {
  name: 'name',
  label: 'Your name',
  required: true,
  validate: (value: unknown) =>
    formText(value).trim().length > 160
      ? 'Use 160 letters or fewer.'
      : undefined,
} satisfies OperationField<'name'>;
const emailField = {
  name: 'email',
  label: 'Email',
  required: true,
  validate: (value: unknown) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(formText(value).trim())
      ? undefined
      : 'Enter a complete email address.',
} satisfies OperationField<'email'>;

/** Signing up for one public event without an account. */
export function EventGuestForm({
  eventId,
  eventTitle,
  programId,
}: {
  eventId: string;
  eventTitle: string;
  programId?: string;
}) {
  return (
    <OperationForm
      draftKey={eventId}
      fields={[nameField, emailField]}
      submitLabel="Sign up"
      successLabel={`You are on the list for ${eventTitle}. We email you the details and a link to use if you cannot come.`}
      renderResult={() => null}
      onSubmit={async (values) =>
        unwrap(
          await publicApi().POST('/api/v1/public/events/{eventId}/guests', {
            params: { path: { eventId } },
            body: {
              name: formText(values.name).trim(),
              email: formText(values.email).trim(),
              ...(programId ? { programId } : {}),
              origin: visitOrigin(),
              idempotencyKey: values.idempotencyKey,
            },
          }),
        )
      }
    />
  );
}

/** What a visitor of a program page can do besides applying. */
export function ProgramContact({
  programId,
  offerings,
}: {
  programId: string;
  offerings: readonly {
    deploymentId: string;
    organizationName: string;
    label: string;
  }[];
}) {
  const query = useSdkQuery(
    `public-program-contact:${programId}`,
    async (signal) =>
      unwrap(
        await publicApi().GET('/api/v1/public/programs/{programId}/contact', {
          params: { path: { programId } },
          signal,
          cache: 'no-store',
        }),
      ),
  );
  const contact = query.data;
  if (!contact)
    return query.error ? (
      <Notice tone="attention">
        Questions and information events could not be loaded. Reload the page to
        try again.
      </Notice>
    ) : null;
  return (
    <>
      <InformationEvents programId={programId} contact={contact} />
      {contact.acceptsQuestions ? (
        <ProgramQuestion
          programId={programId}
          contact={contact}
          offerings={offerings}
        />
      ) : null}
    </>
  );
}

function InformationEvents({
  programId,
  contact,
}: {
  programId: string;
  contact: Contact;
}) {
  if (!contact.events.length) return null;
  return (
    <section>
      <h2>Come and ask in person or online</h2>
      <Stack>
        {contact.events.map((event) => (
          <Panel key={event.eventId} title={event.title} headingLevel="h3">
            <Stack>
              {event.description ? <p>{event.description}</p> : null}
              <RecordFacts
                items={[
                  {
                    label: 'Starts',
                    value: `${formatDateTime(event.startsAt, {
                      timeZone: event.timeZone,
                      dateStyle: 'full',
                    })} (${event.timeZone})`,
                  },
                  ...(event.siteName
                    ? [{ label: 'Location', value: event.siteName }]
                    : []),
                ]}
              />
              <EventGuestForm
                eventId={event.eventId}
                eventTitle={event.title}
                programId={programId}
              />
            </Stack>
          </Panel>
        ))}
        {contact.moreEvents ? (
          <p>These are the next six. More events follow later.</p>
        ) : null}
      </Stack>
    </section>
  );
}

function ProgramQuestion({
  programId,
  contact,
  offerings,
}: {
  programId: string;
  contact: Contact;
  offerings: Parameters<typeof ProgramContact>[0]['offerings'];
}) {
  const fields: OperationField<
    'name' | 'email' | 'deploymentId' | 'message' | 'keepInformed'
  >[] = [
    nameField,
    emailField,
    ...(offerings.length > 1
      ? [
          {
            name: 'deploymentId' as const,
            label: 'Which one is it about?',
            type: 'select' as const,
            description: 'Leave this empty to ask about all of them.',
            options: offerings.map((item) => ({
              value: item.deploymentId,
              label: item.label,
            })),
          },
        ]
      : []),
    {
      name: 'message',
      label: 'Your question',
      type: 'textarea',
      description: 'Do not include health or other private details.',
      validate: (value, values) =>
        formText(value).trim().length > 4000
          ? 'Use 4,000 letters or fewer.'
          : formText(value).trim() || values['keepInformed']
            ? undefined
            : 'Write a question, or choose to be emailed about this program.',
    },
    {
      name: 'keepInformed',
      label: 'Keep me informed',
      type: 'checkbox',
      description: contact.consentText,
    },
  ];
  return (
    <Panel
      title="Ask a question or hear from us"
      description={`${contact.organizationName} reads what you send. You do not need an account, and this is not an application.`}
    >
      <OperationForm
        draftKey={programId}
        fields={fields}
        submitLabel="Send"
        successLabel={`Sent. ${contact.organizationName} has your message and can reply to your email address.`}
        renderResult={() => null}
        onSubmit={async (values) => {
          const message = formText(values.message).trim();
          const deploymentId = formText(values.deploymentId);
          return unwrap(
            await publicApi().POST(
              '/api/v1/public/programs/{programId}/inquiries',
              {
                params: { path: { programId } },
                body: {
                  name: formText(values.name).trim(),
                  email: formText(values.email).trim(),
                  ...(message ? { message } : {}),
                  ...(deploymentId ? { deploymentId } : {}),
                  keepInformed: values.keepInformed === true,
                  origin: visitOrigin(),
                  idempotencyKey: values.idempotencyKey,
                },
              },
            ),
          );
        }}
      />
    </Panel>
  );
}
