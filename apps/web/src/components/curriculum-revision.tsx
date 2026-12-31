import { Button, Drawer, Notice, QueryState, Stack } from '@becomuna/brentwood';
import { useRef } from 'react';
import { unwrap } from '../lib/api.js';
import {
  parseCurriculumUnits,
  startingUnits,
} from '../lib/curriculum-input.js';
import { queryView } from '../lib/page-state.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CurriculumStructureEditor } from './curriculum-structure-editor.js';
import { formText, OperationForm } from './operation-form.js';

interface CourseVersion {
  courseVersionId: string;
  revision: number;
}

const reasons = {
  imported:
    'This course came from an imported plan. Import the next revision of that plan, and the new version is made from it.',
  draft: 'A new version of this course is already being written.',
  later_version:
    'This course has a later version. Start the next one from that.',
  no_code:
    'This course has no code, so a new version cannot be numbered. Create the course again with a code.',
} as const;

function RevisionForm({
  version,
  refresh,
  onWriteLessons,
}: {
  version: CourseVersion;
  refresh: readonly (() => Promise<void>)[];
  onWriteLessons: (version: CourseVersion) => void;
}) {
  const { client, headers, operationId, scopeKey } = useScopedSdk();
  const { courseVersionId } = version;
  const query = useOptionalSdkQuery(
    true,
    `${scopeKey}:course-version-outline:${courseVersionId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/curriculum/versions/{courseVersionId}/outline',
          { headers, signal, params: { path: { courseVersionId } } },
        ),
      ),
  );
  // Once the draft is made the reason is that it exists; the form stays.
  const started = useRef(false);
  const outline = query.data;
  const blocked = started.current ? null : outline?.blockedBy;
  return (
    <QueryState
      state={queryView(query, 'Loading this version.')}
      onRetry={() => void query.refetch()}
    >
      {!outline ? null : blocked ? (
        <Notice tone="info">{reasons[blocked]}</Notice>
      ) : (
        <Stack>
          <Notice tone="info">
            Lessons and activities you keep bring along their guides,
            instructions and files. What you remove here stays in version{' '}
            {version.revision}.
          </Notice>
          <OperationForm
            compact
            draftKey={courseVersionId}
            fields={[
              {
                name: 'title',
                label: 'Course title',
                required: true,
                initialValue: outline.title,
                validate: (value) =>
                  formText(value).trim().length > 300
                    ? 'Use 300 characters or fewer.'
                    : undefined,
              },
              {
                name: 'units',
                label: 'Units, lessons and activities',
                required: true,
                initialValue: JSON.stringify(startingUnits(outline.units)),
                renderControl: ({ id, value, onChange, disabled }) => (
                  <CurriculumStructureEditor
                    id={id}
                    value={String(value)}
                    onChange={onChange}
                    disabled={disabled}
                    keepsFiles
                  />
                ),
              },
            ]}
            submitLabel="Start the draft"
            successLabel="The new version is a draft."
            refresh={refresh}
            onSuccess={() => {
              started.current = true;
            }}
            renderResult={(draft: CourseVersion) => (
              <Stack>
                <p>
                  Write its lessons, then have someone review it. Classes stay
                  on the version they use now.
                </p>
                <div>
                  <Button type="button" onClick={() => onWriteLessons(draft)}>
                    Write lessons
                  </Button>
                </div>
              </Stack>
            )}
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/curriculum/versions/{courseVersionId}/revisions',
                  {
                    headers,
                    params: { path: { courseVersionId } },
                    body: {
                      operationId,
                      title: formText(values['title']).trim(),
                      units: parseCurriculumUnits(formText(values['units'])),
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  },
                ),
              )
            }
          />
        </Stack>
      )}
    </QueryState>
  );
}

/** Starts the next version of a published course that was written by hand. */
export function CurriculumRevisionDrawer({
  version,
  onClose,
  refresh,
  onWriteLessons,
}: {
  version: CourseVersion | null;
  onClose: () => void;
  refresh: readonly (() => Promise<void>)[];
  onWriteLessons: (version: CourseVersion) => void;
}) {
  return (
    <Drawer
      open={version !== null}
      size="wide"
      title="Start a new version"
      description="Change the course for classes that start later."
      onClose={onClose}
    >
      {version ? (
        <RevisionForm
          key={version.courseVersionId}
          version={version}
          refresh={refresh}
          onWriteLessons={onWriteLessons}
        />
      ) : null}
    </Drawer>
  );
}
