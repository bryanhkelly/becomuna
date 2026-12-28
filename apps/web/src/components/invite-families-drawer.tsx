import {
  ActionFooter,
  Button,
  Drawer,
  Field,
  Notice,
  RecordList,
  RecordRow,
  Select,
  Stack,
  StatusBadge,
  Textarea,
} from '@becomuna/brentwood';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';
import { unwrap } from '../lib/api.js';
import { errorProp } from '../lib/error-message.js';
import {
  parseFamilyInvitees,
  type FamilyInvitee,
} from '../lib/family-invitations.js';
import { formatDateTime } from '../lib/format.js';
import { applicationUrl, staffInvitationMessage } from '../lib/share.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CopyTextButton } from './share-actions.js';

type Outcome = FamilyInvitee &
  (
    | { state: 'invited'; message: string; emailAccepted: boolean }
    | { state: 'known' }
    | { state: 'failed'; reason: string }
  );
type Ids = Record<
  'assignmentId' | 'personId' | 'accountId' | 'grantId' | 'contactId',
  string
>;

/** Invites many parents or guardians to one organization, one after another. */
export function InviteFamiliesDrawer({
  open,
  organizations,
  onInvited,
  onClose,
}: {
  open: boolean;
  /** Organizations the reader may invite into. */
  organizations: readonly { organizationId: string; name: string }[];
  onInvited: () => void;
  onClose: () => void;
}) {
  const { client } = useScopedSdk();
  const [chosen, setChosen] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [remaining, setRemaining] = useState(0);
  // The same person keeps the same ids, so trying again never invites twice.
  const ids = useRef(new Map<string, Ids>());
  useEffect(() => {
    if (!open) return;
    setText('');
    setError(undefined);
    setOutcomes([]);
    ids.current = new Map();
  }, [open]);
  const organization =
    organizations.find((item) => item.organizationId === chosen) ??
    organizations[0];
  const pending = remaining > 0;
  const failed = outcomes.filter((item) => item.state === 'failed');
  const messages = outcomes.flatMap((item) =>
    item.state === 'invited' && !item.emailAccepted
      ? [`To: ${item.email}\n${item.message}`]
      : [],
  );

  async function inviteOne(
    organizationId: string,
    name: string,
    person: FamilyInvitee,
  ): Promise<Outcome> {
    const headers = { 'x-becomuna-organization': organizationId };
    const key = `${organizationId}:${person.email}`;
    const generated = ids.current.get(key) ?? {
      assignmentId: crypto.randomUUID(),
      personId: crypto.randomUUID(),
      accountId: crypto.randomUUID(),
      grantId: crypto.randomUUID(),
      contactId: crypto.randomUUID(),
    };
    ids.current.set(key, generated);
    try {
      const matches = unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/person-matches',
          {
            headers,
            params: {
              path: { organizationId },
              query: { email: person.email },
            },
          },
        ),
      ).items;
      if (
        matches.some(
          (match) => match.established && match.personId !== generated.personId,
        )
      )
        return { ...person, state: 'known' };
      const invitation = unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/invitations',
          {
            headers,
            params: { path: { organizationId } },
            body: {
              ...generated,
              ...person,
              roleCode: 'guardian',
              scopeKind: 'organization',
              scopeId: organizationId,
              emailInvitation: true,
            },
          },
        ),
      );
      return {
        ...person,
        state: 'invited',
        emailAccepted: invitation.emailDelivery === 'accepted',
        message: staffInvitationMessage({
          organizationName: name,
          role: 'guardian',
          email: invitation.email,
          code: invitation.invitationCode,
          expiresAt: formatDateTime(invitation.invitationExpiresAt),
          signInUrl: applicationUrl('/'),
        }),
      };
    } catch (cause) {
      return {
        ...person,
        state: 'failed',
        reason: requestErrorMessage(cause, 'Try again.'),
      };
    }
  }

  async function invite(people: readonly FamilyInvitee[]) {
    if (!organization || pending) return;
    const kept = outcomes.filter((item) => item.state !== 'failed');
    const done: Outcome[] = [];
    for (const [index, person] of people.entries()) {
      setRemaining(people.length - index);
      done.push(
        await inviteOne(organization.organizationId, organization.name, person),
      );
      setOutcomes([...kept, ...done]);
    }
    setRemaining(0);
    onInvited();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = parseFamilyInvitees(text);
    if ('error' in parsed) {
      setError(parsed.error);
      return;
    }
    setError(undefined);
    void invite(parsed.people);
  }

  return (
    <Drawer
      title="Invite families"
      description="Invite many parents or guardians at once. Each gets a private code by email when available. Copy a message if email cannot be submitted."
      open={open}
      pending={pending}
      onClose={onClose}
    >
      {outcomes.length || pending ? (
        <Stack>
          {pending ? (
            <Notice tone="info">
              Inviting. {remaining} left. Keep this open until it finishes.
            </Notice>
          ) : messages.length ? (
            <Notice tone="attention">
              Copy the messages before you close this: the codes are not shown
              again. Email acceptance was not confirmed for these invitations.
            </Notice>
          ) : null}
          <RecordList label="Invitations" presentation="plain">
            {outcomes.map((item) => (
              <RecordRow
                key={item.email}
                title={`${item.givenName} ${item.familyName}`}
                context={item.email}
                detail={
                  item.state === 'failed'
                    ? item.reason
                    : item.state === 'known'
                      ? "Already here. Give them the guardian role from the organization's People page."
                      : undefined
                }
                status={
                  <StatusBadge
                    tone={
                      item.state === 'invited'
                        ? 'success'
                        : item.state === 'known'
                          ? 'neutral'
                          : 'danger'
                    }
                  >
                    {item.state === 'invited'
                      ? item.emailAccepted
                        ? 'Email accepted'
                        : 'Copy to send'
                      : item.state === 'known'
                        ? 'Not invited'
                        : 'Failed'}
                  </StatusBadge>
                }
                actions={
                  item.state === 'invited' && !item.emailAccepted ? (
                    <CopyTextButton
                      text={item.message}
                      label="Copy message"
                      manualLabel={`Message for ${item.email}`}
                    />
                  ) : undefined
                }
              />
            ))}
          </RecordList>
          <ActionFooter layout="dialog">
            {failed.length ? (
              <Button
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  void invite(
                    failed.map(({ givenName, familyName, email }) => ({
                      givenName,
                      familyName,
                      email,
                    })),
                  )
                }
              >
                Try the failed ones again
              </Button>
            ) : null}
            {messages.length && !pending ? (
              <CopyTextButton
                text={messages.join('\n\n')}
                label="Copy all messages"
                manualLabel="All invitation messages"
              />
            ) : null}
            <Button type="button" disabled={pending} onClick={onClose}>
              Done
            </Button>
          </ActionFooter>
        </Stack>
      ) : (
        <form onSubmit={submit} noValidate>
          <Stack>
            {organizations.length > 1 ? (
              <Field label="Organization">
                <Select
                  value={organization?.organizationId ?? ''}
                  onChange={(event) => setChosen(event.target.value)}
                >
                  {organizations.map((item) => (
                    <option
                      key={item.organizationId}
                      value={item.organizationId}
                    >
                      {item.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <Field
              label="Parents and guardians"
              required
              description="One on each line: first name, last name, email. You can paste three columns from a spreadsheet."
              {...errorProp(error)}
            >
              <Textarea
                rows={10}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            </Field>
            <ActionFooter layout="dialog">
              <Button type="button" variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit">Invite families</Button>
            </ActionFooter>
          </Stack>
        </form>
      )}
    </Drawer>
  );
}
