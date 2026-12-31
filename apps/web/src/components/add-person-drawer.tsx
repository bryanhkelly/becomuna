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
  Textarea,
} from '@becomuna/brentwood';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import {
  SAVE_TO_CONTACTS,
  addPersonContact,
  addPersonErrors,
  emptyAddPersonDraft,
  type AddPersonDraft,
  type ContactDraft,
} from '../lib/my-people-presentation.js';
import {
  automaticRoleScope,
  nextRoleDraft,
  onlyScopeId,
  roleScopeChoices,
  type RoleScopeKind,
} from '../lib/organization-structure.js';
import { useOrganizationStructure } from '../lib/use-organization-structure.js';
import { readableCode } from '../lib/person-record.js';
import {
  applicationUrl,
  staffInvitationDelivery,
  staffInvitationMessage,
} from '../lib/share.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { ScopeSelector } from './record-selectors.js';
import { CopyTextButton, NativeShareButton } from './share-actions.js';
import { errorProp } from '../lib/error-message.js';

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

type Invitation = {
  invitationExpiresAt: string;
  roleCode: string;
  email: string;
  invitationCode: string;
  emailDelivery: Parameters<typeof staffInvitationDelivery>[0];
};

type Organization = { organizationId: string; name: string };

/**
 * Adds a person from the People page. The reader enters who the person is,
 * then chooses where to save them: in My contacts, which only the reader
 * sees, or in an organization they may invite into, with a role.
 */
