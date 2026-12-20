import {
  ActionFooter,
  Button,
  Drawer,
  Field,
  Inline,
  Input,
  Notice,
  Select,
  Stack,
} from '@becomuna/brentwood';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { readableCode } from '../lib/person-record.js';
import { applicationUrl, staffInvitationMessage } from '../lib/share.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { ScopeSelector } from './record-selectors.js';
import { CopyTextButton, NativeShareButton } from './share-actions.js';

const roleCodes = [
  'teacher',
  'registrar',
  'room_facilitator',
  'site_leader',
  'learner',
  'guardian',
  'partner_administrator',
] as const;
type InviteRole = (typeof roleCodes)[number];

const scopeKinds = [
  { value: 'organization', label: 'Whole organization' },
  { value: 'operation', label: 'Program operation' },
  { value: 'site', label: 'Site' },
  { value: 'network', label: 'Network' },
  { value: 'class', label: 'Class' },
] as const;
type ScopeKind = (typeof scopeKinds)[number]['value'];

type Draft = {
  givenName: string;
  familyName: string;
  email: string;
  roleCode: string;
  scopeKind: ScopeKind;
  scopeId: string;
};

type Invitation = {
  invitationExpiresAt: string;
  roleCode: string;
  email: string;
  invitationCode: string;
};

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function inviteDraftErrors(draft: Draft) {
  const errors: Partial<Record<keyof Draft, string>> = {};
  if (!draft.givenName.trim()) errors.givenName = 'Enter a first name.';
  if (!draft.familyName.trim()) errors.familyName = 'Enter a last name.';
  if (!draft.email.trim()) errors.email = 'Enter an email address.';
  else if (!EMAIL.test(draft.email.trim()))
    errors.email = 'Enter an email address like name@example.org.';
  if (!draft.roleCode) errors.roleCode = 'Choose a role.';
  if (!draft.scopeId) errors.scopeId = 'Choose where the role applies.';
  return errors;
}

/**
 * Invites someone into one of the reader's organizations with a role, beside
 * the People page rather than on the organization's own administration page.
 */
