import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import { ClassroomRunControls } from '../src/components/classroom-run-controls.js';

const dom = installTestDom();
const { cleanup, fireEvent, render } = await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

void test('run controls reflect available actions and cannot finish an unavailable run', () => {
  let opened = 0;
  let finished = 0;
  const props = {
    hasRun: false,
    running: false,
    retryOpen: false,
    retryFinish: false,
    onOpen: () => {
      opened += 1;
    },
    onFinish: () => {
      finished += 1;
    },
  };
  const view = render(<ClassroomRunControls {...props} />);
  assert.equal(
    (view.getByRole('button', { name: 'Finish run' }) as HTMLButtonElement)
      .disabled,
    true,
  );
  fireEvent.click(view.getByRole('button', { name: 'Finish run' }));
  assert.equal(finished, 0);
  fireEvent.click(view.getByRole('button', { name: 'Open run' }));
  assert.equal(opened, 1);
  view.rerender(<ClassroomRunControls {...props} hasRun running />);
  assert.equal(
    (view.getByRole('button', { name: 'Open run' }) as HTMLButtonElement)
      .disabled,
    true,
  );
  fireEvent.click(view.getByRole('button', { name: 'Finish run' }));
  assert.equal(finished, 1);
  view.rerender(<ClassroomRunControls {...props} retryOpen pending="open" />);
  assert.equal(
    (view.getByRole('button', { name: 'Retry open run' }) as HTMLButtonElement)
      .disabled,
    true,
  );
});
