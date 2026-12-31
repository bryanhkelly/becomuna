import {
  Button,
  CheckboxField,
  Field,
  Input,
  Notice,
  Panel,
  Select,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

/** Who teaches this one session, and a substitute for whoever cannot. */
export function SessionTeachingStaff({
  occurrenceId,
  open,
  onChanged,
}: {
  occurrenceId: string;
  /** The session has not ended, so its teacher can still change. */
  open: boolean;
  /** Rereads what depends on who teaches. */
  onChanged: () => Promise<void>;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const staff = useSdkQuery(
    `${scopeKey}:session-teaching-staff:${occurrenceId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/class-sessions/{occurrenceId}/teaching-staff',
          { headers, signal, params: { path: { occurrenceId } } },
        ),
      ),
  );
  const [replacing, setReplacing] = useState<string>();
  const items = staff.data?.items ?? [];
  if (!staff.data) return null;
  const leaving = items.find((item) => item.personId === replacing);
  return (
    <Panel title="Who teaches this session">
      <Stack gap="standard">
        {items.length ? (
          <ul className="workspace-list" aria-label="Teaching this session">
            {items.map((item) => (
              <li key={`${item.personId}:${item.role}`}>
                <strong>{item.name}</strong>
                {item.inPlaceOf ? (
                  <span>In place of {item.inPlaceOf}, this session only</span>
                ) : null}
                {open && item.canReplace ? (
                  <div className="action-row">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-expanded={replacing === item.personId}
                      onClick={() =>
                        setReplacing((current) =>
                          current === item.personId ? undefined : item.personId,
                        )
                      }
                    >
                      Find a substitute for {item.name}
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <Notice tone="attention">Nobody teaches this session yet.</Notice>
        )}
        {leaving && open ? (
          <SubstituteForm
            key={leaving.personId}
            occurrenceId={occurrenceId}
            leaving={leaving}
            refresh={[staff.refetch, onChanged]}
          />
        ) : null}
      </Stack>
    </Panel>
  );
}

function SubstituteForm({
  occurrenceId,
  leaving,
  refresh,
}: {
  occurrenceId: string;
  leaving: { personId: string; name: string };
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const mutation = useSdkMutation<string>();
  const [incomingId, setIncomingId] = useState('');
  const [reason, setReason] = useState('');
  const [acceptBusy, setAcceptBusy] = useState(false);
  const choices = useSdkQuery(
    `${scopeKey}:session-substitute-choices:${occurrenceId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/class-sessions/{occurrenceId}/substitute-choices',
          { headers, signal, params: { path: { occurrenceId } } },
        ),
      ),
  );
  const person = choices.data?.items.find(
    (item) => item.personId === incomingId,
  );
  const ready = person && reason.trim() && (!person.busy || acceptBusy);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || mutation.pending) return;
        const body = {
          outgoingId: leaving.personId,
          incomingId,
          reason: reason.trim(),
          ...(acceptBusy ? { acceptBusy } : {}),
        };
        void mutation.execute(
          async (substitutionId) =>
            unwrap(
              await client.POST(
                '/api/v1/class-sessions/{occurrenceId}/substitutions',
                {
                  headers,
                  params: { path: { occurrenceId } },
                  body: { substitutionId, ...body },
                },
              ),
            ).substitutionId,
          { intent: JSON.stringify(body), refresh },
        );
      }}
    >
      <Stack gap="standard">
        <p>
          The substitute gets this session only: its learners, attendance and
          activities. They do not get the class or its grades. Both of them are
          told.
        </p>
        {choices.error != null ? (
          <Notice tone="danger">
            The people who can teach could not be loaded.{' '}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void choices.refetch()}
            >
              Try again
            </Button>
          </Notice>
        ) : null}
        <Field label={`Who teaches in place of ${leaving.name}`} required>
          <Select
            value={incomingId}
            disabled={!choices.data}
            onChange={(event) => {
              setIncomingId(event.target.value);
              setAcceptBusy(false);
            }}
          >
            <option value="">
              {choices.loading ? 'Loading people' : 'Choose a person'}
            </option>
            {(choices.data?.items ?? []).map((item) => (
              <option key={item.personId} value={item.personId}>
                {item.name}
                {item.busy ? ' (booked at this time)' : ''}
              </option>
            ))}
          </Select>
        </Field>
        {choices.data && choices.data.items.length === 0 ? (
          <Notice tone="info">
            Nobody else in this program has a teaching role and a place on its
            staff that day.
          </Notice>
        ) : null}
        {choices.data && !choices.data.complete ? (
          <Notice tone="info">Only the first 200 people are listed.</Notice>
        ) : null}
        {person?.busy ? (
          <CheckboxField
            label={`${person.name} is booked for something else then. Go ahead anyway.`}
            checked={acceptBusy}
            onChange={(event) => setAcceptBusy(event.target.checked)}
          />
        ) : null}
        <Field
          label="Reason"
          required
          description="Kept in the record. Leave out health and family details."
        >
          <Input
            value={reason}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        <MutationNotice
          error={mutation.error}
          refreshError={mutation.refreshError}
          accepted={mutation.accepted ? 'The substitute is in place.' : null}
        />
        <Button type="submit" loading={mutation.pending} disabled={!ready}>
          Put the substitute in place
        </Button>
      </Stack>
    </form>
  );
}
