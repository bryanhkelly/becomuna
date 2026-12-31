import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { after, afterEach, test } from 'node:test';
import type { ReactNode } from 'react';
import type {
  ClassPlannedWork,
  CoursePlannedWork,
} from '../src/lib/planned-work.js';
import { installTestDom } from './dom.js';

const dom = installTestDom();
for (const name of ['sessionStorage', 'localStorage'] as const)
  Object.defineProperty(globalThis, name, {
    value: dom.window[name],
    configurable: true,
  });
// Vite supplies the API address at build time; tests run without Vite.
registerHooks({
  load: (url, context, next) =>
    /\/src\/lib\/config\.ts(?:\?|$)/.test(url)
      ? {
          format: 'module',
          shortCircuit: true,
          source:
            "export const webConfiguration = { apiBaseUrl: 'https://api.example' };",
        }
      : next(url, context),
});
const { cleanup, fireEvent, render, waitFor, within } =
  await import('@testing-library/react');
const { MemoryRouter } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider, useSession } = await import('../src/lib/session.js');
const { PlannedAssessments, PlannedAssignments } =
  await import('../src/components/class-planned-work.js');
const { CoursePlannedWorkPanels } =
  await import('../src/components/course-planned-work.js');
const { ClassResultSetup } =
  await import('../src/components/class-result-setup.js');