export function InviteDrawer({
  organization,
  onClose,
}: {
  /** The organization being invited into; the drawer is closed without one. */
  organization: { organizationId: string; name: string } | undefined;
  onClose: () => void;
}) {
  const { client } = useScopedSdk();
  const organizationId = organization?.organizationId ?? '';
  const blank = (): Draft => ({
    givenName: '',
    familyName: '',
    email: '',
    roleCode: '',
    scopeKind: 'organization',
    scopeId: organizationId,
  });
  const [draft, setDraft] = useState<Draft>(blank);
  const [submitted, setSubmitted] = useState(false);
  const [invitation, setInvitation] = useState<Invitation>();
  const ids = useRef<
    | {
        personId: string;
        accountId: string;
        grantId: string;
        contactId: string;
      }
    | undefined
  >(undefined);
  const command = useSdkMutation<Invitation>();
  useEffect(() => {
    setDraft(blank());
    setSubmitted(false);
    setInvitation(undefined);
    ids.current = undefined;
    command.reset();
    // A new organization starts a new invitation.
  }, [organizationId]);

  const errors = inviteDraftErrors(draft);
  const shown = submitted ? errors : {};
  const update = (next: Partial<Draft>) => {
    if (command.pending) return;
    setDraft((current) => ({ ...current, ...next }));
    command.reset();
  };
  const headers = { 'x-becomuna-organization': organizationId };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length > 0 || !organization) return;
    ids.current ??= {
      personId: crypto.randomUUID(),
      accountId: crypto.randomUUID(),
      grantId: crypto.randomUUID(),
      contactId: crypto.randomUUID(),
    };
    const generated = ids.current;
    const email = draft.email.trim().toLowerCase();
    const result = await command.execute(
      async (assignmentId) => {
        const matches = unwrap(
          await client.GET(
            '/api/v1/organizations/{organizationId}/person-matches',
            {
              headers,
              params: { path: { organizationId }, query: { email } },
            },
          ),
        ).items.filter(
          (person) =>
            person.established && person.personId !== generated.personId,
        );
        if (matches.length)
          throw new Error(
            `This email already belongs to ${matches
              .map((person) => `${person.givenName} ${person.familyName}`)
              .join(
                ', ',
              )} in ${organization.name}. Give them a role from the organization's People page instead.`,
          );
        return unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/invitations',
            {
              headers,
              params: { path: { organizationId } },
              body: {
                assignmentId,
                ...generated,
                givenName: draft.givenName.trim(),
                familyName: draft.familyName.trim(),
                email,
                roleCode: draft.roleCode as InviteRole,
                scopeKind: draft.scopeKind,
                scopeId: draft.scopeId,
              },
            },
          ),
        );
      },
      { intent: `invite:${organizationId}:${email}` },
    );
    if (result) setInvitation(result);
  }

  function inviteAnother() {
    setDraft(blank());
    setSubmitted(false);
    setInvitation(undefined);
    ids.current = undefined;
    command.reset();
  }

  const name = organization?.name ?? '';
  return (
    <Drawer
      title={`Invite to ${name}`}
      description="They receive a role here once they accept the invitation."
      open={organization !== undefined}
      pending={command.pending}
      onClose={onClose}
    >
      {invitation ? (
        <InvitationShared
          invitation={invitation}
          organizationName={name}
          onAnother={inviteAnother}
          onDone={onClose}
        />
      ) : (
        <form
          id="invite-form"
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          <Stack gap="standard">
            <Field label="First name" required {...errorProp(shown.givenName)}>
              <Input
                value={draft.givenName}
                maxLength={120}
                autoComplete="off"
                onChange={(event) => update({ givenName: event.target.value })}
              />
            </Field>
            <Field label="Last name" required {...errorProp(shown.familyName)}>
              <Input
                value={draft.familyName}
                maxLength={120}
                autoComplete="off"
                onChange={(event) => update({ familyName: event.target.value })}
              />
            </Field>
            <Field
              label="Email"
              required
              description="They accept the invitation by signing in with this address."
              {...errorProp(shown.email)}
            >
              <Input
                type="email"
                value={draft.email}
                maxLength={254}
                autoComplete="off"
                onChange={(event) => update({ email: event.target.value })}
              />
            </Field>
            <Field label="Role" required {...errorProp(shown.roleCode)}>
              <Select
                value={draft.roleCode}
                onChange={(event) => update({ roleCode: event.target.value })}
              >
                <option value="">Choose a role</option>
                {roleCodes.map((code) => (
                  <option key={code} value={code}>
                    {readableCode(code)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Where the role applies" required>
              <Select
                value={draft.scopeKind}
                onChange={(event) => {
                  const scopeKind = event.target.value as ScopeKind;
                  update({
                    scopeKind,
                    scopeId: scopeKind === 'organization' ? organizationId : '',
                  });
                }}
              >
                {scopeKinds.map((kind) => (
                  <option key={kind.value} value={kind.value}>
                    {kind.label}
                  </option>
                ))}
              </Select>
            </Field>
            {draft.scopeKind !== 'organization' && (
              <Field
                label={
                  scopeKinds.find((kind) => kind.value === draft.scopeKind)
                    ?.label ?? 'Record'
                }
                required
                {...errorProp(shown.scopeId)}
              >
                <ScopeSelector
                  id="invite-scope"
                  required
                  disabled={command.pending}
                  organizationId={organizationId}
                  scopeKind={draft.scopeKind}
                  value={draft.scopeId}
                  onChange={(scopeId) => update({ scopeId })}
                />
              </Field>
            )}
            {command.error != null && (
              <Notice tone="danger">
                {`The invitation was not sent. ${requestErrorMessage(command.error, 'Check the details and try again.')}`}
              </Notice>
            )}
            <ActionFooter layout="dialog">
              <Button
                variant="secondary"
                disabled={command.pending}
                onClick={onClose}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={command.pending}>
                Send invitation
              </Button>
            </ActionFooter>
          </Stack>
        </form>
      )}
    </Drawer>
  );
}

function InvitationShared({
  invitation,
  organizationName,
  onAnother,
  onDone,
}: {
  invitation: Invitation;
  organizationName: string;
  onAnother: () => void;
  onDone: () => void;
}) {
  const expires = formatDateTime(invitation.invitationExpiresAt);
  const message = staffInvitationMessage({
    organizationName,
    role: invitation.roleCode.replaceAll('_', ' '),
    email: invitation.email,
    code: invitation.invitationCode,
    expiresAt: expires,
    signInUrl: applicationUrl('/'),
  });
  return (
    <Stack gap="standard">
      <Notice tone="success">{`Invitation created for ${invitation.email}.`}</Notice>
      <p>
        Share this private code with {invitation.email} only. It expires{' '}
        {expires}. <code>{invitation.invitationCode}</code>
      </p>
      <Inline gap="compact">
        <CopyTextButton
          text={invitation.invitationCode}
          label="Copy invitation code"
          manualLabel="Invitation code to copy manually"
        />
        <CopyTextButton
          text={message}
          label="Copy invitation message"
          manualLabel="Invitation message to copy manually"
        />
        <NativeShareButton
          label="Share invitation…"
          content={{
            title: `Invitation to ${organizationName}`,
            text: message,
          }}
        />
      </Inline>
      <ActionFooter layout="dialog">
        <Button variant="secondary" onClick={onAnother}>
          Invite someone else
        </Button>
        <Button onClick={onDone}>Done</Button>
      </ActionFooter>
    </Stack>
  );
}

function errorProp(message: string | undefined) {
  return message ? { error: message } : {};
}
