import assert from 'node:assert/strict';
import test from 'node:test';
import {
  defaultDeviceAppearance,
  readDeviceAppearance,
  writeDeviceAppearance,
} from '../src/lib/device-appearance.js';

void test('appearance persists for one account without inheriting another account’s choices', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
  const saved = { theme: 'dark', density: 'compact' } as const;
  assert.equal(writeDeviceAppearance(storage, 'account-a', saved), true);
  assert.deepEqual(readDeviceAppearance(storage, 'account-a'), saved);
  assert.deepEqual(
    readDeviceAppearance(storage, 'account-b'),
    defaultDeviceAppearance,
  );
  assert.equal(writeDeviceAppearance(storage, '', saved), false);
});

void test('corrupt, unsupported or inaccessible storage fails safely', () => {
  assert.deepEqual(
    readDeviceAppearance({ getItem: () => '{' }, 'account-a'),
    defaultDeviceAppearance,
  );
  assert.deepEqual(
    readDeviceAppearance(
      { getItem: () => '{"theme":"dark","density":"comfortable"}' },
      'account-a',
    ),
    { theme: 'dark', density: 'standard' },
  );
  assert.equal(
    writeDeviceAppearance(
      {
        setItem() {
          throw new Error('Storage unavailable');
        },
      },
      'account-a',
      defaultDeviceAppearance,
    ),
    false,
  );
});