export function AddPersonDrawer({
  open,
  organizations,
  contactPending,
  contactError,
  onSaveContact,
  onInvited,
  onClose,
}: {
  open: boolean;
  /** Organizations the reader may invite into. */
  organizations: readonly Organization[];
  contactPending: boolean;
  contactError: unknown;
  /** Saves the contact; resolves true once it is saved. */
  onSaveContact: (draft: ContactDraft, contactId: string) => Promise<boolean>;
  /** The organization's people changed; reload lists that show them. */
  onInvited: () => void;
  onClose: () => void;
}) {
  const { client } = useScopedSdk();
  const [typed, setDraft] = useState<AddPersonDraft>(emptyAddPersonDraft);
  const [submitted, setSubmitted] = useState(false);
  const [invitation, setInvitation] = useState<{
    result: Invitation;
    organization: Organization;
  }>();
  const ids = useRef<
    | {
        personId: string;
        accountId: string;
        grantId: string;
        contactId: string;
      }
    | undefined
  >(undefined);
  // One id per person being added, so a retried save cannot add them twice.
  const newContactId = useRef(crypto.randomUUID());
  const invite = useSdkMutation<Invitation>();
  function restart() {
    setDraft(emptyAddPersonDraft);
    setSubmitted(false);
    setInvitation(undefined);
    ids.current = undefined;
    newContactId.current = crypto.randomUUID();
    invite.reset();
  }
  useEffect(() => {
    if (open) restart();
    // Each opening starts a new person.
  }, [open]);

  const target = organizations.find(
    (organization) => organization.organizationId === typed.saveTo,
  );
  const structure = useOrganizationStructure(target?.organizationId).data;
  // With one site and one operation the role applies everywhere it can, and
  // the form does not ask where.
  const automatic =
    target && typed.roleCode
      ? automaticRoleScope(typed.roleCode, structure)
      : undefined;
  const draft: AddPersonDraft = automatic ? { ...typed, ...automatic } : typed;
  const places = roleScopeChoices(draft.roleCode, structure);
  const toContacts = target === undefined;
  const pending = invite.pending || contactPending;
  const errors = addPersonErrors({
    ...draft,
    saveTo: toContacts ? SAVE_TO_CONTACTS : draft.saveTo,
  });
  const shown = submitted ? errors : {};
  const update = (next: Partial<AddPersonDraft>) => {
    if (pending) return;
    setDraft((current) => ({ ...current, ...next }));
    invite.reset();
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length > 0) return;
    if (!target) {
      if (await onSaveContact(addPersonContact(draft), newContactId.current))
        onClose();
      return;
    }
    const organizationId = target.organizationId;
    const headers = { 'x-becomuna-organization': organizationId };
    ids.current ??= {
      personId: crypto.randomUUID(),
      accountId: crypto.randomUUID(),
      grantId: crypto.randomUUID(),
      contactId: crypto.randomUUID(),
    };
    const generated = ids.current;
    const email = draft.email.trim().toLowerCase();
    const result = await invite.execute(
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
              )} in ${target.name}. Give them a role from the organization's People page instead.`,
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
                scopeKind: draft.scopeKind as RoleScopeKind,
                scopeId: draft.scopeId,
                emailInvitation: true,
              },
            },
          ),
        );
      },
      { intent: `invite:${organizationId}:${email}` },
    );
    if (result) {
      setInvitation({ result, organization: target });
      onInvited();
    }
  }

  const failure = target ? invite.error : contactError;
  return (
    <Drawer
      title="Add a person"
      description="Enter who they are, then choose where to save them."
      open={open}
      pending={pending}
      onClose={onClose}
    >
      {invitation ? (
        <InvitationShared
          invitation={invitation.result}
          organizationName={invitation.organization.name}
          onAnother={restart}
          onDone={onClose}
        />
      ) : (
        <form
          id="add-person-form"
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
            <Field
              label="Last name"
              required={!toContacts}
              {...errorProp(shown.familyName)}
            >
              <Input
                value={draft.familyName}
                maxLength={120}
                autoComplete="off"
                onChange={(event) => update({ familyName: event.target.value })}
              />
            </Field>
            <Field
              label="Email"
              required={!toContacts}
              {...(toContacts
                ? {}
                : {
                    description:
                      'They accept the invitation by signing in with this address.',
                  })}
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
            {toContacts && (
              <>
                <Field label="Phone" {...errorProp(shown.phone)}>
                  <Input
                    type="tel"
                    value={draft.phone}
                    maxLength={40}
                    autoComplete="off"
                    onChange={(event) => update({ phone: event.target.value })}
                  />
                </Field>
                <Field
                  label="Organization"
                  description="Where they work or belong, in your own words."
                >
                  <Input
                    value={draft.organization}
                    maxLength={200}
                    autoComplete="off"
                    onChange={(event) =>
                      update({ organization: event.target.value })
                    }
                  />
                </Field>
                <Field label="Notes">
                  <Textarea
                    value={draft.notes}
                    maxLength={2000}
                    rows={3}
                    onChange={(event) => update({ notes: event.target.value })}
                  />
                </Field>
              </>
            )}
            <Field
              label="Save to"
              description={
                toContacts
                  ? 'Only you see your contacts. They are not shared with any organization.'
                  : `They are invited to ${target.name} and get the role once they accept.`
              }
            >
              <Select
                value={toContacts ? SAVE_TO_CONTACTS : draft.saveTo}
                onChange={(event) =>
                  update({
                    saveTo: event.target.value,
                    scopeKind: 'organization',
                    scopeId:
                      event.target.value === SAVE_TO_CONTACTS
                        ? ''
                        : event.target.value,
                  })
                }
              >
                <option value={SAVE_TO_CONTACTS}>My contacts</option>
                {organizations.map((organization) => (
                  <option
                    key={organization.organizationId}
                    value={organization.organizationId}
                  >
                    {organization.name}
                  </option>
                ))}
              </Select>
            </Field>
            {target && (
              <>
                <Field label="Role" required {...errorProp(shown.roleCode)}>
                  <Select
                    value={draft.roleCode}
                    onChange={(event) => {
                      update(
                        nextRoleDraft(
                          draft,
                          { ...draft, roleCode: event.target.value },
                          structure,
                          target.organizationId,
                        ),
                      );
                    }}
                  >
                    <option value="">Choose a role</option>
                    {roleCodes.map((code) => (
                      <option key={code} value={code}>
                        {readableCode(code)}
                      </option>
                    ))}
                  </Select>
                </Field>
                {!automatic && draft.roleCode && (
                  <Field
                    label="Where the role applies"
                    required
                    {...errorProp(shown.scopeKind)}
                  >
                    <Select
                      value={draft.scopeKind}
                      onChange={(event) =>
                        update(
                          nextRoleDraft(
                            draft,
                            { ...draft, scopeKind: event.target.value },
                            structure,
                            target.organizationId,
                          ),
                        )
                      }
                    >
                      {places.map((kind) => (
                        <option key={kind.value} value={kind.value}>
                          {kind.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                {!automatic &&
                  draft.scopeKind !== 'organization' &&
                  onlyScopeId(draft.scopeKind, structure) === '' && (
                    <Field
                      label={
                        places.find((kind) => kind.value === draft.scopeKind)
                          ?.label ?? 'Record'
                      }
                      required
                      {...errorProp(shown.scopeId)}
                    >
                      <ScopeSelector
                        id="add-person-scope"
                        required
                        disabled={pending}
                        organizationId={target.organizationId}
                        scopeKind={draft.scopeKind}
                        value={draft.scopeId}
                        onChange={(scopeId) => update({ scopeId })}
                      />
                    </Field>
                  )}
              </>
            )}
            {failure != null && (
              <Notice tone="danger">
                {`${target ? 'The invitation was not sent.' : 'The contact was not saved.'} ${requestErrorMessage(failure, 'Check the details and try again.')}`}
              </Notice>
            )}
            <ActionFooter layout="dialog">
              <Button variant="secondary" disabled={pending} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {target ? 'Send invitation' : 'Save to My contacts'}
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
      <Notice tone="success">{`${invitation.email} is invited to ${organizationName}.`}</Notice>
      <p>
        {staffInvitationDelivery(invitation.emailDelivery, invitation.email)} It
        expires {expires}. <code>{invitation.invitationCode}</code>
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
          Add someone else
        </Button>
        <Button onClick={onDone}>Done</Button>
      </ActionFooter>
    </Stack>
  );
}
