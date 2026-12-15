import {
  Button,
  Field,
  Input,
  Notice,
  Select,
} from '@becomuna/brentwood';
import { useRef, useState } from 'react';
import { requestId, unwrap } from '../lib/api.js';
import { MutationNotice } from './mutation-notice.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

type PresenceAction = 'check_in' | 'check_out';

export function SupervisionLearnerPresence({ blockId }: { blockId: string }) {
  const { client, headers } = useScopedSdk();
  const mutation = useSdkMutation<string>();
  const [enrollmentId, setEnrollmentId] = useState('');
  const [presenceId, setPresenceId] = useState('');
  const [action, setAction] = useState<PresenceAction>('check_in');
  const busy = useRef(false);

  async function submit() {
    const enrollment = enrollmentId.trim();
    const presence = presenceId.trim() || requestId();
    if (!enrollment) return;
    if (busy.current) return;
    busy.current = true;
    const path =
      action === 'check_in'
        ? '/api/v1/supervision-blocks/{blockId}/presence/check-in'
        : '/api/v1/supervision-blocks/{blockId}/presence/check-out';
    try {
      await mutation.execute(
        async () => {
          const result = unwrap(
            await client.POST(path, {
              headers,
              params: { path: { blockId } },
              body: { enrollmentId: enrollment, presenceId: presence },
            }),
          );
          return `Presence ${result.presenceId} is ${result.state}.`;
        },
        {
          onAccepted: () => {
            if (action === 'check_in') {
              setPresenceId(presence);
            }
          },
        },
      );
    } finally {
      busy.current = false;
    }
  }

  return (
    <div className="page-stack">
      <Notice tone="info">
        Learner room presence is separate from staff duty check-in, session
        attendance, and authorized pickup.
      </Notice>
      <Field label="Presence action">
        <Select
          value={action}
          onChange={(event) =>
            setAction(event.target.value as PresenceAction)
          }
        >
          <option value="check_in">Check learner into room</option>
          <option value="check_out">Check learner out of room</option>
        </Select>
      </Field>
      <Field label="Enrollment ID">
        <Input
          value={enrollmentId}
          required
          onChange={(event) => setEnrollmentId(event.target.value)}
        />
      </Field>
      <Field label="Presence ID">
        <Input
          value={presenceId}
          required={action === 'check_out'}
          placeholder={
            action === 'check_in'
              ? 'Optional — minted when blank'
              : 'From check-in receipt'
          }
          onChange={(event) => setPresenceId(event.target.value)}
        />
      </Field>
      <Button
        type="button"
        size="sm"
        variant={action === 'check_out' ? 'outline' : 'default'}
        loading={mutation.pending}
        disabled={!enrollmentId.trim() || (action === 'check_out' && !presenceId.trim())}
        onClick={() => void submit()}
      >
        {action === 'check_in' ? 'Record check-in' : 'Record check-out'}
      </Button>
      {mutation.result ? <small>{mutation.result}</small> : null}
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
    </div>
  );
}