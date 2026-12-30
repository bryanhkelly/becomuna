import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import { ClassroomActivityRelease } from '../src/components/classroom-activity-release.js';

const dom = installTestDom();
const { cleanup, fireEvent, render } = await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

void test('release is unavailable outside a running session or with invalid poll options', async () => {
  let releases = 0;
  const props = {
    running: false,
    pending: undefined,
    retryRelease: false,
    promptKind: 'poll' as const,
    promptTitle: 'Question',
    promptBody: 'Choose an answer',
    pollOptions: 'A',
    pollValid: false,
    setPromptKind: () => undefined,
    setPromptTitle: () => undefined,
    setPromptBody: () => undefined,
    setPollOptions: () => undefined,
    onRelease: () => {
      releases += 1;
    },
  };
  const view = render(<ClassroomActivityRelease {...props} />);
  const button = () =>
    view.getByRole('button', { name: 'Release question' }) as HTMLButtonElement;
  await view.findByRole('button', { name: 'Release question' });
  assert.equal(button().disabled, true);
  view.rerender(<ClassroomActivityRelease {...props} running />);
  assert.equal(button().disabled, true);
  view.rerender(
    <ClassroomActivityRelease
      {...props}
      running
      pollValid
      pollOptions={'A\nB'}
    />,
  );
  assert.equal(button().disabled, false);
  fireEvent.click(button());
  assert.equal(releases, 1);
  view.rerender(
    <ClassroomActivityRelease {...props} running pollValid retryRelease />,
  );
  const title = view.getByRole('textbox', {
    name: /activity title/i,
  }) as HTMLInputElement;
  assert.equal(title.disabled, true);
  assert.ok(view.getByRole('button', { name: 'Retry release' }));
});
