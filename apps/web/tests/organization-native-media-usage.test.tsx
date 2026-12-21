import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import {
  OrganizationNativeMediaUsage,
  type NativeMediaUsage,
} from '../src/components/organization-native-media-usage.js';

const dom = installTestDom();
const { cleanup, fireEvent, render } = await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

const base: NativeMediaUsage = {
  periodStart: '2026-12-01T00:00:00Z',
  periodEnd: '2027-01-01T00:00:00Z',
  usedMinutes: 850,
  monthlyParticipantMinutes: null,
  state: 'none',
  revision: 0,
};

void test('a manager sets a monthly limit', () => {
  const caps: (number | null)[] = [];
  const view = render(
    <OrganizationNativeMediaUsage
      usage={base}
      pending={false}
      onSetCap={(cap) => caps.push(cap)}
    />,
  );
  assert.ok(view.getByText('No limit'));
  const save = view.getByRole('button', { name: 'Save limit' });
  assert.equal((save as HTMLButtonElement).disabled, true);
  fireEvent.change(
    view.getByRole('spinbutton', {
      name: 'Monthly limit in participant minutes',
    }),
    { target: { value: '1000' } },
  );
  fireEvent.click(save);
  assert.deepEqual(caps, [1000]);
  assert.equal(view.queryByRole('button', { name: 'Remove limit' }), null);
});

void test('the warning and the reached limit are explained; the limit can be removed', () => {
  const caps: (number | null)[] = [];
  const warning = render(
    <OrganizationNativeMediaUsage
      usage={{ ...base, monthlyParticipantMinutes: 1000, state: 'warning' }}
      pending={false}
      onSetCap={(cap) => caps.push(cap)}
    />,
  );
  assert.ok(warning.getByText(/at least 80%/));
  fireEvent.click(warning.getByRole('button', { name: 'Remove limit' }));
  assert.deepEqual(caps, [null]);
  cleanup();
  const reached = render(
    <OrganizationNativeMediaUsage
      usage={{ ...base, monthlyParticipantMinutes: 800, state: 'reached' }}
      pending={false}
      onSetCap={() => {}}
    />,
  );
  assert.ok(reached.getByText(/Nobody new can join/));
});
