import { Button, Notice, PageFrame, PageHeader } from '@becomuna/brentwood';
import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { InviteePicker, type Invitee } from '../components/invitee-picker.js';
import { formText, OperationForm } from '../components/operation-form.js';
import { unwrap } from '../lib/api.js';
import { viewerTimeZone } from '../lib/format.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSession } from '../lib/session.js';

export function PersonalCalendarNewPage() {
  const { client } = useScopedSdk();
  const { session } = useSession();
  const navigate = useNavigate();
  const operationId = session?.workspace.operationId;
  const timezone = viewerTimeZone();
  const [invitees, setInvitees] = useState<Invitee[]>([]);

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader
        eyebrow="Personal account"
        title="New appointment"
        subtitle={`A personal appointment on My Calendar. Times use your time zone, ${timezone}.`}
        actions={
          <Button asChild variant="outline">
            <RouterLink to="/me/calendar">Back to My Calendar</RouterLink>
          </Button>
        }
      />
      {!isPersonalContext(session) ? (
        <Notice tone="info">
          Switch to your own account context to add an appointment.
        </Notice>
      ) : !operationId ? (
        <Notice tone="info">
          Choose an organization operation first. Appointments belong to the
          operation you are working in.
        </Notice>
      ) : (
        <section className="page-stack">
          <InviteePicker
            operationId={operationId}
            value={invitees}
            onChange={setInvitees}
          />
          <OperationForm
            fields={[
              {
                name: 'title',
                label: 'Title',
                required: true,
              },
              {
                name: 'start',
                label: 'Start (local time)',
                type: 'datetime-local',
                required: true,
              },
              {
                name: 'end',
                label: 'End (local time)',
                type: 'datetime-local',
                required: true,
              },
            ]}
            submitLabel="Add appointment"
            successLabel="Appointment added."
            onSubmit={async (values) =>
              unwrap(
                await client.PUT('/api/v1/me/calendar/events/{eventId}', {
                  params: {
                    path: { eventId: formText(values.idempotencyKey) },
                  },
                  body: {
                    operationId,
                    title: formText(values.title),
                    startsAt: localDateTimeInstant(values.start),
                    endsAt: localDateTimeInstant(values.end),
                    timezone,
                    inviteePersonIds: invitees.map((person) => person.personId),
                  },
                }),
              )
            }
            onSuccess={(event) =>
              void navigate(
                `/me/calendar/events/${encodeURIComponent(event.id)}`,
              )
            }
          />
        </section>
      )}
    </PageFrame>
  );
}
