import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';

installTestDom();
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
const { AssessmentResultView } =
  await import('../src/components/class-assessment-results.js');
const { CourseAbout } = await import('../src/components/course-about.js');
const { cleanup, fireEvent, render } = await import('@testing-library/react');
afterEach(cleanup);

void test('a learner opens a released result and reads why an answer is right, in the language of the course', () => {
  const view = render(
    <AssessmentResultView
      language="es"
      result={{
        attemptId: 'one',
        title: 'Lee el aire',
        purpose: 'assessed',
        points: '2.000000',
        maxPoints: '4.000000',
        releasedAt: '2026-12-31T12:00:00.000Z',
        questions: [
          {
            position: 1,
            prompt: {
              text: '¿Qué color?',
              responseKind: 'single-choice',
              options: [
                { id: 'a', label: 'Verde' },
                { id: 'b', label: 'Rojo' },
              ],
            },
            response: { value: 'b' },
            points: '2.000000',
            maxPoints: '4.000000',
            explanation: 'Rojo empieza en 151.',
          },
        ],
      }}
    />,
  );
  assert.ok(view.getByText(/^2 of 4 points\./));
  assert.equal(view.queryByText('¿Qué color?'), null);
  fireEvent.click(
    view.getByRole('button', { name: 'Show questions of Lee el aire' }),
  );
  assert.equal(view.getByText('¿Qué color?').lang, 'es');
  assert.ok(view.getByText('Rojo'));
  assert.equal(view.getByText('Rojo empieza en 151.').lang, 'es');
});

void test('a course says whom it is for only where its author did', () => {
  const nothing = {
    language: 'en',
    description: null,
    audience: null,
    prerequisites: null,
    minutes: null,
    recommendedCredits: null,
    aiAssisted: null,
  };
  const view = render(<CourseAbout course={nothing} />);
  assert.match(view.container.textContent, /LanguageEnglish$/);
  view.rerender(
    <CourseAbout
      course={{
        ...nothing,
        language: 'es',
        audience: 'Adults',
        minutes: 600,
        aiAssisted: true,
      }}
    />,
  );
  assert.match(
    view.container.textContent,
    /LanguageSpanishForAdultsEstimated time10 hoursWritten with AIYes$/,
  );
});