const { useClassPlannedWork } = await import('../src/lib/planned-work.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  dom.window.sessionStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const CLASS = '22222222-2222-4222-8222-222222222222';
const id = (digit: number) => `${digit}2345678-1234-4234-8234-123456789abc`;
const session = {
  credential: 'token',
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  actor: { personId: 'person' },
  context: { grantId: 'grant' },
  workspace: {
    state: 'resolved',
    organizationId: '11111111-1111-4111-8111-111111111111',
    operationIds: [],
    capabilities: [],
  },
};

// The worked example that curriculum authors start from, as the API gives it.
interface Question {
  prompt: string;
  kind: string;
  points: number;
  criteria?: string;
  choices?: { key: string; text: string }[];
  answer: unknown;
}
const example = JSON.parse(
  readFileSync(
    new URL(
      '../../../scripts/shcu/curriculum/example-air-quality/plan.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as {
  lessons: {
    title: string;
    assignments?: {
      title: string;
      instructions: string;
      points: number;
      gradeCategory: string;
      rubric: { title: string; description: string; points: number }[];
    }[];
    assessments?: {
      title: string;
      purpose: 'assessed';
      questions: Question[];
    }[];
  }[];
  courses: {
    grading: {
      method: 'weighted_categories';
      categories: { key: string; name: string; weight: number }[];
      bands: { label: string; minPercent: number }[];
    };
  }[];
};
const [read, make] = example.lessons;
const quiz = read!.assessments![0]!;
const task = make!.assignments![0]!;
const { bands, categories, method } = example.courses[0]!.grading;
const grading: NonNullable<ClassPlannedWork['grading']> = {
  settings: {
    method,
    categories: categories.map((category) => ({
      dropLowest: 0,
      kinds: [],
      ...category,
    })),
    missing: 'zero',
    missingPercent: null,
    missingGraceDays: 7,
    ungraded: 'block',
    undated: 'block',
  },
  bands,
};
const rubric = task.rubric.map((criterion) => ({
  ...criterion,
  points: `${criterion.points}`,
}));
const planned: ClassPlannedWork = {
  grading,
  gradingConfigured: false,
  assignments: [
    {
      assignmentId: id(1),
      lessonTitle: make!.title,
      title: task.title,
      instructions: task.instructions,
      points: '20',
      gradeCategory: task.gradeCategory,
      rubric,
      state: 'planned',
    },
  ],
  assessments: [
    {
      assessmentVersionId: id(2),
      lessonTitle: read!.title,
      title: quiz.title,
      purpose: quiz.purpose,
      points: '10',
      gradeCategory: null,
      questionCount: quiz.questions.length,
      administrationCount: 0,
    },
  ],
};

/** The application shows a page once it knows who is signed in. */
function SignedIn({ children }: { children: ReactNode }) {
  return useSession().session ? children : null;
}

/** A signed-in person whose requests these answers serve. */
function open(
  children: ReactNode,
  answer: (request: Request) => Response | Promise<Response>,
) {
  dom.window.sessionStorage.setItem('becomuna.app.token', 'token');
  globalThis.fetch = (input, init) => {
    const request = new Request(input, init);
    return Promise.resolve(
      new URL(request.url).pathname.endsWith('/auth/sessions/current')
        ? Response.json(session)
        : answer(request),
    );
  };
  return render(
    <MemoryRouter>
      <ApiContextProvider>
        <SessionProvider>
          <SignedIn>{children}</SignedIn>
        </SessionProvider>
      </ApiContextProvider>
    </MemoryRouter>,
  );
}

function Assignments({ onAdded }: { onAdded: () => void }) {
  const work = useClassPlannedWork(CLASS);
  return (
    <PlannedAssignments
      classId={CLASS}
      work={work}
      onAdded={() => Promise.resolve(onAdded())}
    />
  );
}

void test('a teacher adds an assignment the course plans, once', async () => {
  let state: 'planned' | 'draft' = 'planned';
  const sent: unknown[] = [];
  let reloaded = 0;
  const view = open(
    <Assignments onAdded={() => (reloaded += 1)} />,
    async (request) => {
      if (request.method === 'POST') {
        sent.push(await request.json());
        state = 'draft';
        return Response.json({ addedAssignmentIds: [id(1)] });
      }
      return Response.json({
        ...planned,
        assignments: planned.assignments.map((item) => ({ ...item, state })),
      });
    },
  );
  const row = (await view.findByText(task.title)).closest('li')!;
  assert.match(
    row.textContent,
    /20 points · Smoke-day plan · Rubric: 3 criteria/,
  );
  // The class has no grading rules yet, so the category would be lost.
  view.getByText(/Set the grading rules before\s+publishing/);
  fireEvent.click(view.getByRole('button', { name: `Add ${task.title}` }));
  await waitFor(() => within(view.container).getByText('Draft'));
  assert.deepEqual(sent, [{ assignmentIds: [id(1)] }]);
  assert.equal(reloaded, 1);
  assert.equal(view.queryByRole('button', { name: /^Add/ }), null);
});

void test('a refused addition says so and offers it again', async () => {
  const view = open(<Assignments onAdded={() => undefined} />, (request) =>
    request.method === 'POST'
      ? Response.json(
          { code: 'not_found', message: 'The class was not found.' },
          { status: 404 },
        )
      : Response.json(planned),
  );
  const button = { name: `Add ${task.title}` };
  fireEvent.click(await view.findByRole('button', button));
  await view.findByText('Changes were not saved.');
  await waitFor(() =>
    assert.equal(
      view.getByRole('button', button).hasAttribute('disabled'),
      false,
    ),
  );
});

void test('nothing is shown for a class whose course plans no work', async () => {
  let asked = 0;
  const view = open(<Assignments onAdded={() => undefined} />, () => {
    asked += 1;
    return Response.json({
      grading: null,
      gradingConfigured: false,
      assignments: [],
      assessments: [],
    });
  });
  await waitFor(() => assert.ok(asked));
  assert.equal(view.container.textContent, '');
});

void test('choosing a planned quiz carries its version and purpose', async () => {
  const chosen: unknown[] = [];
  function Assessments() {
    const work = useClassPlannedWork(CLASS);
    return (
      <PlannedAssessments
        work={work}
        chosen={undefined}
        onChoose={(form) => chosen.push(form)}
      />
    );
  }
  const view = open(<Assessments />, () => Response.json(planned));
  fireEvent.click(
    await view.findByRole('button', { name: `Choose ${quiz.title}` }),
  );
  view.getByText('10 points · Quizzes · 5 questions');
  assert.deepEqual(chosen, [
    {
      versionId: id(2),
      title: quiz.title,
      state: 'published',
      purpose: 'assessed',
    },
  ]);
});

void test('an author reads the questions, answers, rubric and grading', async () => {
  const course: CoursePlannedWork = {
    grading,
    lessons: [
      {
        lessonId: id(3),
        title: read!.title,
        assignments: [],
        assessments: [
          {
            title: quiz.title,
            purpose: quiz.purpose,
            points: '10',
            gradeCategory: null,
            questions: quiz.questions.map((asked) => ({
              prompt: asked.prompt,
              kind: asked.kind,
              instructions: null,
              options: asked.choices?.map(({ text }) => text) ?? [],
              answers: [asked.answer].flat().map(String),
              criteria: asked.criteria ?? null,
              explanation:
                asked.kind === 'numeric' ? 'The scale changes at 301.' : null,
              objectives: asked.kind === 'numeric' ? [1, 2] : [],
              points: `${asked.points}`,
            })),
          },
        ],
      },
      {
        lessonId: id(4),
        title: make!.title,
        assessments: [],
        assignments: [
          {
            title: task.title,
            instructions: task.instructions,
            points: '20',
            gradeCategory: task.gradeCategory,
            rubric,
          },
        ],
      },
    ],
  };
  const view = open(<CoursePlannedWorkPanels courseVersionId={id(5)} />, () =>
    Response.json(course),
  );
  for (const { prompt } of quiz.questions) await view.findByText(prompt);
  const shown = view.container.textContent;
  assert.match(shown, /ChoicesGreen, Yellow, Orange, Red/);
  assert.match(shown, /Answer301/);
  assert.match(
    shown,
    /Explanation, shown with a released resultThe scale changes at 301\./,
  );
  assert.match(shown, /Checks objectives1, 2/);
  assert.match(shown, /How to score it3 points: names one thing/);
  assert.match(shown, /Where we get the index \(5\)/);
  assert.match(shown, /Complete: 70 · Not yet: 0/);
  assert.match(shown, /Quizzes 40%, Smoke-day plan 60%/);
});

void test('saving the class result keeps its form and confirmation', async () => {
  let saved = false;
  let finishPlan = () => undefined as void;
  let plansAfterSaving = 0;
  const view = open(
    <ClassResultSetup classId={CLASS} onSaved={() => Promise.resolve()} />,
    async (request) => {
      if (request.method === 'POST') {
        saved = true;
        return Response.json({ checkpointId: id(3) });
      }
      const { pathname } = new URL(request.url);
      if (pathname.endsWith('/planned-work')) {
        if (saved) {
          plansAfterSaving += 1;
          await new Promise<void>((resolve) => (finishPlan = resolve));
        }
        return Response.json(planned);
      }
      if (pathname.endsWith('/class-result'))
        return Response.json({
          checkpointId: saved ? id(3) : null,
          title: saved ? 'Class result' : null,
          startsAt: saved ? '2026-12-01T09:00:00.000Z' : null,
          endsAt: saved ? '2026-12-20T09:00:00.000Z' : null,
          bands: saved ? grading.bands : [],
          settings: saved ? grading.settings : null,
          finalized: false,
          institutionManaged: false,
          defaultSettings: grading.settings,
          defaultsLocked: false,
        });
      return Response.json(
        { code: 'not_found', message: 'Not part of this test.' },
        { status: 404 },
      );
    },
  );
  const from = await view.findByLabelText(/^Count work due from/);
  fireEvent.change(from, { target: { value: '2026-12-01T09:00' } });
  fireEvent.change(view.getByLabelText(/^Count work due before/), {
    target: { value: '2026-12-20T09:00' },
  });
  fireEvent.click(view.getByRole('button', { name: 'Save class result' }));
  // The plan is read again after saving. The form stays while it is.
  await waitFor(() => assert.equal(plansAfterSaving, 1));
  assert.equal(from.isConnected, true);
  finishPlan();
  await view.findByText('Class result saved.');
  assert.equal(from.isConnected, true);
});
