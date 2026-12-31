import {
  Button,
  Drawer,
  Field,
  Inline,
  Input,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  Select,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { withTimeThere } from '../lib/calendar-span.js';
import { formatDateTimeRange } from '../lib/format.js';
import { useClassCurriculum, useLessonContent } from '../lib/lesson-content.js';
import {
  planFromLesson,
  planParts,
  teachingOrder,
  useLessonPlans,
  type LessonPlan,
  type LessonPlanText,
  type SessionPlan,
} from '../lib/lesson-plans.js';
import { confirmLeave } from '../lib/unsaved-changes.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { CollectionState } from './collection-state.js';
import { MutationNotice } from './mutation-notice.js';
import { formText, OperationForm } from './operation-form.js';
import { WritingHelp } from './writing-help.js';

type Open =
  | { kind: 'session'; occurrenceId: string }
  | { kind: 'plan'; lessonPlanId: string }
  | { kind: 'write'; from?: LessonPlan; copy?: boolean };

const shownPast = 10;

/** Plans for the sessions of a class, and the library they come from. */
export function ClassLessonPlans({ classId }: { classId: string }) {
  const { plans, sessions } = useLessonPlans(classId);
  const [now] = useState(() => Date.now());
  const [open, setOpen] = useState<Open>();
  const [search, setSearch] = useState('');
  const [allPast, setAllPast] = useState(false);
  const every = plans.data?.items ?? [];
  const byId = new Map(every.map((item) => [item.lessonPlanId, item]));
  const library = every
    .filter((item) => !item.removed)
    .sort((a, b) => a.title.localeCompare(b.title));
  const wanted = search.trim().toLocaleLowerCase();
  const found = library.filter((item) =>
    `${item.title} ${item.goals} ${item.authorName}`
      .toLocaleLowerCase()
      .includes(wanted),
  );
  const { next, past } = teachingOrder(sessions.data?.items ?? [], now);
  const session =
    open?.kind === 'session'
      ? sessions.data?.items.find(
          (item) => item.occurrenceId === open.occurrenceId,
        )
      : undefined;
  const plan = open?.kind === 'plan' ? byId.get(open.lessonPlanId) : undefined;
  const close = () => confirmLeave(() => setOpen(undefined));
  const title =
    open?.kind === 'write'
      ? open.from && !open.copy
        ? 'Change the plan'
        : 'Write a plan'
      : (plan?.title ?? session?.title ?? 'Session');

  const row = (item: SessionPlan) => {
    const used = item.lessonPlanId ? byId.get(item.lessonPlanId) : undefined;
    const taught = Date.parse(item.endsAt) < now;
    return (
      <RecordRow
        key={item.occurrenceId}
        title={item.title ?? 'Class session'}
        onOpen={() =>
          setOpen({ kind: 'session', occurrenceId: item.occurrenceId })
        }
        detail={withTimeThere(
          formatDateTimeRange(item.startsAt, item.endsAt),
          item.startsAt,
          item.endsAt,
          item.timezone,
        )}
        status={
          item.lessonPlanId ? (
            <StatusBadge tone="success">{used?.title ?? 'Planned'}</StatusBadge>
          ) : taught ? undefined : (
            <StatusBadge>No plan yet</StatusBadge>
          )
        }
      >
        {item.reflection ? <p>{item.reflection}</p> : null}
      </RecordRow>
    );
  };

  return (
    <Stack>
      <Panel
        title="Sessions"
        description="Choose a plan for each session, and note afterwards how it went."
      >
        <CollectionState
          query={{ ...sessions, loading: sessions.loading && !sessions.data }}
          itemCount={sessions.data?.items.length ?? 0}
          loadingLabel="Loading sessions."
          emptyLabel="This class has no sessions"
          emptyDescription="You can still write plans below and use them in any class you teach."
          incompleteLabel="The class has more sessions than are shown here."
        >
          <RecordList
            label="Still to teach"
            headingLevel="h3"
            presentation="plain"
            empty="No session is left to teach."
          >
            {next.map(row)}
          </RecordList>
          {past.length ? (
            <RecordList
              label="Already taught"
              headingLevel="h3"
              presentation="plain"
            >
              {(allPast ? past : past.slice(0, shownPast)).map(row)}
            </RecordList>
          ) : null}
          {!allPast && past.length > shownPast ? (
            <Button variant="secondary" onClick={() => setAllPast(true)}>
              Show all {past.length} sessions already taught
            </Button>
          ) : null}
        </CollectionState>
      </Panel>

      <Panel
        title="Lesson plans"
        description="Your own plans and those your colleagues share. Use them in any class you teach here."
      >
        <Inline>
          <Button onClick={() => setOpen({ kind: 'write' })}>
            Write a plan
          </Button>
        </Inline>
        {library.length > 5 ? (
          <Field label="Find a plan">
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </Field>
        ) : null}
        <CollectionState
          query={{ ...plans, loading: plans.loading && !plans.data }}
          itemCount={library.length}
          loadingLabel="Loading lesson plans."
          emptyLabel="No lesson plans yet"
          incompleteLabel="There are more plans than are shown here."
        >
          <RecordList
            label="Lesson plans"
            presentation="plain"
            empty="No plan matches."
          >
            {found.map((item) => (
              <RecordRow
                key={item.lessonPlanId}
                title={item.title}
                onOpen={() =>
                  setOpen({ kind: 'plan', lessonPlanId: item.lessonPlanId })
                }
                detail={planFacts(item)}
                status={
                  item.shared && item.mine ? (
                    <StatusBadge>Shared</StatusBadge>
                  ) : undefined
                }
              />
            ))}
          </RecordList>
        </CollectionState>
      </Panel>

      <Drawer
        title={title}
        open={Boolean(session ?? plan ?? open?.kind === 'write')}
        size="wide"
        onClose={close}
      >
        {session ? (
          <SessionPlanForm
            key={session.occurrenceId}
            classId={classId}
            session={session}
            plan={
              session.lessonPlanId ? byId.get(session.lessonPlanId) : undefined
            }
            library={library}
            refresh={[sessions.refetch, plans.refetch]}
          />
        ) : plan ? (
          <PlanReader
            classId={classId}
            plan={plan}
            refresh={plans.refetch}
            onRemoved={() => setOpen(undefined)}
            onWrite={(copy) => setOpen({ kind: 'write', from: plan, copy })}
          />
        ) : open?.kind === 'write' ? (
          <PlanForm
            classId={classId}
            from={open.from}
            copy={open.copy ?? false}
            refresh={plans.refetch}
            onSaved={(lessonPlanId) => setOpen({ kind: 'plan', lessonPlanId })}
          />
        ) : null}
      </Drawer>
    </Stack>
  );
}

const planFacts = (plan: LessonPlan) =>
  [
    ...(plan.minutes ? [`${plan.minutes} minutes`] : []),
    plan.mine ? 'Yours' : plan.authorName,
    ...(plan.sessionCount
      ? [
          `Used in ${plan.sessionCount} ${plan.sessionCount === 1 ? 'session' : 'sessions'}`,
        ]
      : []),
  ].join(' · ');

function PlanText({ plan }: { plan: LessonPlan }) {
  return (
    <Stack>
      <p>{planFacts(plan)}</p>
      {planParts.map(([part, label]) =>
        plan[part] ? (
          <section key={part}>
            <h3>{label}</h3>
            <p className="prompt-block">{plan[part]}</p>
          </section>
        ) : null,
      )}
    </Stack>
  );
}

function PlanReader({
  classId,
  plan,
  refresh,
  onRemoved,
  onWrite,
}: {
  classId: string;
  plan: LessonPlan;
  refresh: () => Promise<void>;
  onRemoved: () => void;
  onWrite: (copy: boolean) => void;
}) {
  const { client, headers } = useScopedSdk();
  const mutation = useSdkMutation<unknown>();
  const confirmation = useBrentwoodConfirmation();
  const { lessonPlanId } = plan;
  async function remove() {
    if (
      !(await confirmation.ask(
        `Remove "${plan.title}"? Sessions that use it keep it.`,
      ))
    ) {
      return;
    }
    const result = await mutation.execute(
      async () =>
        unwrap(
          await client.DELETE(
            '/api/v1/classes/{classId}/lesson-plans/{lessonPlanId}',
            { headers, params: { path: { classId, lessonPlanId } } },
          ),
        ),
      {
        intent: `remove-lesson-plan:${lessonPlanId}`,
        refresh: [refresh],
      },
    );
    if (result !== undefined) onRemoved();
  }
  return (
    <Stack>
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
      <Inline>
        {plan.mine ? (
          <Button variant="secondary" onClick={() => onWrite(false)}>
            Change
          </Button>
        ) : null}
        <Button variant="secondary" onClick={() => onWrite(true)}>
          Make a copy
        </Button>
        {plan.mine ? (
          <Button
            variant="secondary"
            disabled={mutation.pending}
            onClick={() => void remove()}
          >
            Remove
          </Button>
        ) : null}
      </Inline>
      <PlanText plan={plan} />
    </Stack>
  );
}

function PlanForm({
  classId,
  from,
  copy,
  refresh,
  onSaved,
}: {
  classId: string;
  from: LessonPlan | undefined;
  copy: boolean;
  refresh: () => Promise<void>;
  onSaved: (lessonPlanId: string) => void;
}) {
  const { client, headers, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId;
  const curriculum = useClassCurriculum(classId);
  const content = useLessonContent(
    from ? undefined : curriculum.data?.courseVersionId,
  );
  const lessons = content.data?.items ?? [];
  const changing = from && !copy ? from : undefined;
  return (
    <OperationForm
      draftKey={from ? `${from.lessonPlanId}:${copy}` : 'new'}
      before={({ update, pending }) =>
        lessons.length ? (
          <Field
            label="Start from a lesson"
            description="Fills the title, goals and steps from the class curriculum. Replaces what is there."
          >
            <Select
              defaultValue=""
              disabled={pending}
              onChange={(event) => {
                const lesson = lessons.find(
                  (item) => item.lessonId === event.target.value,
                );
                if (!lesson) return;
                for (const [name, value] of Object.entries(
                  planFromLesson(lesson),
                ))
                  update(name, value);
              }}
            >
              <option value="">Choose a lesson</option>
              {lessons.map((item) => (
                <option key={item.lessonId} value={item.lessonId}>
                  {item.unitTitle}: {item.title}
                </option>
              ))}
            </Select>
          </Field>
        ) : null
      }
      after={({ values, update, pending }) =>
        organizationId ? (
          <WritingHelp
            organizationId={organizationId}
            target={{ kind: 'lesson_plan', subjectId: classId }}
            disabled={pending}
            context={{ title: formText(values['title']) }}
            notePlaceholder="Active listening for adults new to leading groups, 45 minutes"
            parts={planParts.map(([name, label]) => ({
              name,
              label,
              text: formText(values[name]),
              use: (text) => update(name, text),
              // Notes for some learners may be about one of them.
              stays: name === 'support' || name === 'stretch',
            }))}
          />
        ) : null
      }
      fields={[
        {
          name: 'title',
          label: 'Title',
          required: true,
          initialValue: from
            ? copy
              ? `${from.title} (copy)`
              : from.title
            : '',
          validate: (value) =>
            formText(value).trim().length > 200
              ? 'Use 200 characters or fewer.'
              : undefined,
        },
        {
          name: 'minutes',
          label: 'Minutes',
          type: 'number',
          initialValue: from?.minutes ?? '',
          validate: (value) => {
            if (formText(value) === '') return undefined;
            const minutes = Number(value);
            return Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440
              ? undefined
              : 'Use a whole number of minutes, up to one day.';
          },
        },
        ...planParts.map(([name, label]) => ({
          name,
          label,
          type: 'textarea' as const,
          initialValue: from?.[name] ?? '',
          validate: (value: unknown) =>
            formText(value).length > 10_000
              ? 'Use 10,000 characters or fewer.'
              : undefined,
        })),
        {
          name: 'shared',
          label: 'Share with the teachers here',
          type: 'checkbox',
          description:
            'They can read it, use it and copy it. Only you can change it. Leave out anything about a learner.',
          initialValue: changing?.shared ?? false,
        },
      ]}
      submitLabel="Save plan"
      successLabel="Plan saved."
      refresh={[refresh]}
      onSuccess={(saved: { lessonPlanId: string }) =>
        onSaved(saved.lessonPlanId)
      }
      onSubmit={async (values) => {
        const minutes = formText(values.minutes);
        const body: LessonPlanText = {
          title: formText(values.title).trim(),
          minutes: minutes ? Number(minutes) : null,
          goals: formText(values.goals),
          steps: formText(values.steps),
          materials: formText(values.materials),
          support: formText(values.support),
          stretch: formText(values.stretch),
          shared: values.shared === true,
        };
        return changing
          ? unwrap(
              await client.PUT(
                '/api/v1/classes/{classId}/lesson-plans/{lessonPlanId}',
                {
                  headers,
                  params: {
                    path: { classId, lessonPlanId: changing.lessonPlanId },
                  },
                  body: { ...body, expectedRevision: changing.revision },
                },
              ),
            )
          : unwrap(
              await client.POST('/api/v1/classes/{classId}/lesson-plans', {
                headers,
                params: { path: { classId } },
                body: { ...body, idempotencyKey: values.idempotencyKey },
              }),
            );
      }}
    />
  );
}

function SessionPlanForm({
  classId,
  session,
  plan,
  library,
  refresh,
}: {
  classId: string;
  session: SessionPlan;
  plan: LessonPlan | undefined;
  library: readonly LessonPlan[];
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const { occurrenceId } = session;
  const choices =
    plan && !library.includes(plan) ? [plan, ...library] : library;
  return (
    <Stack>
      {library.length === 0 && !plan ? (
        <Notice tone="info">
          Write a lesson plan first. You can then choose it here.
        </Notice>
      ) : null}
      <OperationForm
        compact
        draftKey={`${occurrenceId}:${session.lessonPlanId ?? ''}`}
        fields={[
          {
            name: 'lessonPlanId',
            label: 'Lesson plan',
            type: 'select',
            initialValue: session.lessonPlanId ?? '',
            options: [
              { value: '', label: 'No plan' },
              ...choices.map((item) => ({
                value: item.lessonPlanId,
                label: item.title,
              })),
            ],
          },
          {
            name: 'reflection',
            label: 'How it went',
            type: 'textarea',
            description:
              'What to keep and what to change next time. Every teacher of this class can read it.',
            initialValue: session.reflection ?? '',
            validate: (value) =>
              formText(value).length > 4000
                ? 'Use 4,000 characters or fewer.'
                : undefined,
          },
        ]}
        submitLabel="Save"
        successLabel="Saved."
        refresh={refresh}
        onSubmit={async (values) => {
          const chosen = formText(values.lessonPlanId) || null;
          const reflection = formText(values.reflection).trim() || null;
          return unwrap(
            await client.PUT(
              '/api/v1/classes/{classId}/sessions/{occurrenceId}/lesson-plan',
              {
                headers,
                params: { path: { classId, occurrenceId } },
                // Only what changed, so two teachers do not undo each other.
                body: {
                  ...(chosen !== session.lessonPlanId ||
                  reflection === session.reflection
                    ? { lessonPlanId: chosen }
                    : {}),
                  ...(reflection !== session.reflection ? { reflection } : {}),
                },
              },
            ),
          );
        }}
      />
      {plan ? <PlanText plan={plan} /> : null}
    </Stack>
  );
}
