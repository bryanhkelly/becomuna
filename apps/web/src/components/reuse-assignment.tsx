import {
  Button,
  Field,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  Select,
  Stack,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { staffAssignmentsKey } from '../lib/class-grade-queries.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { useTeachingClasses } from '../lib/teaching-classes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { CollectionState } from './collection-state.js';
import { MutationNotice } from './mutation-notice.js';

/** Another class the person teaches; nothing when there is none. */
export function OtherClassField({
  classId,
  value,
  disabled,
  description,
  onChange,
}: {
  classId: string;
  value: string;
  disabled?: boolean;
  description: string;
  onChange: (classId: string) => void;
}) {
  const teaching = useTeachingClasses();
  const classes = (teaching.data?.items ?? []).filter(
    (item) => item.id !== classId,
  );
  if (teaching.error != null && !teaching.data)
    return (
      <Notice tone="attention">
        Your other classes could not be loaded. Reload to try again.
      </Notice>
    );
  if (!classes.length) return null;
  return (
    <Field
      label="Another class you teach"
      description={
        teaching.data?.complete === false
          ? `${description} Only your first classes are listed.`
          : description
      }
    >
      <Select
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Choose a class</option>
        {classes.map((item) => (
          <option key={item.id} value={item.id}>
            {item.title}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/** Starts a draft here from an assignment of another class. */
export function ReuseAssignment({
  classId,
  onAdded,
}: {
  classId: string;
  /** Called once the draft is in the class's list. */
  onAdded: (assignmentId: string) => Promise<void>;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const teaching = useTeachingClasses();
  const [source, setSource] = useState('');
  const adding = useSdkMutation<{ assignmentId: string }>();
  const assignments = useOptionalSdkQuery(
    source !== '',
    staffAssignmentsKey(scopeKey, source),
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/staff-assignments', {
              headers,
              signal,
              params: {
                path: { classId: source },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  const items = (assignments.data?.items ?? []).filter(
    (item) => item.state !== 'withdrawn',
  );
  // Nothing to choose from: one class, or the list is still on its way.
  if (
    teaching.error == null &&
    !teaching.data?.items.some((item) => item.id !== classId)
  )
    return null;
  const add = (item: (typeof items)[number]) =>
    void adding
      .execute(
        async (idempotencyKey) =>
          unwrap(
            await client.POST('/api/v1/classes/{classId}/assignments', {
              headers,
              params: { path: { classId } },
              body: {
                title: item.title,
                instructions: item.instructions,
                dueAt: null,
                idempotencyKey,
              },
            }),
          ),
        { intent: `reuse-assignment:${item.assignmentId}` },
      )
      .then((added) => added && onAdded(added.assignmentId));
  return (
    <Panel
      title="Use an assignment again"
      description="Copies the title and instructions into a draft here. Add its files, due date and points before you publish it. The other class keeps its own."
    >
      <Stack>
        <OtherClassField
          classId={classId}
          value={source}
          disabled={adding.pending}
          description="Its assignments appear below."
          onChange={setSource}
        />
        <MutationNotice
          error={adding.error}
          refreshError={adding.refreshError}
        />
        {source ? (
          <CollectionState
            query={{
              ...assignments,
              loading: assignments.loading && !assignments.data,
            }}
            itemCount={items.length}
            loadingLabel="Loading assignments."
            emptyLabel="That class has no assignments"
            incompleteLabel="That class has more assignments than are shown here."
          >
            <RecordList
              label="Assignments of the other class"
              presentation="plain"
            >
              {items.map((item) => (
                <RecordRow
                  key={item.assignmentId}
                  title={item.title}
                  detail={
                    item.files.length
                      ? `${item.files.length} ${item.files.length === 1 ? 'file' : 'files'} to add again`
                      : ''
                  }
                  actions={
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`Use ${item.title} here`}
                      disabled={adding.pending}
                      onClick={() => add(item)}
                    >
                      Use here
                    </Button>
                  }
                />
              ))}
            </RecordList>
          </CollectionState>
        ) : null}
      </Stack>
    </Panel>
  );
}
