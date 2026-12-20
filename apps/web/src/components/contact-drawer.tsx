import {
  ActionFooter,
  Button,
  Drawer,
  Field,
  Input,
  Notice,
  Stack,
  Textarea,
} from '@becomuna/brentwood';
import { useEffect, useState, type FormEvent } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';
import {
  contactDraftErrors,
  emptyContactDraft,
  type ContactDraft,
} from '../lib/my-people-presentation.js';

/**
 * Adds or edits one of the reader's own contacts. The contact is private to
 * them: it is not a person on the platform and appears in no directory.
 */
export function ContactDrawer({
  open,
  editing,
  initial,
  pending,
  error,
  onSave,
  onDelete,
  onClose,
}: {
  open: boolean;
  /** True when changing a saved contact; it can then also be deleted. */
  editing: boolean;
  initial: ContactDraft | undefined;
  pending: boolean;
  error: unknown;
  onSave: (draft: ContactDraft) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<ContactDraft>(
    initial ?? emptyContactDraft,
  );
  const [submitted, setSubmitted] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  useEffect(() => {
    if (open) {
      setDraft(initial ?? emptyContactDraft);
      setSubmitted(false);
      setConfirmingDelete(false);
    }
  }, [open, initial]);
  const errors = contactDraftErrors(draft);
  const shown = submitted ? errors : {};
  const update = (key: keyof ContactDraft) => (value: string) =>
    setDraft((current) => ({ ...current, [key]: value }));

  function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length === 0) onSave(draft);
  }

  return (
    <Drawer
      title={editing ? 'Edit contact' : 'Add to My contacts'}
      description="Only you see your contacts. They are not shared with any organization."
      open={open}
      pending={pending}
      onClose={onClose}
    >
      <form id="contact-form" onSubmit={submit} noValidate>
        <Stack gap="standard">
          <Field label="Name" required {...errorProp(shown.name)}>
            <Input
              value={draft.name}
              maxLength={120}
              autoComplete="off"
              onChange={(event) => update('name')(event.target.value)}
            />
          </Field>
          <Field label="Email" {...errorProp(shown.email)}>
            <Input
              type="email"
              value={draft.email}
              maxLength={254}
              autoComplete="off"
              onChange={(event) => update('email')(event.target.value)}
            />
          </Field>
          <Field label="Phone" {...errorProp(shown.phone)}>
            <Input
              type="tel"
              value={draft.phone}
              maxLength={40}
              autoComplete="off"
              onChange={(event) => update('phone')(event.target.value)}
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
              onChange={(event) => update('organization')(event.target.value)}
            />
          </Field>
          <Field label="Notes">
            <Textarea
              value={draft.notes}
              maxLength={2000}
              rows={4}
              onChange={(event) => update('notes')(event.target.value)}
            />
          </Field>
          {error != null && (
            <Notice tone="danger">
              {`The contact was not saved. ${requestErrorMessage(error, 'Check the details and try again.')}`}
            </Notice>
          )}
          {confirmingDelete && (
            <Notice tone="attention">
              <Stack gap="compact">
                <span>{`Delete ${draft.name || 'this contact'}? This cannot be undone.`}</span>
                <span>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={pending}
                    onClick={onDelete}
                  >
                    Delete contact
                  </Button>{' '}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => setConfirmingDelete(false)}
                  >
                    Keep contact
                  </Button>
                </span>
              </Stack>
            </Notice>
          )}
          <ActionFooter layout="dialog">
            {editing && !confirmingDelete && (
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() => setConfirmingDelete(true)}
              >
                Delete
              </Button>
            )}
            <Button variant="secondary" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {editing ? 'Save contact' : 'Add contact'}
            </Button>
          </ActionFooter>
        </Stack>
      </form>
    </Drawer>
  );
}

function errorProp(message: string | undefined) {
  return message ? { error: message } : {};
}
