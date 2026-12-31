import {
  ActionDialog,
  Button,
  Field,
  Inline,
  Input,
  SavedViewPicker,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import {
  currentFilters,
  sameFilters,
  withFilters,
  type SavedView,
  type SavedViewList,
} from '../lib/saved-view-filters.js';
import { useSavedViews } from '../lib/saved-views.js';
import { useUrlParams } from '../lib/url-state.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

/**
 * A person's own saved views of one list: the filters in the address, under a
 * name. Opening one only changes the address, so the list reads again with
 * whatever the person may see now.
 */
export function SavedViews({
  list,
  onOpen,
}: {
  list: SavedViewList;
  /** For a page that also keeps filters outside the address. */
  onOpen?: (filters: Readonly<Record<string, string>>) => void;
}) {
  const [params, updateParams] = useUrlParams();
  const { available, items, refresh, save, remove } = useSavedViews();
  const command = useSdkMutation<unknown>();
  const [editing, setEditing] = useState<SavedView>();
  const views = items?.filter((view) => view.list === list) ?? [];
  const filters = currentFilters(list, params);
  const current = views.find((view) => sameFilters(view.filters, filters));
  const savable = !current && Object.keys(filters).length > 0;
  if (!available || !items || (!views.length && !savable)) return null;

  const existing = views.some((view) => view.viewId === editing?.viewId);
  const name = editing?.name.trim() ?? '';
  const taken = views.some(
    (view) =>
      view.viewId !== editing?.viewId &&
      view.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
  );
  const edit = (view: SavedView) => {
    command.reset();
    setEditing(view);
  };
  const open = (next: Readonly<Record<string, string>>) => {
    updateParams((address) => withFilters(list, address, next));
    onOpen?.(next);
  };
  const run = (work: () => Promise<unknown>, intent: string) =>
    void command.execute(work, {
      intent,
      onAccepted: () => setEditing(undefined),
      refresh: [refresh],
    });

  return (
    <>
      <SavedViewPicker
        views={views.map((view) => ({
          id: view.viewId,
          label: view.name,
          editable: true,
        }))}
        value={current?.viewId ?? ''}
        onChange={(id) =>
          open(views.find((view) => view.viewId === id)?.filters ?? {})
        }
        {...(savable
          ? {
              onSave: () =>
                edit({ viewId: crypto.randomUUID(), list, name: '', filters }),
            }
          : {})}
        onEdit={() => current && edit(current)}
      />
      <ActionDialog
        open={Boolean(editing)}
        title={existing ? 'Rename or remove this view' : 'Save this view'}
        description="Only you can see your saved views. A view keeps your filters, not search words or what the list shows."
        confirmLabel={existing ? 'Save name' : 'Save view'}
        pending={command.pending}
        confirmDisabled={!name || taken}
        onConfirm={() => {
          if (editing)
            run(
              () => save({ ...editing, name }),
              JSON.stringify(['save', editing.viewId, name]),
            );
        }}
        onClose={() => {
          if (!command.pending) setEditing(undefined);
        }}
      >
        <Stack>
          <Field
            label="Name"
            {...(taken
              ? { error: 'You already have a view with this name.' }
              : {})}
          >
            <Input
              value={editing?.name ?? ''}
              maxLength={60}
              disabled={command.pending}
              onChange={(event) =>
                editing && setEditing({ ...editing, name: event.target.value })
              }
            />
          </Field>
          {existing && editing ? (
            <Inline>
              <Button
                type="button"
                variant="outline"
                disabled={command.pending}
                onClick={() =>
                  run(() => remove(editing.viewId), `remove:${editing.viewId}`)
                }
              >
                Remove this view
              </Button>
            </Inline>
          ) : null}
          <MutationNotice error={command.error} refreshError={undefined} />
        </Stack>
      </ActionDialog>
    </>
  );
}
