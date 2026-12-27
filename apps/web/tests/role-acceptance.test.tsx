import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import {
  RoleAcceptanceScreen,
  type OfferedRole,
} from '../src/components/role-acceptance-screen.js';
import {
  clearDeferredRoleAcceptance,
  deferRoleAcceptance,
  roleAcceptanceDeferred,
} from '../src/lib/role-acceptance.js';

const dom = installTestDom();
Object.defineProperty(globalThis, 'sessionStorage', {
  value: dom.window.sessionStorage,
  configurable: true,
});
const { cleanup, fireEvent, render, waitFor } =
  await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

const teacher: OfferedRole = {
  assignmentId: 'a',
  roleName: 'Teacher',
  organizationId: 'o1',
  organizationName: 'Harbor School',
};
const registrar: OfferedRole = {
  assignmentId: 'b',
  roleName: 'Registrar',
  organizationId: 'o2',
  organizationName: 'Hill School',
};

function screen(
  roles: OfferedRole[],
  onAccept: (role: OfferedRole) => Promise<unknown> = () => Promise.resolve(),
) {
  const calls: string[] = [];
  const view = render(
    <RoleAcceptanceScreen
      givenName="Ada"
      roles={roles}
      onAccept={(role) => {
        calls.push('accept ' + role.assignmentId);
        return onAccept(role);
      }}
      onEnter={(role) => {
        calls.push('enter ' + role.organizationId);
        return Promise.resolve();
      }}
      onDefer={() => calls.push('defer')}
      onSignOut={() => calls.push('sign out')}
    />,
  );
  return { calls, view };
}

void test('nothing is accepted until the person accepts, then the workspace opens', async () => {
  const { calls, view } = screen([teacher]);
  assert.ok(view.getByRole('heading', { name: 'Welcome, Ada' }));
  assert.deepEqual(calls, []);
  fireEvent.click(
    view.getByRole('button', { name: 'Accept Teacher at Harbor School' }),
  );
  await waitFor(() => assert.deepEqual(calls, ['accept a', 'enter o1']));
});

void test('every offered role is presented before the workspace opens', async () => {
  const { calls, view } = screen([teacher, registrar]);
  fireEvent.click(view.getByRole('button', { name: /^Accept Teacher/ }));
  await waitFor(() =>
    assert.equal(view.queryByRole('button', { name: /^Accept Teacher/ }), null),
  );
  assert.deepEqual(calls, ['accept a']);
  await waitFor(() =>
    assert.equal(
      (
        view.getByRole('button', {
          name: /^Accept Registrar/,
        }) as HTMLButtonElement
      ).disabled,
      false,
    ),
  );
  fireEvent.click(view.getByRole('button', { name: /^Accept Registrar/ }));
  await waitFor(() =>
    assert.deepEqual(calls, ['accept a', 'accept b', 'enter o2']),
  );
});

void test('a refused acceptance keeps the screen and explains it', async () => {
  const { calls, view } = screen([teacher], () =>
    Promise.reject(new Error('Try later')),
  );
  fireEvent.click(view.getByRole('button', { name: /^Accept Teacher/ }));
  await waitFor(() => assert.ok(view.getByText(/Changes were not saved/)));
  assert.deepEqual(calls, ['accept a']);
});

void test('a role can be left for later without accepting it', () => {
  const { calls, view } = screen([teacher]);
  fireEvent.click(view.getByRole('button', { name: 'Not now' }));
  assert.deepEqual(calls, ['defer']);
});

void test('a deferral covers only the roles shown and ends at sign-out', () => {
  deferRoleAcceptance(['b', 'a']);
  assert.equal(roleAcceptanceDeferred(['a', 'b']), true);
  assert.equal(roleAcceptanceDeferred(['a', 'b', 'c']), false);
  clearDeferredRoleAcceptance();
  assert.equal(roleAcceptanceDeferred(['a', 'b']), false);
});
